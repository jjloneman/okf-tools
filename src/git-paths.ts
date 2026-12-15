/*
 * The git calls that read the working tree and the index: which paths git
 * tracks, ignores, or sees changed, always relative to the repo root.
 */

import type { Outcome } from "./outcome.ts";

import { describeGitFailure, readBaseRef, runGit, toPathKey } from "./git.ts";

/** The changed files under the bundles, and whether the branch diff worked. */
export type ChangedPaths = {
  /**
   * Whether the diff against the base branch could be read.
   *
   * @example true
   */
  hasBranchDiff: boolean;

  /**
   * Paths from the repo root, as git prints them, or as git's index spells
   * them when `listBundleChanges` returns them: the branch diff and the
   * working tree together.
   *
   * @example `new Set(["docs/decisions/package-promise.md"])`
   */
  paths: Set<string>;

  /**
   * The working tree's share of `paths` that `HEAD` already has: what
   * `git status` reported, files new to the repo left out, each as its
   * `toPathKey`.
   *
   * @example `new Set(["docs/decisions/package-promise.md"])`
   */
  statusPaths: Set<string>;
};

/** A path `git status` reports, as `readStatusPaths` reads it. */
export type StatusPath = {
  /**
   * The path from the repo root, as git prints it.
   *
   * @example "docs/decisions/package-promise.md"
   */
  filePath: string;

  /**
   * Whether git's index has it and `HEAD` doesn't: added, or the new path of
   * a rename or copy, as `git add`, `git add -N` and `git mv` leave it.
   *
   * @example false
   */
  isAdded: boolean;

  /**
   * Whether `HEAD` doesn't have it: untracked, or added.
   *
   * @example false
   */
  isNew: boolean;

  /**
   * The path a rename or copy came from, or `undefined` for anything else.
   *
   * @example "docs/decisions/old-name.md"
   */
  originPath: string | undefined;
};

/**
 * A `git status --porcelain` entry for a file git's index has and `HEAD`
 * doesn't: added, renamed or copied in the index column, or added or renamed
 * with intent to add in the worktree column, as `git add -N` leaves it.
 */
const ADDED_TO_INDEX = /^(?:[ACR].|.[AR])/u;

/** A porcelain status entry marked as a rename or copy, in either column. */
const RENAME_OR_COPY = /^(?:[CR].|.[CR])/u;

/**
 * A `git status --porcelain` entry for a file `HEAD` doesn't have: untracked,
 * added to the index, or added with intent to add.
 */
const NEW_FILE = /^(?:\?\?|A.|.A)/u;

/**
 * List the changed files under the bundles, from the branch diff and the
 * working tree.
 *
 * - A branch diff that fails only narrows the list; a `git status` that
 *   fails is an error, since the working tree is what most runs sign.
 */
