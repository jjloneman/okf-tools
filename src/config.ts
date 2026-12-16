import path from "node:path";

import type { CliOptions } from "./options/verify.ts";
import type { Outcome } from "./outcome.ts";

import { describeBadActor, isActor, normalizeActor } from "./actor.ts";
import { ENTRY_STYLE_NAMES, isEntryStyle } from "./frontmatter/shared.ts";
import { ENTRY_STYLES, type EntryStyle } from "./frontmatter/types.ts";
import { type HouseRules, readHouseRules } from "./house-rules-config.ts";
import {
  INIT_PART_NAMES,
  type InitPartName,
  readInitParts,
} from "./init-parts.ts";
import { isPlainObject } from "./json.ts";
import { describeError } from "./output.ts";

/**
 * How `okf check` reports a draft record: not at all, as a warning, or as an
 * error; unset, it's a notice.
 */
export type DraftPolicy = (typeof DRAFT_POLICIES)[number];

/** The `okf` block of a consumer's `package.json`. */
export type OkfConfig = {
  /**
   * Bundle directories, relative to the repo root.
   *
   * @example `["docs/decisions", "docs/references"]`
   */
  bundles: readonly string[] | undefined;

  /**
   * How `okf check` reports a draft record; a notice when unset.
   *
   * @example "block"
   */
  drafts: DraftPolicy | undefined;

  /**
   * Globs, relative to the repo root, of files and folders in the bundles
   * that hold no records.
   *
   * @example `["docs/decisions/README.md", "docs/drafts"]`
   */
  exclude: readonly string[] | undefined;

  /**
   * The house rules `okf check` runs, at their levels; none when unset.
   *
   * @example `{ "tags-sorted": "error" }`
   */
  rules: HouseRules;

  /**
   * How a new `verified` entry is laid out.
   *
   * @example "block"
   */
  style: EntryStyle | undefined;

  /**
   * The OKF actor a `verified` entry is recorded as.
   *
   * @example "human:jjloneman"
   */
  verifiedBy: string | undefined;
};

/** The `okf` block, or why it can't be read. */
export type OkfConfigResult =
  | {
      /**
       * The block was read; any missing key is `undefined`.
       *
       * @example
       * ```ts
       * { bundles: ["docs/decisions"], verifiedBy: "human:jjloneman" }
       * ```
       */
      config: OkfConfig;

      /**
       * Whether the block could be read; `true` here.
       *
       * @example true
       */
      isOk: true;
    }
  | {
      /**
       * Whether the block could be read; `false` here.
       *
       * @example false
       */
      isOk: false;

      /**
       * Why not.
       *
       * @example "`okf.bundles` in package.json must be a list of directories."
       */
      reason: string;
    };

/** The name of a setting the `okf` block takes. */
export type OkfSetting = (typeof OKF_SETTINGS)[number];

/** Where the bundles are and who signs, merged from the flags and config. */
export type Settings = {
  /**
   * Absolute bundle directories, not yet checked to exist.
   *
   * @example `["/repo/docs/decisions"]`
   */
  bundleDirs: readonly string[];

  /**
   * Globs, relative to the repo root, of files and folders in the bundles
   * that hold no records.
   *
   * @example `["docs/decisions/README.md", "docs/drafts"]`
   */
  excludeGlobs: readonly string[];

  /**
   * How a new `verified` entry is laid out; `match` unless configured.
   *
   * @example "match"
   */
  style: EntryStyle;

  /**
   * The OKF actor a `verified` entry is recorded as.
   *
   * @example "human:jjloneman"
   */
  verifiedBy: string;
};

/** Merged settings, or why the run can't have any. */
export type SettingsResult =
  | {
      /**
       * Whether settings could be resolved; `false` here.
       *
       * @example false
       */
      isOk: false;

      /**
       * Why not.
       *
       * @example "No bundles: pass --bundle <dir>, or set `okf.bundles` in
       *   /repo/package.json."
       */
      reason: string;
    }
  | {
      /**
       * Whether settings could be resolved; `true` here.
       *
       * @example true
       */
      isOk: true;

      /**
       * The settings.
       *
       * @example `{ bundleDirs: ["/repo/docs/decisions"], verifiedBy: "human:jjloneman" }`
       */
      settings: Settings;
    };

