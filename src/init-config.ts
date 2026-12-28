/*
 * The okf config `okf init` plans: the flags over what's there, written to
 * the file that holds it by position, so every other byte is kept.
 *
 * - It goes where the settings are now: `okf.config.json`, or the `okf` key
 *   of `package.json`. With neither, it goes in `package.json` when there is
 *   one, since a Node repo keeps its tools' config there, and in a new
 *   `okf.config.json` otherwise.
 *
 * - An `okf.config.json` that's there keeps its `$schema` on the running
 *   release: `okf init` moves one it wrote for an earlier release, and
 *   `okf init --check` and `--list` report it.
 */

import path from "node:path";

import type { InitOptions } from "./options/init.ts";
import type { Outcome } from "./outcome.ts";
import type { Output } from "./output.ts";

import { describeBadActor, isActor, normalizeActor } from "./actor.ts";
import { readConfigFiles, readConfigFilesToWrite } from "./config-files.ts";
import { writeSettings } from "./config-write.ts";
import {
  describeNoBundles,
  readOkfConfig,
  selectBundleDirs,
} from "./config.ts";
import { readWorkingPaths } from "./git-paths.ts";
import { toPathKey } from "./git.ts";
import { INDEX_FILE } from "./index-links.ts";
import { listHeldIndexes } from "./index-nearest.ts";
import { isPlainObject } from "./json.ts";
import { parseJsonc } from "./jsonc.ts";
import { checkSignerActor } from "./named-actor.ts";
import {
  chooseConfigFile,
  CONFIG_FILE,
  type ConfigFiles,
  type ConfigSource,
  describeSetting,
  SCHEMA_KEY,
} from "./okf-block.ts";
import { readReleaseStamp, type ReleaseStamp } from "./release-stamp.ts";
import { resolveBundleDirs } from "./repo-paths.ts";
import { SUPPORTED_SPEC_VERSION } from "./version.ts";

/** The okf config `okf init` plans, and the bundles it names. */
export type PlannedConfig = {
  /**
   * The bundles' folders, from the repo root, with `/` separators.
   *
   * @example `["docs/decisions"]`
   */
  bundleDirs: string[];

  /**
   * The file the config goes in, from the repo root.
   *
   * @example "package.json"
   */
  filePath: ConfigSource;

  /** Whether the file is new. @example false */
  isNew: boolean;

  /**
   * The file's new text, or `undefined` when it wouldn't change.
   *
   * @example `"{\n  \"okf\": { … }\n}\n"`
   */
  text: string | undefined;
};

/**
 * How an `okf.config.json`'s `$schema` stands against the running release,
 * when it's a URL okf-tools wrote.
 */
export type SchemaState = {
  /** The major and minor version the held URL names. @example "0.8" */
  heldLine: string;

  /**
   * Whether the held URL names an earlier release line than the one
   * running, the same one, or a later one.
   *
   * @example "behind"
   */
  order: "ahead" | "behind" | "current";

  /**
   * The URL the running release writes.
   *
   * @example "https://cdn.jsdelivr.net/…/okf-tools\@0.9/schema.json"
   */
  running: string;

  /** The running release's major and minor version. @example "0.9" */
  runningLine: string;
};

/**
 * Orders two release lines by their numbers, whatever their length, so
 * `0.10` comes after `0.9`: neither has a leading zero, so the major
 * version decides, then the minor.
 */
const LINE_ORDER = new Intl.Collator("en", { numeric: true });

/**
 * A release line as okf-tools writes it in a `$schema` URL: a major and a
 * minor version, each without a leading zero, and nothing else, so an exact
 * version, a tag or a range, which someone typed, never matches.
 */
const LINE_PATTERN = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u;

/**
 * The release line of a published release's version, three plain numbers:
 * a prerelease has no `$schema` to name, since jsDelivr's `@1.0` doesn't
 * resolve to `1.0.0-rc.1`.
 */
const RELEASE_LINE_PATTERN =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?=\.(?:0|[1-9]\d*)$)/u;

