/*
 * The git calls that read history: the commits that changed a path, and which
 * commits others reach, always relative to the repo root.
 */
import type { Outcome } from "./outcome.ts";

import { readStatusPaths } from "./git-paths.ts";
import { describeGitFailure, runGit, toPathKey, tryGit } from "./git.ts";

/** A file renamed with no change, as `listExactRenames` lists it. */
export type ExactRename = {
  /** The path it had, from the repo root. @example "src/a.ts" */
  from: string;

  /** The path it has now, from the repo root. @example "src/lib/a.ts" */
  to: string;
};

/** A commit that changed a file. */
export type FileCommit = {
  /**
   * The commit's full hash.
   *
   * @example "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b"
   */
  hash: string;

  /**
   * The full hashes of the commit's parents, as committed, not as the path's
   * history simplifies them; empty for a root commit.
   *
   * @example `["0f1e2d3c4b5a69788796a5b4c3d2e1f0a9b8c7d6"]`
   */
  parents: string[];

  /**
   * The commit's hash as git abbreviates it.
   *
   * @example "1a2b3c4"
   */
  shortHash: string;
};

/** The changes git knows to a path, as `listPathChanges` reads them. */
export type PathChanges = {
  /**
   * The commits that changed the path or anything under it, newest first.
   *
   * @example `[{ committedAt: 1790000000, hash: "1a2b3c4d…", shortHash: "1a2b3c4" }]`
   */
  commits: PathCommit[];

  /**
   * Whether it has uncommitted changes, untracked files included.
   *
   * @example true
   */
  isDirty: boolean;
};

/**
 * The changes git knows to several paths, as `listPathChangesTogether` reads
 * them from one history with no merge.
 */
export type PathChangesTogether = {
  /**
   * The full hash of every commit that changed any of the paths, newest
   * first, which with no merge is also each one's place in the history: a
   * commit is an ancestor of every commit before it.
   *
   * @example `["1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b"]`
   */
  order: string[];

  /**
   * Each path's changes, in the order given.
   *
   * @example `[{ changes: { commits: [], isDirty: true }, filePath: "a.md" }]`
   */
  paths: {
    /** The path's changes. @example `{ commits: [], isDirty: true }` */
    changes: PathChanges;

    /** The path, as given. @example "a.md" */
    filePath: string;
  }[];
};

/** A commit that changed a path, with when it was committed. */
export type PathCommit = {
  /**
   * When it was committed, in whole seconds since the epoch, which a rebase,
   * a cherry-pick, or an amend resets to when it ran, so a commit that
   * landed late reads as late.
   *
   * @example 1790000000
   */
  committedAt: number;

  /**
   * The commit's full hash.
   *
   * @example "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b"
   */
  hash: string;

  /**
   * The full hashes of the commit's parents, as committed; empty for a root
   * commit.
   *
   * @example `["0f1e2d3c4b5a69788796a5b4c3d2e1f0a9b8c7d6"]`
   */
  parents: string[];

  /**
   * The commit's hash as git abbreviates it.
   *
   * @example "1a2b3c4"
   */
  shortHash: string;
};

/**
 * List the full hashes of the commits `HEAD` has that a base commit doesn't,
 * or none when git can't say.
 */