/** The values `okf.drafts` takes. */
export const DRAFT_POLICIES = ["allow", "block", "warn"] as const;

/**
 * Every setting the `okf` block takes, which types the block as it's read,
 * so reading one that isn't listed fails the typecheck, and which a test
 * checks `okf init --list` covers.
 */
export const OKF_SETTINGS = [
  "bundles",
  "drafts",
  "exclude",
  "rules",
  "signers",
  "skip",
  "style",
  "verifiedBy",
] as const;

/**
 * A GitHub user's login: letters, digits and single hyphens, with no hyphen
 * first or last, and an Enterprise Managed User's `_shortcode` suffix.
 */
const LOGIN = /^(?!-)(?!.*--)[\dA-Za-z-]{1,39}(?<!-)(?:_[\dA-Za-z]+)?$/u;

/** Why `okf.signers` can't be read. */
const BAD_SIGNERS =
  '`okf.signers` in package.json must map each GitHub login, no two the same but for case, to the actor it signs as, such as `{ "jjloneman": "human:jjloneman" }`.';

/** Why `okf.skip` can't be read. */
const BAD_SKIP = `\`okf.skip\` in package.json must be a list of the parts okf init leaves out, each one of ${INIT_PART_NAMES}.`;

/** Say that no bundles are configured, and how to name one. */
export function describeNoBundles(packageJsonPath: string): string {
  return `No bundles: pass --bundle <dir>, or set \`okf.bundles\` in ${packageJsonPath}.`;
}

/**
 * Find the actor `okf.signers` maps a GitHub login to, reading only that key
 * of a `package.json`'s text, so another key on the default branch can't
 * stop the signer check; `okf sign-off` reads the pull request's whole
 * block, as `okf verify` does.
 *
 * - Logins match whatever their case, as GitHub's do.
 *
 * @returns the actor, composed (NFC), or `undefined` when the login isn't
 * listed.
 */
export function findSigner(params: {
  /** The GitHub login. @example "JJLoneman" */
  login: string;

  /** The `package.json`'s text. @example `'{"okf":{"signers":{}}}'` */
  packageJsonText: string | undefined;
}): Outcome<string | undefined> {
  const { login, packageJsonText } = params;
  const read = readSigning(packageJsonText);

  if (!read.isOk) {
    return read;
  }

  const key = login.toLowerCase();
  const actor = Object.entries(read.value.signers).find(
    ([listed]) => listed.toLowerCase() === key
  )?.[1];

  return {
    isOk: true,
    value: actor === undefined ? undefined : normalizeActor(actor),
  };
}

/**
 * List the GitHub logins `okf.signers` names in a `package.json`'s text,
 * sorted, reading only that key, as `findSigner` does; none when it's
 * missing.
 */
export function listSigners(
  packageJsonText: string | undefined
): Outcome<string[]> {
  const read = readSigning(packageJsonText);

  return read.isOk
    ? { isOk: true, value: Object.keys(read.value.signers).sort() }
    : read;
}

/**
 * Read the `okf` block from the text of a `package.json`.
 *
 * - No text (no `package.json`) or no block reads as an empty config, so flags
 *   alone can configure a run.
 */
