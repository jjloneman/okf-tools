/*
 * How `okf mv` spells the paths it plans, so each file is planned once and a
 * new path is spelled as git will list it.
 *
 * - §6 says nothing of Unicode forms; macOS finds a file by either form, and
 *   git there lists a name composed (`core.precomposeUnicode`), so one file
 *   can be listed under two spellings, and a path typed decomposed names a
 *   file git will list composed.
 */

import path from "node:path";

import { makeSameFileProbe } from "./exact-paths.ts";
import { toPathKey, tryGit } from "./git.ts";
import { toRepoPath } from "./repo-paths.ts";

/**
 * Whether git lists each name composed (NFC), as `core.precomposeUnicode`,
 * which `git init` sets on macOS, asks; `false` when it's unset or git can't
 * read it.
 *
 * @param repoRoot - The repo's root, as an absolute path.
 */
export function doesGitPrecompose(repoRoot: string): boolean {
  return (
    tryGit({
      args: ["config", "--type=bool", "--get", "core.precomposeUnicode"],
      repoRoot,
    }) === "true"
  );
}

/**
 * Keep one spelling of each file the disk finds under two, as macOS does for
 * a name git lists in both Unicode forms, in the given order.
 *
 * - Two spellings are one file when their `toPathKey` matches and the disk
 *   finds them as the same device and inode, so a disk that keeps the forms
 *   apart, as Linux does, keeps both.
 *
 * - The spelling kept is `preferred` when it's one of them, else the
 *   composed one, as git lists it, else the first.
 */
export function foldSameFiles(params: {
  /**
   * The paths from the repo root, in the order to keep.
   *
   * @example ["docs/decisions/café.md", "docs/decisions/café.md"]
   */
  filePaths: readonly string[];

  /** The spelling to keep for its file. @example "docs/decisions/café.md" */
  preferred: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string[] {
  const { filePaths, preferred, repoRoot } = params;
  const rank = (filePath: string): number => {
    if (filePath === preferred) {
      return 0;
    }

    return filePath === toPathKey(filePath) ? 1 : 2;
  };
  const byKey = new Map<string, string[]>();
  const kept = new Set<string>();

  for (const filePath of [...filePaths].sort((a, b) => rank(a) - rank(b))) {
    const key = toPathKey(filePath);
    const group = byKey.get(key) ?? [];
    const isSameFile = makeSameFileProbe({ filePath, repoRoot });

    if (group.some((other) => isSameFile(other))) {
      continue;
    }

    byKey.set(key, [...group, filePath]);
    kept.add(filePath);
  }

  return filePaths.filter((filePath) => kept.has(filePath));
}

/**
 * Spell a new path typed by hand as git will list it: composed from the repo
 * root where git lists names composed, else as typed.
 *
 * - Only the part from the repo root, so a repo whose own folder is named
 *   decomposed is still found.
 *
 * - A relative path stays relative, so a refusal names it as typed, unless
 *   respelling it would name another path, as when it climbs out of the
 *   repo and back in, or `cwd` is spelled decomposed; then it's absolute.
 *
 * @returns the path as typed, or respelled: relative to `cwd` where that
 *   still names it, else absolute.
 */
export function spellNewPath(params: {
  /** The folder a relative path is typed from. @example "/repo/docs" */
  cwd: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** The path as typed. @example "decisions/crème.md" */
  typedPath: string;
}): string {
  const { cwd, repoRoot, typedPath } = params;
  const repoPath = toRepoPath({
    absolutePath: path.resolve(cwd, typedPath),
    repoRoot,
  });

  if (repoPath === undefined || !doesGitPrecompose(repoRoot)) {
    return typedPath;
  }

  const composed = toPathKey(repoPath);

  if (composed === repoPath) {
    return typedPath;
  }

  const relative = toPathKey(typedPath);
  const isInRepo =
    !path.isAbsolute(typedPath) &&
    toRepoPath({ absolutePath: path.resolve(cwd, relative), repoRoot }) ===
      composed;

  return isInRepo ? relative : path.join(repoRoot, composed);
}
