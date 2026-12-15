/*
 * The one rule for which index lists a path, shared by `okf index`, `okf new`,
 * `okf mv`, `okf check` and `okf hook`, so adding a line, dropping a gone one
 * and the index house rules never disagree.
 *
 * - An `index.md` counts when its bundle holds it, as `okf check` reads the
 *   bundle: git would track it, and `isHeldFile` keeps it.
 *
 * - A path's index is the nearest held `index.md` in its folder or one above,
 *   up to the bundle that owns it, never an outer one.
 *
 * - A path under a dot-path or `okf.exclude` has no index, since the bundle
 *   doesn't hold a file there.
 */

import path from "node:path";

import { toPathKey } from "./git.ts";
import { INDEX_FILE } from "./index-links.ts";
import {
  findOwningBundle,
  isDotPath,
  isHeldFile,
  matchExcluded,
} from "./repo-paths.ts";

/**
 * Find the index that lists a path from the repo root, or `undefined` when
 * none does.
 */
export type IndexLister = (filePath: string) => string | undefined;

/**
 * Build the lister for a set of held indexes: each path's nearest held
 * `index.md`, by `toPathKey`, spelled as the set spells it.
 */
export function buildIndexLister(params: {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /** Globs for files left out of the bundles. @example ["kb/drafts"] */
  excludeGlobs: readonly string[];

  /**
   * The indexes the bundles hold, from the repo root.
   *
   * @example ["docs/decisions/index.md"]
   */
  indexPaths: Iterable<string>;
}): IndexLister {
  const { bundleDirs, excludeGlobs, indexPaths } = params;
  const isExcluded = matchExcluded(excludeGlobs);
  const held = new Map(
    [...indexPaths].map((indexPath) => [toPathKey(indexPath), indexPath])
  );

  const known = new Map<string, string | undefined>();

  // Each index sync asks about every record, so each path is walked once.
  return (filePath) => {
    if (!known.has(filePath)) {
      known.set(filePath, findNearest(filePath));
    }

    return known.get(filePath);
  };

  /** Walk up from a path's folder to the first held index, or none. */
  function findNearest(filePath: string): string | undefined {
    const owner = findOwningBundle({ bundleDirs, filePath });

    if (
      owner === undefined ||
      isDotPath({ bundleDir: owner, filePath }) ||
      isExcluded(filePath)
    ) {
      return undefined;
    }

    const ownerKey = toPathKey(owner);

    // The owner holds the path, so the walk reaches it, or `.` for the root.
    for (let folder = path.posix.dirname(filePath); ;) {
      const found = held.get(toPathKey(path.posix.join(folder, INDEX_FILE)));

      if (found !== undefined) {
        return found;
      }

      if (folder === "." || toPathKey(folder) === ownerKey) {
        return undefined;
      }

      folder = path.posix.dirname(folder);
    }
  }
}

/**
 * List the indexes the bundles hold, from the paths git would track, as
 * `readWorkingPaths` lists them.
 */
export function listHeldIndexes(params: {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /** Globs for files left out of the bundles. @example ["kb/drafts"] */
  excludeGlobs: readonly string[];

  /**
   * The paths git would track, from the repo root.
   *
   * @example ["docs/decisions/index.md", "docs/decisions/a.md"]
   */
  listed: readonly string[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string[] {
  const { bundleDirs, excludeGlobs, listed, repoRoot } = params;
  const isExcluded = matchExcluded(excludeGlobs);

  return listed.filter((filePath) => {
    const bundleDir = findOwningBundle({ bundleDirs, filePath });

    return (
      bundleDir !== undefined &&
      path.posix.basename(filePath) === INDEX_FILE &&
      isHeldFile({ bundleDir, filePath, isExcluded, repoRoot })
    );
  });
}
