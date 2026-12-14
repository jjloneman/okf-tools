/*
 * Whether a path a record names is on disk, spelled as the disk spells it.
 *
 * - §6 says paths are case-sensitive, but macOS and Windows find `A.md` when
 *   only `a.md` is there, so each name is checked against its folder's
 *   listing, and a check reads the same on every OS.
 */
import { existsSync, readdirSync } from "node:fs";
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
