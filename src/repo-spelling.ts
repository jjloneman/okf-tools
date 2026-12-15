/*
 * Spelling a path as git's index or the disk does, for matching a name typed
 * in one Unicode form or case to the file git tracks.
 */

import { lstatSync, readdirSync, realpathSync } from "node:fs";
import path from "node:path";

import { listIndexPaths } from "./git-paths.ts";
import { toPathKey } from "./git.ts";

/**
 * git's index as a tree, for spelling a path as the index does: every path
 * it holds, folders included, and each folder's entries.
 */
export type GitIndex = {
  /**
   * Each folder's entries, as paths from the repo root, by the folder's path;
   * the root is `.`.
   *
   * @example `new Map([[".", ["docs"]], ["docs", ["docs/a.md"]]])`
   */
  entries: Map<string, string[]>;

  /**
   * Every file the index holds, and every folder above one.
   *
   * @example `new Set(["docs", "docs/a.md"])`
   */
  paths: Set<string>;
};

/**
 * Read the disk's spelling of a path from the repo root, every name in it, in
 * case and Unicode form, resolving it through the disk from the repo root's
 * real path.
 *
 * - Throws when the path is gone.
 */
export function readDiskSpelling(params: {
  /** The path to spell, from the repo root. @example "docs/Decisions/a.md" */
  filePath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string {
  const { filePath, repoRoot } = params;
  const realRoot = realpathSync.native(repoRoot);

  return toPosixPath(
    path.relative(realRoot, realpathSync.native(path.join(realRoot, filePath)))
  );
}

/**
 * Read git's index as a tree, in one `git ls-files` call; empty when git
 * can't be asked, so every path is spelled as the disk spells it.
 */
export function readGitIndex(repoRoot: string): GitIndex {
  const entries = new Map<string, string[]>();
  const paths = new Set<string>();

  for (const indexPath of listIndexPaths(repoRoot)) {
    // Each folder is added with its first file, so it's listed once.
    for (
      let entry = indexPath;
      entry !== "." && !paths.has(entry);
      entry = path.posix.dirname(entry)
    ) {
      const folder = path.posix.dirname(entry);
      const folderEntries = entries.get(folder) ?? [];

      paths.add(entry);
      folderEntries.push(entry);
      entries.set(folder, folderEntries);
    }
  }

  return { entries, paths };
}

/**
 * Read the disk's spelling of a path's last name, in case and Unicode form,
 * resolving it through the disk.
 */
export function readRealName(params: {
  /**
   * The path from the repo root to read the last name of.
   *
   * @example "docs/A.md"
   */
  filePath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string {
  const { filePath, repoRoot } = params;

  return path.basename(realpathSync.native(path.join(repoRoot, filePath)));
}

/**
 * Spell a path from the repo root as git will match it, since git compares
 * paths byte for byte: each name in it, folders first, as git's index spells
 * it when the disk resolves that spelling to the same file (see
 * `findIndexSpelling`), else as the disk spells it, in case and Unicode form.
 *
 * - The index wins, since after a rename only in case it can differ from the
 *   disk, and git matches the index.
 *
 * - Name by name, so a record git doesn't know yet, in a folder renamed only
 *   in case on disk, takes the index's spelling of the folder.
 *
 * - `readName` gives the disk's spelling of a name the index doesn't hold:
 *   `readRealName` for a path typed by hand, which must exist and must not
 *   be reached through a symlink, so resolving it changes only its spelling;
 *   the name as given for one listed from the disk or printed by git (see
 *   `spellListedPath`), which may be gone, as a deleted file is.
 */
export function spellForGit(params: {
  /** The record's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /**
   * Git's index, read as a tree.
   *
   * @example `{ entries: new Map(…), paths: new Set(…) }`
   */
  index: GitIndex;

  /**
   * Reads the disk's spelling of a path's last name, for one the index
   * doesn't hold.
   *
   * @example `(givenPath) => path.posix.basename(givenPath)`
   */
  readName: (givenPath: string) => string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string {
  const { filePath, index, readName, repoRoot } = params;
  let spelled = ".";

  // The repo root, `.`, has no names to spell.
  for (const name of filePath.split("/").filter((part) => part !== ".")) {
    const givenPath = path.posix.join(spelled, name);

    spelled =
      findIndexSpelling({ filePath: givenPath, index, repoRoot }) ??
      path.posix.join(spelled, readName(givenPath));
  }

  return spelled;
}

/**
 * Spell a path listed from the disk or printed by git as git will match it
 * (see `spellForGit`), keeping as given each name the index doesn't hold.
 */
export function spellListedPath(params: {
  /** The record's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /**
   * Git's index, read as a tree.
   *
   * @example `{ entries: new Map(…), paths: new Set(…) }`
   */
  index: GitIndex;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string {
  return spellForGit({
    ...params,
    readName: (givenPath) => path.posix.basename(givenPath),
  });
}

/**
 * The key two spellings of a name share when they differ only in case or
 * Unicode form, for narrowing which index entries to compare on disk, and
 * which bundle `okf hook` may find a path in.
 *
 * - Upper case first, so a final sigma and a medial one share a key.
 */
export function toFoldKey(filePath: string): string {
  return toPathKey(filePath).toUpperCase().toLowerCase();
}

/**
 * Express a relative path with `/` separators; the repo root itself is `.`,
 * which git and `path.posix` both read as is.
 */
export function toPosixPath(relativePath: string): string {
  return relativePath === ""
    ? "."
    : relativePath.split(path.sep).join(path.posix.sep);
}

/**
 * Find how git's index spells a path from the repo root, when the disk
 * resolves that spelling to the same file.
 *
 * - The path as given, when the index holds that spelling.
 *
 * - Otherwise an entry in the same folder that differs from it only in case
 *   or Unicode form and that the disk resolves to it (see `isDiskSpelling`),
 *   as after a rename only in case that git wasn't told about. Case only
 *   narrows the search; the disk decides, so a case-sensitive disk keeps two
 *   such names apart.
 *
 * @returns the index's spelling, or `undefined` when it holds none.
 */
function findIndexSpelling(params: {
  /**
   * The path to spell, a file or a folder, from the repo root.
   *
   * @example "docs/decisions/a.md"
   */
  filePath: string;

  /**
   * Git's index, read as a tree.
   *
   * @example `{ entries: new Map(…), paths: new Set(…) }`
   */
  index: GitIndex;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string | undefined {
  const { filePath, index, repoRoot } = params;

  if (index.paths.has(filePath)) {
    return filePath;
  }

  const key = toFoldKey(filePath);
  const entries = index.entries.get(path.posix.dirname(filePath)) ?? [];

  return entries.find(
    (entry) =>
      toFoldKey(entry) === key &&
      isDiskSpelling({ filePath, indexPath: entry, repoRoot })
  );
}

/**
 * Whether the disk resolves an index entry's spelling to the file at
 * `filePath`, both paths from the repo root, without listing that spelling as
 * a name of its own, as a case- or normalization-insensitive disk does.
 *
 * - Not following a symlink at either, and false when either can't be read.
 *
 * - A name of its own in the folder is a separate path to git, even a hard
 *   link to the same file, or one on a mount whose inode numbers are all
 *   alike.
 */
function isDiskSpelling(params: {
  /** The record's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /**
   * The index's spelling of the path, from the repo root.
   *
   * @example "docs/decisions/A.md"
   */
  indexPath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): boolean {
  const { filePath, indexPath, repoRoot } = params;

  try {
    const fileStats = lstatSync(path.join(repoRoot, filePath), {
      bigint: true,
    });
    const indexStats = lstatSync(path.join(repoRoot, indexPath), {
      bigint: true,
    });

    return (
      fileStats.dev === indexStats.dev &&
      fileStats.ino === indexStats.ino &&
      !readdirSync(path.join(repoRoot, path.posix.dirname(indexPath))).includes(
        path.posix.basename(indexPath)
      )
    );
  } catch {
    return false;
  }
}