export function listBranchCommits(params: {
  /** The base commit, as a hash. @example "1a2b3c4d" */
  base: string;
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string[] {
  const { base, repoRoot } = params;

  return (tryGit({ args: ["rev-list", `${base}..HEAD`], repoRoot }) ?? "")
    .split("\n")
    .filter(Boolean);
}

/**
 * List the files renamed with no change from a commit to the working tree,
 * each from its path at the commit to its path now, in one `git diff`.
 *
 * - `--find-renames=100%` pairs a deleted file with an added one only when
 *   their content is the same, and `--diff-filter=R` keeps only those
 *   pairs, so a copy or a rename with any change isn't listed.
 *
 * - The working tree counts as git's index sees it, so a file moved with
 *   `git mv` is paired before it's committed, and one moved without telling
 *   git, whose new path is untracked, isn't.
 *
 * - git runs from the repo root, so every path is from there, whatever
 *   `diff.relative` says, with no `--no-relative`, which git before 2.28
 *   refuses.
 *
 * @returns each rename, as git lists them.
 */
export function listExactRenames(params: {
  /** The commit to diff from, as a full hash. @example "5e6f7a8b…" */
  commit: string;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): Outcome<ExactRename[]> {
  const { commit, repoRoot } = params;
  let output: string;

  try {
    output = runGit({
      args: [
        "diff",
        "--diff-filter=R",
        "--find-renames=100%",
        "--name-status",
        "--no-ext-diff",
        "-z",
        commit,
        "--",
      ],
      repoRoot,
    });
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't list the files renamed since ${commit}: ${describeGitFailure(error)}`,
    };
  }

  const renames: ExactRename[] = [];
  let from = "";

  // Each rename is its status, then the path it left, then the path it
  // took, every field ended by a NUL, so the last field is empty.
  for (const [index, field] of output.split("\0").entries()) {
    if (index % 3 === 1) {
      from = field;
    } else if (index % 3 === 2) {
      renames.push({ from, to: field });
    }
  }

  return { isOk: true, value: renames };
}

/**
 * List the commits that changed a file, newest first, under the name it has
 * now, each with its parents.
 *
 * - History from before a rename isn't followed, even under `log.follow`.
 *
 * - `--no-show-signature` keeps `log.showSignature`'s gpg lines out of the
 *   listing, which would read as hashes.
 */
export function listFileCommits(params: {
  /** The file's path, relative to the repo root. @example "kb/a.md" */
  filePath: string;
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<FileCommit[]> {
  const { filePath, repoRoot } = params;
  let output: string;

  try {
    output = runGit({
      args: [
        "log",
        "--no-follow",
        "--no-show-signature",
        "--format=%H %h %P",
        "--",
        filePath,
      ],
      repoRoot,
    });
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't read the history of ${filePath}: ${describeGitFailure(error)}`,
    };
  }

  return { isOk: true, value: readFileCommits(output) };
}

/**
 * List the changes git knows to a file or anything in a folder: its commits,
 * newest first, each with when it was committed, and whether it has
 * uncommitted changes, untracked files included.
 *
 * - `--no-follow`, since `log.follow` would refuse a folder, and
 *   `--no-show-signature`, as `listFileCommits` says.
 *
 * - Without `hasHead`, the branch has no commits for `git log` to read.
 */
export function listPathChanges(params: {
  /** The file's path, relative to the repo root. @example "kb/a.md" */
  filePath: string;
  /** Whether the branch has a commit for `git log` to read. @example true */
  hasHead: boolean;
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<PathChanges> {
  const { filePath, hasHead, repoRoot } = params;
  const status = readStatusPaths({ pathspecs: [filePath], repoRoot });

  if (!status.isOk) {
    return status;
  }

  let output = "";

  try {
    if (hasHead) {
      output = runGit({
        args: [
          "log",
          "--no-follow",
          "--no-show-signature",
          "--format=%H %h %ct %P",
          "--",
          filePath,
        ],
        repoRoot,
      });
    }
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't read the history of ${filePath}: ${describeGitFailure(error)}`,
    };
  }

  return {
    isOk: true,
    value: {
      commits: output.split("\n").filter(Boolean).map(readPathCommit),
      isDirty: status.value.length > 0,
    },
  };
}

/**
 * List the changes git knows to each of several paths, as `listPathChanges`
 * would for each one, in one `git status` and one `git log` over them all.
 *
 * - A commit counts for a path when `--name-only` names the path or a file
 *   under it: `--no-renames`, so a rename names the path it left too, and
 *   `--root`, so the first commit names its files whatever `log.showRoot`
 *   says.
 *
 * - A rename's or copy's origin counts as uncommitted, since `git status`
 *   asked about that path alone reports it deleted, or modified for a copy,
 *   whose origin git finds only among modified files.
 *
 * - A history with a merge fails, since git simplifies history at a merge by
 *   all the pathspecs at once, so it may follow a parent that one path's own
 *   `git log` wouldn't.
 *
 * - Names are compared by `toPathKey`, since git on macOS composes the
 *   pathspecs and the names it prints alike; elsewhere a spelling git doesn't
 *   match names no file on disk, so the source rules skip it.
 *
 * @returns each path's changes, in the order given, and the commits'
 *   order.
 */
export function listPathChangesTogether(params: {
  /** The files' paths, relative to the repo root. @example ["kb/a.md"] */
  filePaths: readonly string[];
  /** Whether the branch has a commit for `git log` to read. @example true */
  hasHead: boolean;
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<PathChangesTogether> {
  const { filePaths, hasHead, repoRoot } = params;

  if (
    hasHead &&
    tryGit({
      args: ["rev-list", "--merges", "--max-count=1", "HEAD"],
      repoRoot,
    }) !== ""
  ) {
    return {
      isOk: false,
      reason: "Couldn't rule out a merge in the history.",
    };
  }

  const status = readStatusPaths({ pathspecs: filePaths, repoRoot });

  if (!status.isOk) {
    return status;
  }

  let output = "";

  try {
    if (hasHead) {
      output = runGit({
        args: [
          "log",
          "--no-follow",
          "--no-renames",
          "--no-show-signature",
          "--root",
          "--name-only",
          "-z",
          "--format=%x00%H %h %ct %P",
          "--",
          ...filePaths,
        ],
        repoRoot,
      });
    }
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't read the history of ${filePaths.join(", ")}: ${describeGitFailure(error)}`,
    };
  }

  const commits = readNamedCommits(output);
  const dirtyKeys = status.value
    .flatMap(({ filePath, originPath }) =>
      originPath === undefined ? [filePath] : [filePath, originPath]
    )
    .map(toPathKey);

  return {
    isOk: true,
    value: {
      order: commits.map(({ commit }) => commit.hash),
      paths: filePaths.map((filePath) => {
        const key = toPathKey(filePath);
        const isUnder = (changedKey: string): boolean =>
          changedKey === key || changedKey.startsWith(`${key}/`);

        return {
          changes: {
            commits: commits
              .filter(({ pathKeys }) => pathKeys.some(isUnder))
              .map(({ commit }) => commit),
            isDirty: dirtyKeys.some(isUnder),
          },
          filePath,
        };
      }),
    },
  };
}

/**
 * List which of some commits aren't in the history of any of others, being
 * neither one of them nor an ancestor of one, in one `git rev-list`.
 *
 * - The hashes go in on stdin, so no list of them outgrows a command line.
 *
 * - Git walks only what the commits reach and the others don't, so it reads
 *   about as many commits as landed since the others.
 *
 * @returns the commits given that none of the others reach, by full hash.
 */
export function listUnreachedCommits(params: {
  /** The full hashes of the commits to sort out. @example `["1a2b3c4d…"]` */
  commits: readonly string[];

  /** The full hashes to reach them from. @example `["5e6f7a8b…"]` */
  from: readonly string[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): Outcome<Set<string>> {
  const { commits, from, repoRoot } = params;
  const wanted = new Set(commits);

  try {
    const output = runGit({
      args: ["rev-list", "--stdin"],
      input: [...commits, ...from.map((hash) => `^${hash}`), ""].join("\n"),
      repoRoot,
    });

    return {
      isOk: true,
      value: new Set(output.split("\n").filter((hash) => wanted.has(hash))),
    };
  } catch (error) {
    return { isOk: false, reason: describeGitFailure(error) };
  }
}

/**
 * List the commits that changed a file, newest first, that aren't in the
 * history of any of some others, each with its parents, in one `git log`.
 *
 * - `--full-history` keeps every merge that differs from a parent, and each
 *   side's commits, which a plain `git log` on a path drops when the merge
 *   took the file from one side, as a merge that undid the other side's
 *   change does.
 *
 * - The hashes go in on stdin, so no list of them outgrows a command line.
 *
 * @returns the commits, with their parents as committed.
 */
export function listUnseenFileCommits(params: {
  /** The file's path, relative to the repo root. @example "src/a.ts" */
  filePath: string;

  /** The full hashes whose history to leave out. @example `["5e6f7a8b…"]` */
  from: readonly string[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): Outcome<FileCommit[]> {
  const { filePath, from, repoRoot } = params;
  let output: string;

  try {
    output = runGit({
      args: [
        "log",
        "--full-history",
        "--no-follow",
        "--no-show-signature",
        "--format=%H %h %P",
        "--stdin",
        "--",
        filePath,
      ],
      input: ["HEAD", ...from.map((hash) => `^${hash}`), ""].join("\n"),
      repoRoot,
    });
  } catch (error) {
    return { isOk: false, reason: describeGitFailure(error) };
  }

  return { isOk: true, value: readFileCommits(output) };
}

/**
 * Read the commits `git log --format=%H %h %P` printed, one a line.
 *
 * @param output - What it printed.
 */
function readFileCommits(output: string): FileCommit[] {
  return output
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      // `%P` is empty for a root commit, but the space before it stays.
      const hashEnd = line.indexOf(" ");
      const shortHashEnd = line.indexOf(" ", hashEnd + 1);

      return {
        hash: line.slice(0, hashEnd),
        parents: line
          .slice(shortHashEnd + 1)
          .split(" ")
          .filter(Boolean),
        shortHash: line.slice(hashEnd + 1, shortHashEnd),
      };
    });
}

/**
 * Read `git log -z --name-only --format=%x00%H %h %ct %P` into each commit and
 * the keys of the paths it changed.
 *
 * - Each commit's line follows an empty field, and its first path follows a
 *   newline, which a name of its own may also start with.
 */
function readNamedCommits(output: string): {
  /** The commit, as its line reads. @example `{ hash: "1a2b…", … }` */
  commit: PathCommit;

  /** The keys of the paths it changed, by `toPathKey`. @example ["kb/a.md"] */
  pathKeys: string[];
}[] {
  const commits: {
    /** The commit, as its line reads. @example `{ hash: "1a2b…", … }` */
    commit: PathCommit;

    /** The keys of the paths it changed. @example ["kb/a.md"] */
    pathKeys: string[];
  }[] = [];
  let isCommitLine = false;
  let isFirstPath = false;
  let pathKeys: string[] = [];

  for (const field of output.split("\0")) {
    if (field === "") {
      isCommitLine = true;
    } else if (isCommitLine) {
      pathKeys = [];
      commits.push({ commit: readPathCommit(field), pathKeys });
      isCommitLine = false;
      isFirstPath = true;
    } else {
      pathKeys.push(toPathKey(isFirstPath ? field.slice(1) : field));
      isFirstPath = false;
    }
  }

  return commits;
}

/**
 * Read a commit's `%H %h %ct %P` line, as `listPathChanges` and
 * `listPathChangesTogether` ask `git log` for it.
 */
function readPathCommit(line: string): PathCommit {
  const hashEnd = line.indexOf(" ");
  const shortHashEnd = line.indexOf(" ", hashEnd + 1);

  // `%P` is empty for a root commit, but the space before it stays.
  const timeEnd = line.indexOf(" ", shortHashEnd + 1);

  return {
    committedAt: Number(line.slice(shortHashEnd + 1, timeEnd)),
    hash: line.slice(0, hashEnd),
    parents: line
      .slice(timeEnd + 1)
      .split(" ")
      .filter(Boolean),
    shortHash: line.slice(hashEnd + 1, shortHashEnd),
  };
}
