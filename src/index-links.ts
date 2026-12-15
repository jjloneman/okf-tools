/*
 * Where a record line in an index points: the file its link names, and
 * whether a path is in a folder.
 *
 * - Which index lists a path is `index-nearest.ts`'s one rule.
 */

import path from "node:path";

import { decodePath, hasScheme } from "./markdown.ts";

/** The file name of an index, which lists the records in its folder. */
export const INDEX_FILE = "index.md";

/** Whether a path from the repo root is in a folder or one below it. */
export function isInsideFolder(params: {
  /** The folder from the repo root, `.` for the root. @example "docs/d" */
  folder: string;

  /** The path from the repo root. @example "docs/d/sub/a.md" */
  linkedPath: string;
}): boolean {
  const { folder, linkedPath } = params;

  return folder === "." || linkedPath.startsWith(`${folder}/`);
}

/**
 * Wrap a probe of the disk so each path is probed once, since a path can be
 * linked from several lines.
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
 * Resolve a link target to a path from the repo root, by §6's rules, or
 * `undefined` for one that names no file in the repo: a URL, a bare
 * fragment, one that climbs out of the repo, or one with a leading `/` that
 * climbs out of the bundle or has no bundle to resolve from.
 */
export function resolveTarget(params: {
  /**
   * The index's bundle from the repo root, which a target with a leading `/`
   * resolves from, or `undefined` outside any bundle.
   *
   * @example "docs/decisions"
   */
  bundleDir: string | undefined;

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
  const { bundleDir, indexDir } = params;
  const target = params.target.replace(/^<(?<inner>.*)>$/u, "$<inner>");
  const filePart = target.replace(/[#?].*$/u, "");

  if (filePart === "" || filePart.startsWith("//") || hasScheme(filePart)) {
    return undefined;
  }

  const clean = decodePath(filePart);
  const isFromRoot = clean.startsWith("/");
  const base = isFromRoot ? bundleDir : indexDir;

  if (base === undefined) {
    return undefined;
  }

  const resolved = path.posix.join(base, clean);
  const isOutside =
    resolved === ".." ||
    resolved.startsWith("../") ||
    (isFromRoot && !isInsideFolder({ folder: base, linkedPath: resolved }));

  return isOutside ? undefined : resolved;
}
