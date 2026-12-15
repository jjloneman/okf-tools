/*
 * Whether a path a record names is on disk, spelled as the disk spells it.
 *
 * - §6 says paths are case-sensitive, but macOS and Windows find `A.md` when
 *   only `a.md` is there, so each name is checked against its folder's
 *   listing, and a check reads the same on every OS.
 *
 * - `makeSameFileProbe` asks another question: whether the disk finds a
 *   spelling as one given file, for `okf mv`'s links in another Unicode form.
 */

import { existsSync, lstatSync, readdirSync } from "node:fs";
import path from "node:path";

import { toPathKey } from "./git.ts";

/**
 * Make a probe for paths from the repo root that finds one only when each
 * name in it matches its folder's listing, case included.
 *
 * - Names are compared by `toPathKey`, since macOS finds a file by either
 *   Unicode form and git prints the composed one.
 *
 * - A folder that can't be listed, such as one without read permission,
 *   trusts the file system's own answer.
 *
 * @param repoRoot - The repo's root, as an absolute path.
 */
export function makeExactProbe(
  repoRoot: string
): (filePath: string) => boolean {
  const listings = new Map<string, ReadonlySet<string> | undefined>();
  const listFolder = (folder: string): ReadonlySet<string> | undefined => {
    if (!listings.has(folder)) {
      listings.set(folder, readNames(path.join(repoRoot, folder)));
    }

    return listings.get(folder);
  };

  return (filePath) => {
    if (!existsSync(path.join(repoRoot, filePath))) {
      return false;
    }

    const names = filePath
      .split("/")
      .filter((name) => name !== "" && name !== ".");

    return names.every((name, index) => {
      const listed = listFolder(names.slice(0, index).join("/"));

      return listed === undefined || listed.has(toPathKey(name));
    });
  };
}

/**
 * Make a probe for paths from the repo root that finds one only when the
 * disk finds it as one file: the same device and inode, by `lstat`.
 *
 * - macOS finds a file by either Unicode form, so both read as the file.
 *
 * - A disk that keeps the forms apart, as Linux does, finds another form as
 *   another file, or none; only a hard link reads as the same one, and it
 *   holds the same text.
 *
 * - `lstat` reads a symlink as itself, and its numbers are read as bigints,
 *   since an inode past 2^53 loses its last digits as a number.
 */
export function makeSameFileProbe(params: {
  /** The file's path from the repo root. @example "docs/café.md" */
  filePath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): (otherPath: string) => boolean {
  const { filePath, repoRoot } = params;

  return (otherPath) => {
    try {
      const fileStats = lstatSync(path.join(repoRoot, filePath), {
        bigint: true,
      });
      const otherStats = lstatSync(path.join(repoRoot, otherPath), {
        bigint: true,
      });

      return (
        fileStats.dev === otherStats.dev && fileStats.ino === otherStats.ino
      );
    } catch {
      return false;
    }
  };
}

/**
 * Read a folder's names by `toPathKey`, or `undefined` when it can't.
 *
 * @param folder - The folder's absolute path.
 */
function readNames(folder: string): ReadonlySet<string> | undefined {
  try {
    return new Set(readdirSync(folder).map(toPathKey));
  } catch {
    return undefined;
  }
}