/**
 * Where the published JSON Schema for `okf.config.json` is, for one release
 * line: jsDelivr serves each npm package's files by version.
 */
const SCHEMA_URL = "https://cdn.jsdelivr.net/npm/@jjloneman/okf-tools@";

/** The file a `$schema` URL names, after the release line. */
const SCHEMA_URL_END = "/schema.json";

/**
 * Say, for `okf init --check`, whether `okf.config.json`'s `$schema` is
 * current, writing nothing.
 *
 * - One `okf init` leaves alone gets no line, and passes: a URL okf-tools
 *   didn't write, one for a later release, or any from a build that isn't a
 *   published release.
 *
 * @returns `false` when `okf init` would move it.
 */
export function checkSchema(params: {
  /** Where the run prints its lines. @example createOutput("okf") */
  output: Output;

  /** Read the running release's stamp. @example readReleaseStamp */
  readStamp: () => Outcome<ReleaseStamp>;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): boolean {
  const { output, readStamp, repoRoot } = params;
  const schema = readSchemaState({
    files: readConfigFiles(repoRoot),
    readStamp,
  });

  if (schema?.order === "behind") {
    output.error(
      `${CONFIG_FILE}'s \`${SCHEMA_KEY}\` names okf-tools ${schema.heldLine}'s schema, and okf-tools ${schema.runningLine} is running; run okf init to move it.`
    );

    return false;
  }

  if (schema?.order === "current") {
    output.info(`${CONFIG_FILE}'s \`${SCHEMA_KEY}\` is up to date.`);
  }

  return true;
}

/**
 * The `$schema` a new `okf.config.json` names: the running release's, on
 * jsDelivr, by its major and minor version, so a patch release, which adds
 * no setting a repo must type, keeps the URL; none from a build that isn't
 * a published release, such as one run from source, whose schema may not be
 * on npm, nor from a prerelease, which the URL wouldn't resolve to.
 */
export function describeSchemaUrl(
  stamp: Outcome<ReleaseStamp>
): string | undefined {
  const line = stamp.isOk
    ? RELEASE_LINE_PATTERN.exec(stamp.value.version)?.[0]
    : undefined;

  return line === undefined
    ? undefined
    : `${SCHEMA_URL}${line}${SCHEMA_URL_END}`;
}

/**
 * Plan the okf config: the flags over what's there.
 *
 * - `--bundle` replaces `okf.bundles`, stored from the repo root; `--by`
 *   replaces `okf.verifiedBy`, and `--skip` replaces `okf.skip`. Every other
 *   key is kept, in its place, and only those members' text changes (see
 *   `writeJsonMember`).
 *
 * - `package.json` is read as the instruction files are, so one linked from
 *   outside the repo is refused rather than written through.
 *
 * - The bundles must exist inside the repo, as `okf verify` needs them; an
 *   actor is optional, since `okf verify --by` can name one instead.
 *
 * - A bundle with no root `index.md`, which OKF v0.3 §8.1 asks for, is
 *   named, with how to add one; it's never written, nor a reason to fail.
 *   One `okf check` doesn't read, such as an ignored one, counts as none.
 *
 * @returns the file and its new text, or `undefined` when the config
 *   wouldn't change, and the bundles it names.
 */
export function planConfig(params: {
  /** The directory the command was run from. @example "/repo" */
  cwd: string;

  /** The parsed `okf init` flags. @example `{ isCheck: false, … }` */
  options: InitOptions;

  /** Where the run prints its lines. @example createOutput("okf") */
  output: Output;

  /**
   * Read the running release's stamp, for the `$schema` of a new
   * `okf.config.json`, or of one that's there and behind.
   *
   * @example readReleaseStamp
   */
  readStamp?: () => Outcome<ReleaseStamp>;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<PlannedConfig> {
  const { cwd, options, output, repoRoot } = params;
  const files = readConfigFilesToWrite(repoRoot);

  if (!files.isOk) {
    return files;
  }

  const config = readOkfConfig(files.value);

  if (!config.isOk) {
    return config;
  }

  // The file that holds the config, or that init writes it to, names a gap.
  const source = chooseConfigFile({
    files: files.value,
    source: config.config.source,
  });

  const bundleDirs = selectBundleDirs({
    config: config.config,
    cwd,
    options,
    repoRoot,
  });

  if (bundleDirs.length === 0) {
    return {
      isOk: false,
      reason: describeNoBundles({ files: files.value, repoRoot, source }),
    };
  }

  const bundles = resolveBundleDirs({ bundleDirs, repoRoot });

  if (!bundles.isOk) {
    return bundles;
  }

  const verifiedBy = options.by ?? config.config.verifiedBy;

  // A configured actor is checked too, so init never passes a config verify
  // rejects.
  if (verifiedBy !== undefined && !isActor(verifiedBy)) {
    return { isOk: false, reason: describeBadActor(verifiedBy) };
  }

  // A configured one in the old form still signs, until okf migrate-names.
  const named =
    options.by === undefined ? undefined : checkSignerActor(options.by);

  if (named !== undefined) {
    return { isOk: false, reason: named };
  }

  if (verifiedBy === undefined) {
    output.info(
      `${describeSetting({ key: "verifiedBy", source })} isn't set, so okf verify will need --by <actor>; pass --by to okf init to set it.`
    );
  }

  for (const bundleDir of listUnindexed({
    bundleDirs: bundles.value,
    excludeGlobs: config.config.exclude ?? [],
    repoRoot,
  })) {
    const indexPath = path.posix.join(bundleDir, INDEX_FILE);

    output.info(
      `${bundleDir} has no root ${INDEX_FILE}, which OKF asks each bundle to have (§8.1). Create ${indexPath} with okf_version: "${SUPPORTED_SPEC_VERSION}" in its frontmatter, then run okf index to list the records in it.`
    );
  }

  const write = writeConfig({
    changes: {
      ...(options.bundles.length > 0 ? { bundles: bundles.value } : {}),
      ...(options.skippedParts.length > 0
        ? { skip: options.skippedParts }
        : {}),
      ...(verifiedBy === undefined
        ? {}
        : { verifiedBy: normalizeActor(verifiedBy) }),
    },
    current: config.block,
    files: files.value,
    output,
    readStamp: params.readStamp ?? readReleaseStamp,
  });

  return write.isOk
    ? { isOk: true, value: { bundleDirs: bundles.value, ...write.value } }
    : write;
}

/**
 * Read how an existing `okf.config.json`'s `$schema` stands against the
 * running release, for `okf init`, which moves one that's behind, and
 * `okf init --check` and `--list`, which report it, so they never disagree.
 *
 * - Only a URL in the exact form `describeSchemaUrl` writes is judged, on
 *   its value as JSON reads it; any other was chosen by the owner, an exact
 *   version such as `@0.9.0` included, and is left alone.
 *
 * - The versions are compared as whole numbers, major then minor, so `0.10`
 *   is later than `0.9`.
 *
 * @returns the state, or `undefined` when there's nothing to judge: no
 *   `okf.config.json`, no `$schema` okf-tools wrote, or a build that isn't
 *   a published release, a prerelease included.
 */
export function readSchemaState(params: {
  /** The config files, as read. @example `{ configFile, packageJson }` */
  files: ConfigFiles;

  /** Read the running release's stamp. @example readReleaseStamp */
  readStamp: () => Outcome<ReleaseStamp>;
}): SchemaState | undefined {
  const { files, readStamp } = params;

  if (files.configFile.kind !== "text") {
    return undefined;
  }

  const parsed = parseJsonc(files.configFile.text);
  const held: unknown =
    parsed.isOk && isPlainObject(parsed.value)
      ? parsed.value[SCHEMA_KEY]
      : undefined;

  if (
    typeof held !== "string" ||
    !held.startsWith(SCHEMA_URL) ||
    !held.endsWith(SCHEMA_URL_END)
  ) {
    return undefined;
  }

  const heldLine = held.slice(SCHEMA_URL.length, -SCHEMA_URL_END.length);

  if (!LINE_PATTERN.test(heldLine)) {
    return undefined;
  }

  // The URL a new file would get, so a move and a new file never differ.
  const running = describeSchemaUrl(readStamp());

  if (running === undefined) {
    return undefined;
  }

  const runningLine = running.slice(SCHEMA_URL.length, -SCHEMA_URL_END.length);

  return {
    heldLine,
    order: orderLines({ held: heldLine, running: runningLine }),
    running,
    runningLine,
  };
}

/**
 * List the bundles with no root `index.md`, as `okf check` judges it
 * (`W125`): by the files git would track, so the two never disagree.
 *
 * - None are listed when git can't list the files, since nothing then shows
 *   an index is missing.
 */
function listUnindexed(params: {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /** Globs for files left out of the bundles. @example ["kb/drafts"] */
  excludeGlobs: readonly string[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string[] {
  const { bundleDirs, excludeGlobs, repoRoot } = params;
  const listed = readWorkingPaths(repoRoot);

  if (!listed.isOk) {
    return [];
  }

  const held = new Set(
    listHeldIndexes({
      bundleDirs,
      excludeGlobs,
      listed: listed.value,
      repoRoot,
    }).map(toPathKey)
  );

  return bundleDirs.filter(
    (bundleDir) => !held.has(toPathKey(path.posix.join(bundleDir, INDEX_FILE)))
  );
}

/** Order a held release line against the running one, major first. */
function orderLines(params: {
  /** The held release line. @example "0.9" */
  held: string;

  /** The running release line. @example "0.10" */
  running: string;
}): SchemaState["order"] {
  const order = LINE_ORDER.compare(params.held, params.running);

  if (order === 0) {
    return "current";
  }

  return order < 0 ? "behind" : "ahead";
}

/**
 * Write the flags' settings to the file that holds the config, with the
 * running release's `$schema` when an `okf.config.json` holds one that's
 * behind, or to a new `okf.config.json` when no `package.json` can hold
 * them.
 */
function writeConfig(params: {
  /**
   * The settings the flags set.
   *
   * @example `{ bundles: ["docs/decisions"] }`
   */
  changes: Record<string, unknown>;

  /**
   * The settings as the file holds them now.
   *
   * @example `{ bundles: ["docs"] }`
   */
  current: Record<string, unknown>;

  /** The config files, as read. @example `{ configFile, packageJson }` */
  files: ConfigFiles;

  /** Where the run prints its lines. @example createOutput("okf") */
  output: Output;

  /** Read the running release's stamp. @example readReleaseStamp */
  readStamp: () => Outcome<ReleaseStamp>;
}): Outcome<Omit<PlannedConfig, "bundleDirs">> {
  const { changes, current, files, output, readStamp } = params;
  const schema = readSchemaState({ files, readStamp });

  /*
   * Said here, since the file's own line says only that it was updated.
   *
   * - It names what the update does, not that it happened: a later refusal
   *   writes nothing, and says so.
   */
  if (schema?.order === "behind") {
    output.info(
      `${CONFIG_FILE}'s \`${SCHEMA_KEY}\` names okf-tools ${schema.heldLine}'s schema, and okf-tools ${schema.runningLine} is running; updating ${CONFIG_FILE} moves it.`
    );
  }

  // `current` never holds `$schema`, which the reader drops, so it's written.
  const existing = writeSettings({
    changes:
      schema?.order === "behind"
        ? { ...changes, [SCHEMA_KEY]: schema.running }
        : changes,
    current,
    files,
  });

  if (existing !== undefined) {
    return existing.isOk
      ? { isOk: true, value: { ...existing.value, isNew: false } }
      : existing;
  }

  const schemaUrl = describeSchemaUrl(readStamp());

  return {
    isOk: true,
    value: {
      filePath: CONFIG_FILE,
      isNew: true,
      text: `${JSON.stringify(
        {
          ...(schemaUrl === undefined ? {} : { [SCHEMA_KEY]: schemaUrl }),
          ...changes,
        },
        undefined,
        2
      )}\n`,
    },
  };
}
