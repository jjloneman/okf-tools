/*
 * Resolving bundles and record paths, always relative to the repo root: which
 * bundle holds a path, which paths a run names, and in what order.
 */

import { existsSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import picomatch from "picomatch";

import type { Outcome } from "./outcome.ts";

import { toPathKey } from "./git.ts";
import {
  type GitIndex,
  readGitIndex,
  readRealName,
  spellForGit,
  toPosixPath,
} from "./repo-spelling.ts";

/** Why a file is edited only at its own path. */
export const LINK_EXPLANATION =
  "Records are edited only at their own path, since git commits a symlink, not the file it points to.";

/**
 * The file names OKF reserves in a bundle, which are never records: the
 * listing and the update history.
 */
const RESERVED_FILES: ReadonlySet<string> = new Set(["index.md", "log.md"]);

/** Say why a path under a name starting with `.` isn't a record. */
export function describeDotName(recordPath: string): string {
  return `${recordPath} is under a name starting with ".", and OKF leaves those out of the bundle (§3.2).`;
}

/**
 * Find the first bundle that holds a path from the repo root, at any depth.
 *
 * @returns the bundle, or `undefined` when none holds it.
 */
export function findBundleDir(params: {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /**
   * The path from the repo root to find the bundle of.
   *
   * @example "docs/decisions/a.md"
   */
  filePath: string;
}): string | undefined {
  const { bundleDirs, filePath } = params;
  const key = toPathKey(filePath);

  return bundleDirs.find((bundleDir) => isInsideBundle({ bundleDir, key }));
}

/**
 * Find where a path from the repo root really leads, when a symlink in the
 * repo, at the path or any folder above it, sends it elsewhere.
 *
 * @returns the real path, or `undefined` when it's the path itself.
 */
export function findLinkedPath(params: {
  /** The path from the repo root to resolve. @example "docs/decisions/a.md" */
  filePath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string | undefined {
  const { filePath, repoRoot } = params;
  const realPath = realpathSync(path.join(repoRoot, filePath));

  return realPath === path.join(realpathSync(repoRoot), filePath)
    ? undefined
    : realPath;
}

/**
 * Find the bundle a path from the repo root belongs to: the deepest one that
 * holds it, so a bundle inside another owns its own files.
 *
 * @returns the bundle, or `undefined` when none holds it.
 */
export function findOwningBundle(params: {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /**
   * The path from the repo root to find the bundle of.
   *
   * @example "docs/decisions/a.md"
   */
  filePath: string;
}): string | undefined {
  const { bundleDirs, filePath } = params;
  const key = toPathKey(filePath);

  return bundleDirs
    .filter((bundleDir) => isInsideBundle({ bundleDir, key }))
    .sort((left, right) => toDepth(right) - toDepth(left))[0];
}

/** Whether a path exists and is a directory. */
export function isDirectory(directory: string): boolean {
  return existsSync(directory) && statSync(directory).isDirectory();
}

/**
 * Whether a path from the repo root is under a dot-path below its bundle,
 * such as `.drafts/a.md`, which OKF leaves out of the bundle (§3.2).
 */
export function isDotPath(params: {
  /** The bundle's folder from the repo root. @example "docs/decisions" */
  bundleDir: string;

  /** The path from the repo root. @example "docs/decisions/.drafts/a.md" */
  filePath: string;
}): boolean {
  const { bundleDir, filePath } = params;

  // Compared as keys, since a name git printed can differ from the
  // configured bundle's in Unicode form, and `..` would read as a dot-path.
  return path.posix
    .relative(toPathKey(bundleDir), toPathKey(filePath))
    .split("/")
    .some((part) => part.startsWith("."));
}

/** Whether a path exists and is a file. */
export function isFile(filePath: string): boolean {
  return existsSync(filePath) && statSync(filePath).isFile();
}

/**
 * Whether a bundle holds a file git would track, as `okf check` reads the
 * bundle: not under a dot-path, not excluded, on disk, and not a symlink
 * that leads out of the bundle (§3.2).
 */
export function isHeldFile(params: {
  /** The bundle's folder from the repo root. @example "docs/decisions" */
  bundleDir: string;

  /** The file's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /**
   * Whether a path from the repo root is left out by `okf.exclude`.
   *
   * @example `(filePath) => filePath.endsWith("draft.md")`
   */
  isExcluded: (filePath: string) => boolean;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): boolean {
  const { filePath, isExcluded, repoRoot } = params;

  // Existence first, since following a dangling link throws.
  return (
    !isDotPath(params) &&
    !isExcluded(filePath) &&
    existsSync(path.join(repoRoot, filePath)) &&
    isInsideOnDisk(params)
  );
}

/**
 * Whether a path's file name is a record's: an `.md`, other than `index.md`
 * and `log.md`, which OKF reserves at every level.
 */
export function isRecordFileName(filePath: string): boolean {
  return (
    filePath.endsWith(".md") &&
    !RESERVED_FILES.has(path.posix.basename(filePath))
  );
}

/**
 * Whether a path from the repo root is named like a record: an `.md` at any
 * depth inside a bundle, other than `index.md` and `log.md`, which OKF
 * reserves at every level (§3.1), and not under a name starting with `.`
 * below that bundle, which isn't part of it (§3.2).
 */
export function isRecordName(params: {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /** The path from the repo root to test. @example "docs/decisions/a.md" */
  filePath: string;
}): boolean {
  const { bundleDirs, filePath } = params;

  // A name git printed can differ from the disk's in Unicode form.
  const key = toPathKey(filePath);

  return (
    bundleDirs.some(
      (bundleDir) =>
        isInsideBundle({ bundleDir, key }) &&
        !isDotPath({ bundleDir, filePath })
    ) && isRecordFileName(filePath)
  );
}

/**
 * Whether a path from the repo root is named like a record and inside a
 * bundle, but under a name starting with `.` below it, which isn't part of
 * the bundle (§3.2); a reserved name, such as `index.md`, never is.
 */
export function isUnderDotName(params: {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /** The path from the repo root. @example "docs/decisions/.drafts/a.md" */
  filePath: string;
}): boolean {
  const { bundleDirs, filePath } = params;
  const key = toPathKey(filePath);

  return (
    isRecordFileName(filePath) &&
    bundleDirs.some(
      (bundleDir) =>
        isInsideBundle({ bundleDir, key }) && isDotPath({ bundleDir, filePath })
    )
  );
}

/**
 * Build a test of whether a path from the repo root is excluded: it, or a
 * folder above it, matches one of the globs.
 *
 * - Matching a folder excludes everything in it, so `docs/drafts` needs no
 *   `/**`.
 *
 * - Globs match dot files too, and compare by `toPathKey`, since git's
 *   spelling of a name can differ from the disk's in Unicode form.
 */
export function matchExcluded(
  excludeGlobs: readonly string[]
): (filePath: string) => boolean {
  const isMatch = picomatch(excludeGlobs.map(toPathKey), { dot: true });

  return (filePath) => {
    const segments = toPathKey(filePath).split("/");

    return segments.some((_, index) =>
      isMatch(segments.slice(0, index + 1).join("/"))
    );
  };
}

/**
 * Order paths from the repo root as records are listed: by the first bundle
 * that holds each, in bundle order, then by path in code-unit order.
 *
 * - A path held by two bundles, one inside the other, is listed once.
 *
 * - Paths in no bundle are left out.
 *
 * - Paths are compared by `toPathKey`, since git's spelling of a name can
 *   differ from the disk's in Unicode form.
 */
export function orderRecordPaths(params: {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /**
   * The paths from the repo root to order.
   *
   * @example ["docs/decisions/b.md", "docs/decisions/a.md"]
   */
  filePaths: Iterable<string>;
}): string[] {
  const { bundleDirs, filePaths } = params;
  const remaining = new Map<string, string>();

  for (const filePath of filePaths) {
    remaining.set(toPathKey(filePath), filePath);
  }

  return bundleDirs.flatMap((bundleDir) => {
    const held = [...remaining]
      .filter(([key]) => isInsideBundle({ bundleDir, key }))
      .map(([key, filePath]) => {
        remaining.delete(key);

        return filePath;
      });

    return held.sort();
  });
}

/**
 * Turn absolute bundle directories into paths from the repo root.
 *
 * - Each is spelled as git will match it (see `spellForGit`), so a bundle
 *   configured in another case or Unicode form, on a disk that accepts it,
 *   is the folder git knows.
 *
 * - The same directory given twice is kept once.
 *
 * - Fails on the first directory that is missing, outside the repo, or
 *   reached through a symlink, since git won't commit a path beyond one.
 */
export function resolveBundleDirs(params: {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<string[]> {
  const { bundleDirs, repoRoot } = params;
  const resolved: string[] = [];
  const index = readGitIndex(repoRoot);

  for (const absoluteDir of bundleDirs) {
    const relativeDir = toRepoPath({ absolutePath: absoluteDir, repoRoot });

    if (relativeDir === undefined) {
      return {
        isOk: false,
        reason: `${absoluteDir} is outside the repo at ${repoRoot}.`,
      };
    }

    if (!isDirectory(absoluteDir)) {
      return { isOk: false, reason: `No bundle directory at ${absoluteDir}.` };
    }

    const realPath = findLinkedPath({ filePath: relativeDir, repoRoot });

    if (realPath !== undefined) {
      return {
        isOk: false,
        reason: `The bundle ${absoluteDir} is a symlink, or inside one, to ${realPath}. ${LINK_EXPLANATION}`,
      };
    }

    const bundleDir = spellForGit({
      filePath: relativeDir,
      index,
      readName: (givenPath) => readRealName({ filePath: givenPath, repoRoot }),
      repoRoot,
    });

    if (!includesPath({ filePath: bundleDir, filePaths: resolved })) {
      resolved.push(bundleDir);
    }
  }

  return { isOk: true, value: resolved };
}

/**
 * Turn record paths from the command line into paths from the repo root.
 *
 * - Each must be an existing `.md` file at any depth inside one of the
 *   bundles, and not an `index.md` or `log.md`, or a path `excludeGlobs`
 *   matches.
 *
 * - Each is spelled as git will match it (see `spellForGit`), so a record
 *   named in another case or Unicode form, on a disk that accepts it, is the
 *   record git knows; one reached through a symlink keeps its spelling, for
 *   `loadCandidate` to refuse.
 *
 * - The same file named twice is kept once.
 */
export function resolveRecordPaths(params: {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /** The folder relative paths are resolved from. @example "/repo/docs" */
  cwd: string;

  /**
   * The globs, from the repo root, of the files to leave out.
   *
   * @example ["docs/decisions/drafts/**"]
   */
  excludeGlobs: readonly string[];

  /**
   * The record paths as typed, relative to `cwd`.
   *
   * @example ["decisions/a.md"]
   */
  recordPaths: readonly string[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<string[]> {
  const { bundleDirs, cwd, excludeGlobs, recordPaths, repoRoot } = params;
  const isExcluded = matchExcluded(excludeGlobs);
  const resolved: string[] = [];
  const index = readGitIndex(repoRoot);

  for (const recordPath of recordPaths) {
    const absolutePath = path.resolve(cwd, recordPath);
    const filePath = spellTypedPath({ absolutePath, index, repoRoot });

    if (filePath === undefined || !isRecordName({ bundleDirs, filePath })) {
      return {
        isOk: false,
        reason:
          filePath !== undefined && isUnderDotName({ bundleDirs, filePath })
            ? describeDotName(recordPath)
            : `${recordPath} isn't a record in ${bundleDirs.join(", ")}.`,
      };
    }

    if (isExcluded(filePath)) {
      return {
        isOk: false,
        reason: `${recordPath} is excluded by \`exclude\` in the okf config.`,
      };
    }

    if (!isFile(absolutePath)) {
      return { isOk: false, reason: `No record at ${recordPath}.` };
    }

    if (!includesPath({ filePath, filePaths: resolved })) {
      resolved.push(filePath);
    }
  }

  return { isOk: true, value: resolved };
}

/**
 * Spell a path typed by hand, or named by a tool, from the repo root as git
 * will match it (see `spellForGit`), so a file named in another case or
 * Unicode form, on a disk that accepts it, is the file git knows.
 *
 * - A path that isn't a file, or that a symlink in the repo leads elsewhere,
 *   keeps its spelling, for its caller to refuse.
 *
 * @returns the path, or `undefined` when it's outside the repo.
 */
export function spellTypedPath(params: {
  /**
   * The path, with its folder spelled as the repo root is.
   *
   * @example "/repo/docs/Decisions/a.md"
   */
  absolutePath: string;

  /**
   * Git's index, read as a tree.
   *
   * @example `readGitIndex("/repo")`
   */
  index: GitIndex;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string | undefined {
  const { absolutePath, index, repoRoot } = params;
  const typedPath = toRepoPath({ absolutePath, repoRoot });

  return typedPath !== undefined &&
    isFile(absolutePath) &&
    findLinkedPath({ filePath: typedPath, repoRoot }) === undefined
    ? spellForGit({
        filePath: typedPath,
        index,
        readName: (givenPath) =>
          readRealName({ filePath: givenPath, repoRoot }),
        repoRoot,
      })
    : typedPath;
}

/**
 * Express an absolute path from the repo root, with `/` separators.
 *
 * @returns the path, or `undefined` when it's outside the repo.
 */
export function toRepoPath(params: {
  /**
   * The absolute path to express from the repo root.
   *
   * @example "/repo/docs/decisions/a.md"
   */
  absolutePath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string | undefined {
  const { absolutePath, repoRoot } = params;
  const relativePath = path.relative(repoRoot, absolutePath);

  const isOutside =
    relativePath === ".." ||
    relativePath.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativePath);

  if (isOutside) {
    return undefined;
  }

  return toPosixPath(relativePath);
}

/**
 * Whether `filePaths` holds `filePath` in any Unicode form, since git on
 * macOS takes both forms for one file.
 */
function includesPath(params: {
  /** The record's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /** The paths to look through. @example ["docs/decisions/a.md"] */
  filePaths: readonly string[];
}): boolean {
  const { filePath, filePaths } = params;
  const key = toPathKey(filePath);

  return filePaths.some((resolvedPath) => toPathKey(resolvedPath) === key);
}

/**
 * Whether a path key is inside a bundle, at any depth; the repo root, `.`,
 * holds every path.
 */
function isInsideBundle(params: {
  /** The bundle's folder, from the repo root. @example "docs/decisions" */
  bundleDir: string;

  /**
   * The path key to test, from the repo root.
   *
   * @example "docs/decisions/a.md"
   */
  key: string;
}): boolean {
  const { bundleDir, key } = params;

  return bundleDir === "." || key.startsWith(`${toPathKey(bundleDir)}/`);
}

/**
 * Whether a file a path names lies inside its bundle once symlinks are
 * followed, since OKF never follows one out of the bundle (§3.2).
 */
function isInsideOnDisk(params: {
  /** The bundle's folder from the repo root. @example "docs/decisions" */
  bundleDir: string;

  /** The file's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): boolean {
  const { bundleDir, filePath, repoRoot } = params;
  const root = realpathSync(path.join(repoRoot, bundleDir));
  const target = realpathSync(path.join(repoRoot, filePath));
  const relative = path.relative(root, target);

  return relative !== ".." && !relative.startsWith(`..${path.sep}`);
}

/**
 * Count a bundle folder's depth, with the root bundle `.` at `0`, so a
 * folder one level down always counts deeper than it.
 */
function toDepth(bundleDir: string): number {
  return bundleDir === "." ? 0 : bundleDir.split("/").length;
}
