/*
 * The commits that changed each of several files, each file's history read on
 * from its own point, for a record's moves in `record-lineage.ts` and for
 * `sign-off-diffs.ts`.
 */

import type { Outcome } from "./outcome.ts";

import {
  type FileCommit,
  listFileCommits,
  readNamedCommits,
} from "./git-history.ts";
import { runGit, toPathKey, tryGit } from "./git.ts";

/** A file whose history to read, and where to start. */
export type FileHistory = {
  /**
   * The commit whose parent to read the history from, as a full hash, or
   * `undefined` to read it from `head`. It must have changed the file, as
   * the commit that moved a record on from its old path did.
   *
   * @example "1a2b3c4d…"
   */
  after: string | undefined;

  /** The file's path, relative to the repo root. @example "kb/a.md" */
  filePath: string;
};

/**
 * List the commits that changed each of several files, newest first, as
 * `listFileCommits` would for each one, in one `git log` over them all.
 *
 * - With no merge, a commit's place in that log is its place in the history,
 *   so the commits before `after` are the ones listed past it.
 *
 * - With a merge, each file is read alone, since git simplifies history at a
 *   merge by all the pathspecs at once, as `listPathChangesTogether` says. So
 *   is each one when the log fails, so a failure names its own file, and when
 *   two paths differ only in Unicode form, which `toPathKey` can't tell apart.
 *
 * @returns each file, as given and in that order, with its commits, or why
 *   git couldn't list them.
 */
export function listFileCommitsTogether<File extends FileHistory>(params: {
  /**
   * The files, and where to start each one's history.
   *
   * @example `[{ after: undefined, filePath: "kb/a.md" }]`
   */
  files: readonly File[];

  /** The commit whose history holds every `after`. @example "HEAD" */
  head: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): {
  /** Its commits. @example `{ isOk: true, value: [{ hash: "1a2b…", … }] }` */
  commits: Outcome<FileCommit[]>;

  /** The file. @example `{ after: undefined, filePath: "kb/a.md" }` */
  file: File;
}[] {
  const { files, head, repoRoot } = params;
  const paths = [...new Set(files.map(({ filePath }) => filePath))];
  const named =
    files.length > 1 && new Set(paths.map(toPathKey)).size === paths.length
      ? listNamedCommits({ head, paths, repoRoot })
      : undefined;

  if (named === undefined) {
    return files.map((file) => ({
      commits: listFileCommits({
        filePath: file.filePath,
        from: file.after === undefined ? head : `${file.after}^`,
        repoRoot,
      }),
      file,
    }));
  }

  return files.map((file) => {
    const key = toPathKey(file.filePath);
    const start =
      named.findIndex(({ commit }) => commit.hash === file.after) + 1;
    const value = named
      .slice(start)
      .filter(({ pathKeys }) =>
        pathKeys.some(
          (changedKey) => changedKey === key || changedKey.startsWith(`${key}/`)
        )
      )
      .map(({ commit: { hash, parents, shortHash } }) => ({
        hash,
        parents,
        shortHash,
      }));

    return { commits: { isOk: true, value }, file };
  });
}

/**
 * List the commits that changed any of the files, newest first, each with the
 * paths it changed, or `undefined` when the history has a merge or git can't
 * say.
 */
function listNamedCommits(params: {
  /** The commit whose history to read. @example "HEAD" */
  head: string;

  /** The files' paths, each once. @example ["kb/a.md"] */
  paths: readonly string[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): ReturnType<typeof readNamedCommits> | undefined {
  const { head, paths, repoRoot } = params;
  const merges = tryGit({
    args: ["rev-list", "--merges", "--max-count=1", head],
    repoRoot,
  });

  if (merges !== "") {
    return undefined;
  }

  try {
    return readNamedCommits(
      runGit({
        args: [
          "log",
          "--no-follow",
          "--no-renames",
          "--no-show-signature",
          "--root",
          "--name-only",
          "-z",
          "--format=%x00%H %h %ct %P",
          head,
          "--",
          ...paths,
        ],
        repoRoot,
      })
    );
  } catch {
    return undefined;
  }
}
