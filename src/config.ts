import path from "node:path";

import type { OkfSetting } from "./okf-settings.ts";
import type { CliOptions } from "./options/verify.ts";
import type { Outcome } from "./outcome.ts";

import { describeBadActor, isActor, normalizeActor } from "./actor.ts";
import {
  checkDisplayNames,
  type DisplayNames,
  findDisplayName,
  hasDisplayNameEntry,
} from "./display-names.ts";
import { ENTRY_STYLE_NAMES, isEntryStyle } from "./frontmatter/shared.ts";
import { ENTRY_STYLES, type EntryStyle } from "./frontmatter/types.ts";
import { type HouseRules, readHouseRules } from "./house-rules-config.ts";
import {
  INIT_PART_NAMES,
  type InitPartName,
  readInitParts,
} from "./init-parts.ts";
import { readNamedActor } from "./named-actor.ts";
import {
  type ConfigFiles,
  type ConfigSource,
  describeSetting,
  readOkfBlock,
} from "./okf-block.ts";
import { describeBadSigners, isSignerMap } from "./signing-actors.ts";
import { describeUnknownSettings } from "./unknown-settings.ts";

/**
 * How `okf check` reports a draft record: not at all, as a warning, or as an
 * error; unset, it's a notice.
 */
export type DraftPolicy = (typeof DRAFT_POLICIES)[number];

/** A repo's okf settings, from `okf.config.json` or `package.json`. */
export type OkfConfig = {
  /**
   * Bundle directories, relative to the repo root.
   *
   * @example `["docs/decisions", "docs/references"]`
   */
  bundles: readonly string[] | undefined;

  /**
   * The display name a sign-off writes beside each actor, checked and
   * composed; none when unset.
   *
   * @example `{ "human:TrazomGnagflow1756": "Wolfgang Amadeus Mozart" }`
   */
  displayNames: DisplayNames | undefined;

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
   * The file the settings came from, or `undefined` with none, so a message
   * names each setting as that file spells it.
   *
   * @example "okf.config.json"
   */
  source: ConfigSource | undefined;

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
       * The settings as the file holds them, unchecked; empty with none.
       *
       * @example `{ bundles: ["docs/decisions"] }`
       */
      block: Partial<Record<OkfSetting, unknown>>;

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
       * @example "`bundles` in okf.config.json must be a list of directories."
       */
      reason: string;
    };

