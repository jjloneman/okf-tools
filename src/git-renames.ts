/*
 * The git calls that find files renamed with no change, or paired with a
 * change by similarity, and the pure chain that joins two diffs into one,
 * always relative to the repo root.
 *
 * - A diff against the working tree reads every tracked file's state, so it
 *   costs about as much as the repo is large, while a diff between two
 *   commits skips every folder whose tree didn't change.
 *
 * - So a commit is diffed against `HEAD`, and `HEAD` once against the
 *   working tree, however many commits are diffed, and the two are chained.
 */

import type { Outcome } from "./outcome.ts";

import { describeGitFailure, runGit } from "./git.ts";

/**
 * The status `git diff --name-status` gives a rename whose content is the
 * same, `R` and git's similarity score.
 */
const EXACT_RENAME = "R100";

/**
 * The lowest similarity `listSimilarRenames` lets git pair at: a probe on
 * 2026-12-09 scored a module of two imports and one line of code 33% once
 * moved a folder deeper, and one of eight imports 9%.
 */
const MIN_SIMILARITY = "1%";

/** What one `git diff` with exact rename detection says changed. */
export type ExactChanges = {
  /**
   * Each file renamed with no change, as git paired it.
   *
   * @example `[{ from: "src/a.ts", to: "src/lib/a.ts" }]`
   */
  renames: ExactRename[];

  /**
   * Every path the diff names, either side of a rename included, as git
   * prints it.
   *
   * @example `new Set(["src/a.ts", "src/lib/a.ts", "src/b.ts"])`
   */
  touched: Set<string>;
};

/** A file renamed with no change. */
export type ExactRename = {
  /** The path it had, from the repo root. @example "src/a.ts" */
  from: string;

  /** The path it has now, from the repo root. @example "src/lib/a.ts" */
  to: string;
};

/** `HEAD`'s commit, and what changed from it to the working tree. */
export type HeadChanges = {
  /**
   * What changed from `HEAD` to the working tree, or nothing where files are
   * judged as `HEAD` holds them, as `readHeadAlone` reads it.
   *
   * @example `{ renames: [], touched: new Set(["src/a.ts"]) }`
   */
  changes: ExactChanges;

  /** `HEAD`'s commit, as a full hash. @example "9a8b7c6d…" */
  head: string;
};

/**
 * Chain a diff from a commit to `HEAD` with one from `HEAD` to the working
 * tree, into the files renamed with no change from the commit to the working
 * tree.
 *
 * - Each pair names a path gone from the working tree, whose content at the
 *   commit a path the commit didn't have holds now, so it never names a
 *   rename with a change.
 *
 * - A rename to `HEAD` counts when the working tree touches neither path, or,
 *   when it renamed the new path again whole, from the old path to the
 *   newest, unless the commit had that path.
 *
 * - A rename in the working tree counts when nothing to `HEAD` touched either
 *   path.
 *
 * - Anything else is left out, so its record's findings stay as before,
 *   even where the one diff from the commit would pair two files whose
 *   content met only across both, such as a file deleted to `HEAD` that a
 *   file added in the working tree copies.
 *
 * - Paths are joined as git prints them, never by `toPathKey`, so two
 *   spellings of one name that the tree holds as two files are never joined.
 *
 * @returns each rename, from its path at the commit to its path now.
 */
export function chainRenames(params: {
  /**
   * What changed from `HEAD` to the working tree.
   *
   * @example `listExactChanges({ from: head, repoRoot })`
   */
  sinceHead: ExactChanges;

  /**
   * What changed from the commit to `HEAD`.
   *
   * @example `listExactChanges({ from: commit, repoRoot, to: head })`
   */
  toHead: ExactChanges;
}): ExactRename[] {
  const { sinceHead, toHead } = params;
  const movedOn = new Map(
    sinceHead.renames.map(({ from, to }) => [from, to] as const)
  );

  const committed = toHead.renames.flatMap(({ from, to }) => {
    if (sinceHead.touched.has(from)) {
      return [];
    }

    if (!sinceHead.touched.has(to)) {
      return [{ from, to }];
    }

    const newest = movedOn.get(to);

    // A path the commit had was renamed or deleted before `HEAD`, so the
    // one diff would compare it with the commit's file, not pair it.
    return newest === undefined || toHead.touched.has(newest)
      ? []
      : [{ from, to: newest }];
  });

  const uncommitted = sinceHead.renames.filter(
    ({ from, to }) => !toHead.touched.has(from) && !toHead.touched.has(to)
  );

  return [...committed, ...uncommitted];
}

