/*
 * The `okf` block of `package.json` that `okf init` plans: the flags over
 * what's there, written by position so every other byte is kept.
 */

import path from "node:path";

import type { InitOptions } from "./options/init.ts";
import type { Outcome } from "./outcome.ts";
import type { Output } from "./output.ts";

import { describeBadActor, isActor, normalizeActor } from "./actor.ts";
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
import { readRepoFile } from "./repo-file.ts";
import { resolveBundleDirs } from "./repo-paths.ts";
import { SUPPORTED_SPEC_VERSION } from "./version.ts";

/** The `okf` config `okf init` plans, and the bundles it names. */
export type PlannedConfig = {
  /**
   * The bundles' folders, from the repo root, with `/` separators.
   *
   * @example `["docs/decisions"]`
   */
  bundleDirs: string[];

  /**
   * The new `package.json` text, or `undefined` when it wouldn't change.
   *
   * @example `"{\n  \"okf\": { … }\n}\n"`
   */
  text: string | undefined;
};

/**
 * Plan the `okf` block of `package.json`: the flags over what's there.
 *
 * - `--bundle` replaces `okf.bundles`, stored from the repo root; `--by`
 *   replaces `okf.verifiedBy`, and `--skip` replaces `okf.skip`. Every other
 *   key is kept, in its place, and only the `okf` member's text changes (see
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
 * @returns the new text, or `undefined` when the block wouldn't change, and
 *   the bundles it names.
 */
export function planConfig(params: {
  /** The directory the command was run from. @example "/repo" */
  cwd: string;

  /** The parsed `okf init` flags. @example `{ isCheck: false, … }` */
  options: InitOptions;

  /** Where the run prints its lines. @example createOutput("okf") */
  output: Output;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<PlannedConfig> {
  const { cwd, options, output, repoRoot } = params;
  const packageJsonPath = path.join(repoRoot, "package.json");
  const read = readRepoFile({ filePath: "package.json", repoRoot });

  if (!read.isOk) {
    return read;
  }

  const text = read.value;

  if (text === undefined) {
    return {
      isOk: false,
      reason: `No package.json at ${repoRoot}; okf-tools reads its config from there, so add one first.`,
    };
  }

  const config = readOkfConfig(text);

  if (!config.isOk) {
    return config;
  }

  const manifest: unknown = JSON.parse(text);

  if (!isPlainObject(manifest)) {
    return { isOk: false, reason: "package.json must hold a JSON object." };
  }

  const bundleDirs = selectBundleDirs({
    config: config.config,
    cwd,
    options,
    repoRoot,
  });

  if (bundleDirs.length === 0) {
    return { isOk: false, reason: describeNoBundles(packageJsonPath) };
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
      "No `okf.verifiedBy` set, so okf verify will need --by <actor>; pass --by to okf init to set one."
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

  const current = isPlainObject(manifest.okf) ? manifest.okf : {};

  const next = {
    ...current,
    ...(options.bundles.length > 0 ? { bundles: bundles.value } : {}),
    ...(options.skippedParts.length > 0 ? { skip: options.skippedParts } : {}),
    ...(verifiedBy === undefined
      ? {}
      : { verifiedBy: normalizeActor(verifiedBy) }),
  };

  return {
    isOk: true,
    value: {
      bundleDirs: bundles.value,
      text:
        JSON.stringify(next) === JSON.stringify(current)
          ? undefined
          : writeJsonMember({ key: "okf", text, value: next }),
    },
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