/** Where the bundles are and who signs, merged from the flags and config. */
export type Settings = {
  /**
   * Absolute bundle directories, not yet checked to exist.
   *
   * @example `["/repo/docs/decisions"]`
   */
  bundleDirs: readonly string[];

  /**
   * The display name `okf.displayNames` gives `verifiedBy`, if any.
   *
   * @example "Wolfgang Amadeus Mozart"
   */
  displayName: string | undefined;

  /**
   * Globs, relative to the repo root, of files and folders in the bundles
   * that hold no records.
   *
   * @example `["docs/decisions/README.md", "docs/drafts"]`
   */
  excludeGlobs: readonly string[];

  /**
   * Whether an interactive sign-off asks `verifiedBy` for a display name:
   * there's a config, `okf.displayNames` has no key for them, and they
   * aren't written with a name after them, `<scheme>:<id> (<name>)`.
   *
   * @example true
   */
  shouldAskDisplayName: boolean;

  /**
   * How a new `verified` event, or a new `generated`, is laid out; `match`
   * unless configured.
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
 * Say that no bundles are configured, and how to name one, then each key of
 * the config that isn't a setting, since a misspelled `bundles` is one.
 */
export function describeNoBundles(params: {
  /**
   * The repo's config files, to name each key that isn't a setting; none is
   * named unless given.
   *
   * @example `{ configFile, packageJson }`
   */
  files?: ConfigFiles | undefined;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** The file the settings came from, if any. @example "package.json" */
  source: ConfigSource | undefined;
}): string {
  const { files, repoRoot, source } = params;
  const strays = files === undefined ? "" : describeUnknownSettings(files);

  return `No bundles: pass --bundle <dir>, or set ${describeSetting({ key: "bundles", repoRoot, source })}.${strays}`;
}

/**
 * Read a repo's okf settings from its config files, checked.
 *
 * - Neither file holding any reads as an empty config, so flags alone can
 *   configure a run.
 */
export function readOkfConfig(files: ConfigFiles): OkfConfigResult {
  const read = readOkfBlock(files);

  if (!read.isOk) {
    return read;
  }

  const { block, source } = read.value;

  if (block === undefined) {
    return {
      block: {},
      config: {
        bundles: undefined,
        displayNames: undefined,
        drafts: undefined,
        exclude: undefined,
        rules: {},
        source,
        style: undefined,
        verifiedBy: undefined,
      },
      isOk: true,
    };
  }

  /** Name a setting as `source` spells it. */
  const name = (key: OkfSetting): string => describeSetting({ key, source });

  const {
    bundles,
    displayNames,
    drafts,
    exclude,
    rules,
    signers,
    skip,
    style,
    verifiedBy,
  } = block;

  if (bundles !== undefined && !isStringList(bundles)) {
    return {
      isOk: false,
      reason: `${name("bundles")} must be a list of directories.`,
    };
  }

  if (exclude !== undefined && !isStringList(exclude)) {
    return {
      isOk: false,
      reason: `${name("exclude")} must be a list of globs.`,
    };
  }

  // A gitignore habit would otherwise match nothing, or, for `!`, everything.
  const unmatchable = exclude?.find((glob) => /^(?:![^(]|\/)|\/$/u.test(glob));

  if (unmatchable !== undefined) {
    return {
      isOk: false,
      reason: `The glob "${unmatchable}" in ${name("exclude")} can't start with \`!\` or \`/\`, or end with \`/\`; globs are relative to the repo root, and a folder's name excludes all of it.`,
    };
  }

  if (verifiedBy !== undefined && typeof verifiedBy !== "string") {
    return { isOk: false, reason: `${name("verifiedBy")} must be a string.` };
  }

  if (signers !== undefined && !isSignerMap(signers)) {
    return { isOk: false, reason: describeBadSigners(source) };
  }

  if (skip !== undefined && readInitParts(skip) === undefined) {
    return { isOk: false, reason: describeBadSkip(source) };
  }

  if (style !== undefined && !isEntryStyle(style)) {
    return {
      isOk: false,
      reason: `${name("style")} must be one of ${ENTRY_STYLE_NAMES}.`,
    };
  }

  if (drafts !== undefined && !isDraftPolicy(drafts)) {
    return {
      isOk: false,
      reason: `${name("drafts")} must be one of ${DRAFT_POLICIES.join(", ")}.`,
    };
  }

  const houseRules = readHouseRules({ source, value: rules });

  if (!houseRules.isOk) {
    return houseRules;
  }

  const names =
    displayNames === undefined
      ? undefined
      : checkDisplayNames({ source, value: displayNames });

  if (names?.isOk === false) {
    return names;
  }

  return {
    block,
    config: {
      bundles,
      displayNames: names?.value,
      drafts,
      exclude,
      rules: houseRules.rules,
      source,
      style,
      verifiedBy,
    },
    isOk: true,
  };
}

/**
 * Read the parts `okf.skip` lists, reading only that key, as `findSigner`
 * does; none when it's missing.
 *
 * - So another key can't stop `okf init --git-config-only` on install, but
 *   config files it can't read do, since the repo may skip the merge driver.
 */
export function readSkippedParts(files: ConfigFiles): Outcome<InitPartName[]> {
  const read = readOkfBlock(files);

  if (!read.isOk) {
    return read;
  }

  const skip = read.value.block?.skip;
  const parts = skip === undefined ? [] : readInitParts(skip);

  return parts === undefined
    ? { isOk: false, reason: describeBadSkip(read.value.source) }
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
   * The okf config, read from `okf.config.json` or `package.json`.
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
   * The repo's config files, for `describeNoBundles`; unless given, a
   * refusal names no key.
   *
   * @example `{ configFile, packageJson }`
   */
  files?: ConfigFiles | undefined;

  /**
   * The flags that override the config: `--bundle` and `--by`.
   *
   * @example `{ bundles: ["decisions"], by: "human:jjloneman" }`
   */
  options: Pick<CliOptions, "bundles" | "by">;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): SettingsResult {
  const { config, cwd, files, options, repoRoot } = params;
  const { source } = config;
  const bundleDirs = selectBundleDirs({ config, cwd, options, repoRoot });

  if (bundleDirs.length === 0) {
    return {
      isOk: false,
      reason: describeNoBundles({ files, repoRoot, source }),
    };
  }

  const verifiedBy = options.by ?? config.verifiedBy;

  if (verifiedBy === undefined) {
    return {
      isOk: false,
      reason: `No one to sign as: pass --by <actor>, or set ${describeSetting({ key: "verifiedBy", repoRoot, source })}.`,
    };
  }

  if (!isActor(verifiedBy)) {
    return { isOk: false, reason: describeBadActor(verifiedBy) };
  }

  return {
    isOk: true,
    settings: {
      bundleDirs,
      displayName: findDisplayName({
        actor: verifiedBy,
        displayNames: config.displayNames ?? {},
      }),
      excludeGlobs: config.exclude ?? [],

      // A signer still written with a name after it moves the name with
      // okf migrate-names first, rather than gain a second one.
      shouldAskDisplayName:
        source !== undefined &&
        readNamedActor(verifiedBy) === undefined &&
        !hasDisplayNameEntry({
          actor: verifiedBy,
          displayNames: config.displayNames ?? {},
        }),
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

/** Say why `okf.skip` can't be read, naming it as its file spells it. */
function describeBadSkip(source: ConfigSource | undefined): string {
  return `${describeSetting({ key: "skip", source })} must be a list of the parts okf init leaves out, each one of ${INIT_PART_NAMES}.`;
}

/** Whether a parsed JSON value is one of `okf.drafts`' values. */
function isDraftPolicy(value: unknown): value is DraftPolicy {
  return DRAFT_POLICIES.some((policy) => policy === value);
}

/** Whether a parsed JSON value is a list of non-empty strings. */
function isStringList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every((item) => typeof item === "string" && item !== "")
  );
}