export function listChangedPaths(params: {
  /**
   * The bundle folders, relative to the repo root.
   *
   * @example ["docs/decisions"]
   */
  bundleDirs: readonly string[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<ChangedPaths> {
  const { bundleDirs, repoRoot } = params;
  const paths = new Set<string>();
  const baseRef = readBaseRef(repoRoot);
  let hasBranchDiff = true;

  try {
    runGit({
      args: [
        "diff",
        "--name-only",
        "-z",
        `${baseRef}...HEAD`,
        "--",
        ...bundleDirs,
      ],
      repoRoot,
    })
      .split("\0")
      .filter(Boolean)
      .forEach((changedPath) => paths.add(changedPath));
  } catch {
    hasBranchDiff = false;
  }

  const status = readStatusPaths({ pathspecs: bundleDirs, repoRoot });

  if (!status.isOk) {
    return status;
  }

  status.value.forEach(({ filePath }) => paths.add(filePath));

  const statusPaths = new Set(
    status.value
      .filter(({ isNew }) => !isNew)
      .map(({ filePath }) => toPathKey(filePath))
  );

  return { isOk: true, value: { hasBranchDiff, paths, statusPaths } };
}

/**
 * List which of the files git sees uncommitted changes to, in one `git status`
 * call.
 *
 * - Each is returned as the caller spelled it, matched to git's spelling by
 *   `toPathKey`.
 *
 * - `shouldSkipNew` leaves out files `HEAD` doesn't have, whose every line is
 *   new, for a warning about changes besides the sign-off.
 */
export function listDirtyPaths(params: {
  /** The files' paths, relative to the repo root. @example ["kb/a.md"] */
  filePaths: readonly string[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** Whether to leave out files `HEAD` doesn't have. @example false */
  shouldSkipNew?: boolean;
}): Outcome<string[]> {
  const { filePaths, repoRoot, shouldSkipNew = false } = params;
  const status = readStatusPaths({ pathspecs: filePaths, repoRoot });

  if (!status.isOk) {
    return status;
  }

  const dirtyPaths = new Set(
    status.value
      .filter(({ isNew }) => !shouldSkipNew || !isNew)
      .map(({ filePath }) => toPathKey(filePath))
  );

  return {
    isOk: true,
    value: filePaths.filter((filePath) => dirtyPaths.has(toPathKey(filePath))),
  };
}

/**
 * List the folders under a bundle that git ignores, each as its `toPathKey`,
 * without a trailing `/`.
 *
 * - Only whole folders, such as `node_modules`, or an untracked one holding
 *   only ignored files, so a walk can skip them; a file git ignores in a
 *   folder it doesn't isn't listed.
 */
export function listIgnoredFolders(params: {
  /**
   * The bundle's folder, relative to the repo root.
   *
   * @example "docs/decisions"
   */
  bundleDir: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<Set<string>> {
  const { bundleDir, repoRoot } = params;
  let output: string;

  try {
    output = runGit({
      args: [
        "ls-files",
        "-z",
        "--others",
        "--ignored",
        "--exclude-standard",
        "--directory",
        "--",
        bundleDir,
      ],
      repoRoot,
    });
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't list the folders git ignores in ${bundleDir}: ${describeGitFailure(error)}`,
    };
  }

  return {
    isOk: true,
    value: new Set(
      output
        .split("\0")
        .filter((ignoredPath) => ignoredPath.endsWith("/"))
        .map((ignoredPath) => toPathKey(ignoredPath.slice(0, -1)))
    ),
  };
}

/**
 * List every path git's index holds, spelled as the index does, in one
 * `git ls-files` call; empty when git can't be asked.
 *
 * - Not trimmed, since a file name may start with a space.
 */
export function listIndexPaths(repoRoot: string): string[] {
  try {
    return runGit({ args: ["ls-files", "-z"], repoRoot })
      .split("\0")
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * List every path in the working tree git would track: those in its index,
 * and untracked ones it doesn't ignore, in one `git ls-files` call; empty when
 * git can't be asked.
 *
 * - Not trimmed, since a file name may start with a space.
 */
export function listWorkingPaths(repoRoot: string): string[] {
  const listed = readWorkingPaths(repoRoot);

  return listed.isOk ? listed.value : [];
}

/**
 * List the paths `git status` reports under the pathspecs, untracked files
 * included, each marked when `HEAD` doesn't have it.
 *
 * - A rename or copy, marked in either status column, is followed by an extra
 *   entry holding its origin path, kept as the entry's `originPath`.
 *
 * - A failure names the pathspecs, so the person knows which files it was
 *   reading.
 */
export function readStatusPaths(params: {
  /** The paths to ask `git status` about. @example ["kb/a.md"] */
  pathspecs: readonly string[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<StatusPath[]> {
  const { pathspecs, repoRoot } = params;
  const statusPaths: StatusPath[] = [];
  let output: string;
  let renamed: StatusPath | undefined;

  try {
    output = runGit({
      args: ["status", "--porcelain", "-z", "-uall", "--", ...pathspecs],
      repoRoot,
    });
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't read git status for ${pathspecs.join(", ")}: ${describeGitFailure(error)}`,
    };
  }

  output
    .split("\0")
    .filter(Boolean)
    .forEach((entry) => {
      if (renamed !== undefined) {
        renamed.originPath = entry;
        renamed = undefined;

        return;
      }

      const statusPath: StatusPath = {
        filePath: entry.slice(3),
        isAdded: ADDED_TO_INDEX.test(entry),
        isNew: NEW_FILE.test(entry),
        originPath: undefined,
      };

      statusPaths.push(statusPath);
      renamed = RENAME_OR_COPY.test(entry) ? statusPath : undefined;
    });

  return { isOk: true, value: statusPaths };
}

/**
 * List every path in the working tree git would track, as `listWorkingPaths`
 * does, each once, or say why git couldn't be asked.
 *
 * - Each once, since git lists a conflicted path once per stage.
 */
export function readWorkingPaths(repoRoot: string): Outcome<string[]> {
  try {
    const output = runGit({
      args: ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      repoRoot,
    });

    return {
      isOk: true,
      value: [...new Set(output.split("\0"))].filter(Boolean),
    };
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't list the files git tracks: ${describeGitFailure(error)}`,
    };
  }
}
