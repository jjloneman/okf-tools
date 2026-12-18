/*
 * Read a file `okf init` or `okf config` may write, refusing one it couldn't
 * write safely.
 *
 * - The file, or its nearest existing folder, must resolve inside the repo,
 *   so a write never lands through a symlink outside it.
 */

import { lstatSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

import type { Outcome } from "./outcome.ts";

import { describeError } from "./output.ts";

/**
 * Read a file the run may write, or `undefined` when it doesn't exist.
 *
 * - It, or its nearest existing folder, must resolve inside the repo; an
 *   existing one must be a file, and the nearest existing ancestor of a
 *   missing one a folder, so a write can't fail after others have landed.
 */
export function readRepoFile(params: {
  /**
   * The file's path from the repo root, with `/` separators.
   *
   * @example "AGENTS.md"
   */
  filePath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<string | undefined> {
  const { filePath, repoRoot } = params;
  const absolutePath = path.join(repoRoot, filePath);
  let existing = absolutePath;

  while (!isPresent(existing)) {
    existing = path.dirname(existing);
  }

  let realPath: string;

  try {
    realPath = realpathSync.native(existing);
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't follow ${path.relative(repoRoot, existing)}, a broken symlink or one that can't be read: ${describeError(error)}`,
    };
  }

  const relative = path.relative(realpathSync.native(repoRoot), realPath);

  if (
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    return {
      isOk: false,
      reason: `${filePath} leads through a symlink to ${realPath}, outside the repo; okf writes only inside it.`,
    };
  }

  const stats = lstatSync(realPath);

  if (existing !== absolutePath) {
    return stats.isDirectory()
      ? { isOk: true, value: undefined }
      : {
          isOk: false,
          reason: `${path.relative(repoRoot, existing)} isn't a folder, so ${filePath} can't be written.`,
        };
  }

  if (!stats.isFile()) {
    return { isOk: false, reason: `${filePath} isn't a file.` };
  }

  return { isOk: true, value: readFileSync(absolutePath, "utf8") };
}

/**
 * Whether anything is at a path, a broken symlink included, which
 * `existsSync` reports as missing.
 */
function isPresent(filePath: string): boolean {
  try {
    lstatSync(filePath);

    return true;
  } catch {
    return false;
  }
}
