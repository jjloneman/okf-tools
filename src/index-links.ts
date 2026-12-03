/*
 * Where a record line in an index points: the file its link names, and
 * whether this index is the one that would list a record there.
 *
 * - `okf index` drops a gone line only where it's this index's, so a line
 *   another index lists, or the person wrote, is kept.
 */
import path from "node:path";

import { hasScheme } from "./markdown.ts";

/** The file name of an index, which lists the records in its folder. */
export const INDEX_FILE = "index.md";

/**
 * Whether a path from the repo root is in a folder or one below it; never
 * an absolute path, whose walk up would end at `/`, not `.`.
 */
export function isInsideFolder(params: {
  /** The folder from the repo root, `.` for the root. @example "docs/d" */
  folder: string;
  /** The path from the repo root. @example "docs/d/sub/a.md" */
  linkedPath: string;
}): boolean {
  const { folder, linkedPath } = params;

  if (path.posix.isAbsolute(linkedPath)) {
    return false;
  }

  return folder === "." || linkedPath.startsWith(`${folder}/`);
}

/**
 * Whether this index is the nearest `index.md` to a linked path, the one that
 * would list a record there: the path is in its folder or one below, with no
 * `index.md` in a folder between.
 */
export function isNearestIndex(params: {
  /**
   * Whether a path from the repo root exists on disk.
   *
   * @example `(filePath) => existsSync(path.join(repoRoot, filePath))`
   */
  doesExist: (filePath: string) => boolean;

  /**
   * The index's folder from the repo root, `.` for the root.
   *
   * @example "docs/decisions"
   */
  indexDir: string;

  /** The linked path from the repo root. @example "docs/decisions/a.md" */
  linkedPath: string;
}): boolean {
  const { doesExist, indexDir, linkedPath } = params;

  if (!isInsideFolder({ folder: indexDir, linkedPath })) {
    return false;
  }

  for (
    let folder = path.posix.dirname(linkedPath);
    folder !== indexDir;
    folder = path.posix.dirname(folder)
  ) {
    if (doesExist(path.posix.join(folder, INDEX_FILE))) {
      return false;
    }
  }

  return true;
}

/**
 * Wrap a probe of the disk so each path is probed once: each gone line
 * probes the folders above it, which its neighbors share.
 */
export function rememberProbes(
  doesExist: (filePath: string) => boolean
): (filePath: string) => boolean {
  const found = new Map<string, boolean>();

  return (filePath) => {
    const wasFound = found.get(filePath);

    if (wasFound !== undefined) {
      return wasFound;
    }

    const isFound = doesExist(filePath);

    found.set(filePath, isFound);

    return isFound;
  };
}

/**
 * Resolve a link target to a path from the repo root, or `undefined` for one
 * that names no file in the repo: a URL, an absolute path, a bare fragment,
 * or one that climbs out of it.
 */
export function resolveTarget(params: {
  /**
   * The index's folder from the repo root, `.` for the root.
   *
   * @example "docs/decisions"
   */
  indexDir: string;

  /**
   * The link target as written, which may be in angle brackets.
   *
   * @example "a.md"
   */
  target: string;
}): string | undefined {
  const { indexDir } = params;
  const target = params.target.replace(/^<(?<inner>.*)>$/u, "$<inner>");
  const filePart = target.replace(/[#?].*$/u, "");

  if (filePart === "" || filePart.startsWith("/") || hasScheme(filePart)) {
    return undefined;
  }

  let decoded: string;

  try {
    decoded = decodeURIComponent(filePart);
  } catch {
    decoded = filePart;
  }

  const resolved = path.posix.normalize(path.posix.join(indexDir, decoded));

  return resolved === ".." || resolved.startsWith("../") ? undefined : resolved;
}