/**
 * List what each of some commits changed from its one parent, with renames
 * paired only when their content is the same, in one `git log --no-walk`.
 *
 * - `--find-renames=100%` pairs files as `listExactChanges` says.
 *
 * - The hashes go in on stdin, so no list of them outgrows a command line.
 *
 * - A merge shows no diff, so give only commits with one parent.
 *
 * @returns each commit that changed a file, by full hash, with its changes.
 */
export function listCommitChanges(params: {
  /** The commits' full hashes. @example `["1a2b3c4d…"]` */
  commits: readonly string[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): Outcome<Map<string, ExactChanges>> {
  const { commits, repoRoot } = params;
  let output: string;

  try {
    output = runGit({
      args: [
        "log",
        "--no-walk=unsorted",
        "--stdin",
        "--find-renames=100%",
        "--name-status",
        "--no-show-signature",
        "-z",
        "--format=%x00%H",
      ],
      input: [...commits, ""].join("\n"),
      repoRoot,
    });
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't list the files changed in a record's history: ${describeGitFailure(error)}`,
    };
  }

  return { isOk: true, value: readCommitChanges(output) };
}

/**
 * List what changed from a commit to another, or to the working tree, with
 * renames paired only when their content is the same, in one `git diff`.
 *
 * - `--find-renames=100%` pairs a deleted file with an added one only when
 *   their content is the same, and turns off the copies `diff.renames` may
 *   ask for, so a rename with any change is a deletion and an addition.
 *
 * - The working tree counts as git's index sees it, so a file moved with
 *   `git mv` is paired before it's committed, and one moved without telling
 *   git, whose new path is untracked, isn't.
 *
 * - git runs from the repo root, so every path is from there, whatever
 *   `diff.relative` says, with no `--no-relative`, which git before 2.28
 *   refuses.
 *
 * @returns each rename, as git lists them, and every path the diff names.
 */
export function listExactChanges(params: {
  /** The commit to diff from, as a full hash. @example "5e6f7a8b…" */
  from: string;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /**
   * The commit to diff to, as a full hash, or none for the working tree.
   *
   * @example "9a8b7c6d…"
   */
  to?: string;
}): Outcome<ExactChanges> {
  const { from, repoRoot, to } = params;
  let output: string;

  try {
    output = runGit({
      args: [
        "diff",
        "--find-renames=100%",
        "--name-status",
        "--no-ext-diff",
        "-z",
        from,
        ...(to === undefined ? [] : [to]),
        "--",
      ],
      repoRoot,
    });
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't list the files renamed ${to === undefined ? "in the working tree " : ""}since ${from}: ${describeGitFailure(error)}`,
    };
  }

  return { isOk: true, value: readNameStatus(output) };
}

/**
 * List the files renamed with a change from a commit to another, as git
 * pairs them by similarity, in one `git diff`.
 *
 * - `--find-renames=1%` pairs a deleted file with its most similar added
 *   one, however little they share, since a small module whose lines are
 *   mostly imports scores well under git's default of 50% once those
 *   imports move, so the caller must judge each pair itself.
 *
 * - Only the paths given are diffed, so git scores no file the caller
 *   can't use, such as a moved asset, however many the diff touches; with
 *   none given, nothing is.
 *
 * - When the paths don't fit on git's command line, every file is diffed
 *   instead, so a branch that touches that many still has its moves found.
 *
 * - git's `diff.renameLimit` still applies: past it, git pairs nothing by
 *   similarity and warns on stderr, so the files read as deleted and added.
 *
 * @returns each pair git scored under 100%, as git lists them.
 */
export function listSimilarRenames(params: {
  /** The commit to diff from, as a full hash. @example "5e6f7a8b…" */
  from: string;

  /**
   * The paths to diff, either side of a rename, from the repo root.
   *
   * @example `["src/a.ts", "src/lib/a.ts"]`
   */
  paths: readonly string[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /** The commit to diff to, as a full hash. @example "9a8b7c6d…" */
  to: string;
}): Outcome<ExactRename[]> {
  const { from, paths, repoRoot, to } = params;

  if (paths.length === 0) {
    return { isOk: true, value: [] };
  }

  const diff = (pathspec: readonly string[]): string =>
    runGit({
      args: [
        "diff",
        `--find-renames=${MIN_SIMILARITY}`,
        "--diff-filter=R",
        "--name-status",
        "--no-ext-diff",
        "-z",
        from,
        to,
        "--",
        ...pathspec,
      ],
      repoRoot,
    });
  let output: string;

  try {
    try {
      output = diff(paths);
    } catch (error) {
      if (!isTooLong(error)) {
        throw error;
      }

      output = diff([]);
    }
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't list the files moved since ${from}: ${describeGitFailure(error)}`,
    };
  }

  const renames: ExactRename[] = [];
  let status: string | undefined;
  let firstPath: string | undefined;

  // Each entry is its status, such as `R091`, then the two paths, every
  // field ended by a NUL, so the last field is empty.
  for (const field of output.split("\0").slice(0, -1)) {
    if (status === undefined) {
      status = field;
    } else if (firstPath === undefined) {
      firstPath = field;
    } else {
      if (status !== EXACT_RENAME) {
        renames.push({ from: firstPath, to: field });
      }

      status = undefined;
      firstPath = undefined;
    }
  }

  return { isOk: true, value: renames };
}

/**
 * Read `HEAD`'s commit with nothing changed since it, for judging files as
 * `HEAD` holds them, whatever the working tree does.
 */
export function readHeadAlone(repoRoot: string): Outcome<HeadChanges> {
  const head = readHeadCommit(repoRoot);

  return head.isOk
    ? {
        isOk: true,
        value: {
          changes: { renames: [], touched: new Set() },
          head: head.value,
        },
      }
    : head;
}

/**
 * Read `HEAD`'s commit as a full hash, so every diff in one check names the
 * same commit, even when `HEAD` moves partway.
 */
export function readHeadCommit(repoRoot: string): Outcome<string> {
  try {
    return {
      isOk: true,
      value: runGit({
        args: ["rev-parse", "--verify", "HEAD^{commit}"],
        repoRoot,
      }).trim(),
    };
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't read HEAD's commit: ${describeGitFailure(error)}`,
    };
  }
}

/** Read `HEAD`'s commit, and what changed from it to the working tree. */
export function readWorkingTree(repoRoot: string): Outcome<HeadChanges> {
  const head = readHeadCommit(repoRoot);

  if (!head.isOk) {
    return head;
  }

  const changes = listExactChanges({ from: head.value, repoRoot });

  return changes.isOk
    ? { isOk: true, value: { changes: changes.value, head: head.value } }
    : changes;
}

/** Say whether a command failed for arguments longer than the OS takes. */
function isTooLong(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "E2BIG";
}

/**
 * Read `git log -z --name-status --format=%x00%H`'s output into each
 * commit's changes.
 *
 * - Each commit's hash follows an empty field, and its first status follows
 *   a newline.
 */
function readCommitChanges(output: string): Map<string, ExactChanges> {
  const fields = new Map<string, string[]>();
  let isCommitLine = false;
  let current: string[] = [];

  for (const field of output.split("\0")) {
    if (field === "") {
      isCommitLine = true;
    } else if (isCommitLine) {
      current = [];
      fields.set(field, current);
      isCommitLine = false;
    } else {
      current.push(current.length === 0 ? field.slice(1) : field);
    }
  }

  return new Map(
    [...fields].map(([hash, entries]) => [
      hash,
      readNameStatus([...entries, ""].join("\0")),
    ])
  );
}

/**
 * Read `git diff --name-status -z`'s output: each entry is its status, then
 * one path, or two for a rename or a copy, every field ended by a NUL, so
 * the last field is empty.
 */
function readNameStatus(output: string): ExactChanges {
  const renames: ExactRename[] = [];
  const touched = new Set<string>();
  let status = "";
  let pathsLeft = 0;
  let firstPath = "";

  for (const field of output.split("\0").slice(0, -1)) {
    if (pathsLeft === 0) {
      status = field;
      pathsLeft = /^[CR]/u.test(field) ? 2 : 1;

      continue;
    }

    touched.add(field);
    pathsLeft -= 1;

    if (pathsLeft === 1) {
      firstPath = field;
    } else if (status.startsWith("R")) {
      renames.push({ from: firstPath, to: field });
    }
  }

  return { renames, touched };
}