export function readOkfConfig(
  packageJsonText: string | undefined
): OkfConfigResult {
  const empty = {
    bundles: undefined,
    drafts: undefined,
    exclude: undefined,
    rules: {},
    style: undefined,
    verifiedBy: undefined,
  };

  const read = readOkfBlock(packageJsonText);

  if (!read.isOk) {
    return read;
  }

  const block = read.value;

  if (block === undefined) {
    return { config: empty, isOk: true };
  }

  const { bundles, drafts, exclude, rules, signers, skip, style, verifiedBy } =
    block;

  if (bundles !== undefined && !isStringList(bundles)) {
    return {
      isOk: false,
      reason: "`okf.bundles` in package.json must be a list of directories.",
    };
  }

  if (exclude !== undefined && !isStringList(exclude)) {
    return {
      isOk: false,
      reason: "`okf.exclude` in package.json must be a list of globs.",
    };
  }

  // A gitignore habit would otherwise match nothing, or, for `!`, everything.
  const unmatchable = exclude?.find((glob) => /^(?:![^(]|\/)|\/$/u.test(glob));

  if (unmatchable !== undefined) {
    return {
      isOk: false,
      reason: `\`okf.exclude\` glob "${unmatchable}" can't start with \`!\` or \`/\`, or end with \`/\`; globs are relative to the repo root, and a folder's name excludes all of it.`,
    };
  }

  if (verifiedBy !== undefined && typeof verifiedBy !== "string") {
    return {
      isOk: false,
      reason: "`okf.verifiedBy` in package.json must be a string.",
    };
  }

  if (signers !== undefined && !isSignerMap(signers)) {
    return { isOk: false, reason: BAD_SIGNERS };
  }

  if (skip !== undefined && readInitParts(skip) === undefined) {
    return { isOk: false, reason: BAD_SKIP };
  }

  if (style !== undefined && !isEntryStyle(style)) {
    return {
      isOk: false,
      reason: `\`okf.style\` in package.json must be one of ${ENTRY_STYLE_NAMES}.`,
    };
  }

  if (drafts !== undefined && !isDraftPolicy(drafts)) {
    return {
      isOk: false,
      reason: `\`okf.drafts\` in package.json must be one of ${DRAFT_POLICIES.join(", ")}.`,
    };
  }

  const houseRules = readHouseRules(rules);

  if (!houseRules.isOk) {
    return houseRules;
  }

  return {
    config: {
      bundles,
      drafts,
      exclude,
      rules: houseRules.rules,
      style,
      verifiedBy,
    },
    isOk: true,
  };
}

/**
 * Read who signs from a `package.json`'s text, its `okf.signers` checked and
 * its `okf.verifiedBy` as it is, or why `okf.signers` can't be read.
 */
export function readSigning(packageJsonText: string | undefined): Outcome<{
  /** The map, empty when missing. @example `{ jjloneman: "human:jj" }` */
  signers: Readonly<Record<string, string>>;

  /** The value, unchecked. @example "human:jjloneman" */
  verifiedBy: unknown;
}> {
  const block = readOkfBlock(packageJsonText);

  if (!block.isOk) {
    return block;
  }

  const { signers = {}, verifiedBy } = block.value ?? {};

  return isSignerMap(signers)
    ? { isOk: true, value: { signers, verifiedBy } }
    : { isOk: false, reason: BAD_SIGNERS };
}

/**
 * Read the parts `okf.skip` lists in a `package.json`'s text, reading only
 * that key, as `findSigner` does; none when it's missing.
 *
 * - So another key can't stop `okf init --git-config-only` on install, but a
 *   file that isn't JSON, or an `okf` that isn't an object, does, since the
 *   repo may skip the merge driver.
 *
 * @param packageJsonText - the file's text, or `undefined` when there's none.
 */
export function readSkippedParts(
  packageJsonText: string | undefined
): Outcome<InitPartName[]> {
  const block = readOkfBlock(packageJsonText);

  if (!block.isOk) {
    return block;
  }

  const skip = block.value?.skip;
  const parts = skip === undefined ? [] : readInitParts(skip);

  return parts === undefined
    ? { isOk: false, reason: BAD_SKIP }
    : { isOk: true, value: parts };
}

/**
 * Merge the flags over the config.
 *
 * - `--bundle` replaces `okf.bundles` rather than adding to it, and is
 *   relative to where the command was run; config bundles are relative to the
 *   repo root.
 *
 * - `okf.exclude` has no flag, so it always applies.
 *
 * - `okf.style` has no flag either, and is `match` unless configured.
 *
 * - There's no default bundle and no default actor: a run names both.
 */
export function resolveSettings(params: {
  /**
   * The `okf` block of `package.json`, read.
   *
   * @example `{ bundles: ["docs/decisions"], verifiedBy: "human:jjloneman" }`
   */
  config: OkfConfig;

  /**
   * The directory the command was run in, which `--bundle` is relative to.
   *
   * @example "/repo/docs"
   */
  cwd: string;

  /**
   * The flags that override the config: `--bundle` and `--by`.
   *
   * @example `{ bundles: ["decisions"], by: "human:jjloneman" }`
   */
  options: Pick<CliOptions, "bundles" | "by">;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): SettingsResult {
  const { config, cwd, options, repoRoot } = params;
  const packageJsonPath = path.join(repoRoot, "package.json");

  const bundleDirs = selectBundleDirs({ config, cwd, options, repoRoot });

  if (bundleDirs.length === 0) {
    return { isOk: false, reason: describeNoBundles(packageJsonPath) };
  }

  const verifiedBy = options.by ?? config.verifiedBy;

  if (verifiedBy === undefined) {
    return {
      isOk: false,
      reason: `No one to sign as: pass --by <actor>, or set \`okf.verifiedBy\` in ${packageJsonPath}.`,
    };
  }

  if (!isActor(verifiedBy)) {
    return { isOk: false, reason: describeBadActor(verifiedBy) };
  }

  return {
    isOk: true,
    settings: {
      bundleDirs,
      excludeGlobs: config.exclude ?? [],
      style: config.style ?? ENTRY_STYLES.match,
      verifiedBy: normalizeActor(verifiedBy),
    },
  };
}

/**
 * Pick the bundle directories a run names, as absolute paths.
 *
 * - `--bundle` replaces `okf.bundles` rather than adding to it, and is
 *   relative to where the command was run; config bundles are relative to the
 *   repo root.
 *
 * @returns the directories, empty when neither names any.
 */
export function selectBundleDirs(params: {
  /**
   * The config, of which only `okf.bundles` counts.
   *
   * @example `{ bundles: ["docs/decisions"] }`
   */
  config: Pick<OkfConfig, "bundles">;

  /**
   * The directory the command was run in, which `--bundle` is relative to.
   *
   * @example "/repo/docs"
   */
  cwd: string;

  /**
   * The flags, of which only `--bundle` counts.
   *
   * @example `{ bundles: ["decisions"] }`
   */
  options: Pick<CliOptions, "bundles">;

  /**
   * The repo's root, as an absolute path, which config bundles resolve from.
   *
   * @example "/repo"
   */
  repoRoot: string;
}): string[] {
  const { config, cwd, options, repoRoot } = params;

  return options.bundles.length > 0
    ? options.bundles.map((dir) => path.resolve(cwd, dir))
    : (config.bundles ?? []).map((dir) => path.resolve(repoRoot, dir));
}

/** Whether a parsed JSON value is one of `okf.drafts`' values. */
function isDraftPolicy(value: unknown): value is DraftPolicy {
  return DRAFT_POLICIES.some((policy) => policy === value);
}

/**
 * Whether a parsed JSON value is `okf.signers`: an object whose every key is
 * a login, no two the same but for case, and whose every value is an actor.
 */
function isSignerMap(value: unknown): value is Record<string, string> {
  if (!isPlainObject(value)) {
    return false;
  }

  const entries = Object.entries(value);
  const logins = new Set(entries.map(([login]) => login.toLowerCase()));

  return (
    logins.size === entries.length &&
    entries.every(
      ([login, actor]) =>
        LOGIN.test(login) && typeof actor === "string" && isActor(actor)
    )
  );
}

/** Whether a parsed JSON value is a list of non-empty strings. */
function isStringList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every((item) => typeof item === "string" && item !== "")
  );
}

/**
 * Read the `okf` block of a `package.json`'s text.
 *
 * - No text, a manifest that isn't an object, or no block reads as no block.
 *
 * @returns the block, or `undefined` when there's none.
 */
function readOkfBlock(
  packageJsonText: string | undefined
): Outcome<Partial<Record<OkfSetting, unknown>> | undefined> {
  if (packageJsonText === undefined) {
    return { isOk: true, value: undefined };
  }

  let manifest: unknown;

  try {
    manifest = JSON.parse(packageJsonText);
  } catch (error) {
    return {
      isOk: false,
      reason: `package.json isn't valid JSON: ${describeError(error)}`,
    };
  }

  const block = isPlainObject(manifest) ? manifest.okf : undefined;

  if (block !== undefined && !isPlainObject(block)) {
    return { isOk: false, reason: "`okf` in package.json must be an object." };
  }

  return { isOk: true, value: block };
}
