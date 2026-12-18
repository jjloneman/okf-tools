/*
 * The okf config `okf init` plans: the flags over what's there, written to
 * the file that holds it by position, so every other byte is kept.
 *
 * - It goes where the settings are now: `okf.config.json`, or the `okf` key
 *   of `package.json`. With neither, it goes in `package.json` when there is
 *   one, since a Node repo keeps its tools' config there, and in a new
 *   `okf.config.json` otherwise.
 */

import path from "node:path";

import type { InitOptions } from "./options/init.ts";
import type { Outcome } from "./outcome.ts";
import type { Output } from "./output.ts";

import { describeBadActor, isActor, normalizeActor } from "./actor.ts";
import { readConfigFilesToWrite } from "./config-files.ts";
import {
  describeNoBundles,
  readOkfConfig,
  selectBundleDirs,
} from "./config.ts";
import { readWorkingPaths } from "./git-paths.ts";
import { toPathKey } from "./git.ts";
import { INDEX_FILE } from "./index-links.ts";
import { listHeldIndexes } from "./index-nearest.ts";
import { writeJsonMember } from "./json-member.ts";
import { isPlainObject } from "./json.ts";
import {
  chooseConfigFile,
  CONFIG_FILE,
  type ConfigFiles,
  type ConfigSource,
  describeSetting,
  PACKAGE_JSON,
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
 * Where the published JSON Schema for `okf.config.json` is, for one release
 * line: jsDelivr serves each npm package's files by version.
 */
const SCHEMA_URL = "https://cdn.jsdelivr.net/npm/@jjloneman/okf-tools@";

/**
 * The `$schema` a new `okf.config.json` names: the running release's, on
 * jsDelivr, by its major and minor version, so a patch release, which adds
 * no setting a repo must type, keeps the URL; none from a build that isn't
 * a published release, such as one run from source, whose schema may not be
 * on npm.
 */
export function describeSchemaUrl(
  stamp: Outcome<ReleaseStamp>
): string | undefined {
  return stamp.isOk
    ? `${SCHEMA_URL}${stamp.value.version.split(".").slice(0, 2).join(".")}/schema.json`
    : undefined;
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
   * Read the running release's stamp, for a new `okf.config.json`'s
   * `$schema`.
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
    return { isOk: false, reason: describeNoBundles({ repoRoot, source }) };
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
    readStamp: params.readStamp ?? readReleaseStamp,
  });

  return write.isOk
    ? { isOk: true, value: { bundleDirs: bundles.value, ...write.value } }
    : write;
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

/**
 * Write the flags' settings to the file that holds the config, or to a new
 * `okf.config.json` when no `package.json` can hold them.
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

  /** Read the running release's stamp. @example readReleaseStamp */
  readStamp: () => Outcome<ReleaseStamp>;
}): Outcome<Omit<PlannedConfig, "bundleDirs">> {
  const { changes, current, files, readStamp } = params;
  const { configFile, packageJson } = files;
  const changed = Object.entries(changes).filter(
    ([key, value]) => JSON.stringify(value) !== JSON.stringify(current[key])
  );

  if (configFile.kind === "text") {
    return {
      isOk: true,
      value: {
        filePath: CONFIG_FILE,
        isNew: false,
        text:
          changed.length === 0
            ? undefined
            : changed.reduce(
                (text, [key, value]) => writeJsonMember({ key, text, value }),
                configFile.text
              ),
      },
    };
  }

  if (packageJson.kind === "text") {
    if (!isPlainObject(JSON.parse(packageJson.text))) {
      return {
        isOk: false,
        reason: `${PACKAGE_JSON} must hold a JSON object.`,
      };
    }

    return {
      isOk: true,
      value: {
        filePath: PACKAGE_JSON,
        isNew: false,
        text:
          changed.length === 0
            ? undefined
            : writeJsonMember({
                key: "okf",
                text: packageJson.text,
                value: { ...current, ...changes },
              }),
      },
    };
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
