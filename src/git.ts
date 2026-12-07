/*
 * The core of every git call the CLI makes, always relative to the repo root:
 * running git, reading its failures, the repo's root, config and base ref,
 * committing, and merging one file.
 *
 * - Every git call ignores stdin, since the prompts own the terminal, and
 *   pipes stdout and stderr, so git's messages never print over the prompts
 *   and a failure carries them on its error.
 *
 * - The history readers are in `git-history.ts`, the working tree and index
 *   readers in `git-paths.ts`, and the readers of a file's text at a commit
 *   in `git-blobs.ts`.
 */
import type { ExecFileSyncOptionsWithStringEncoding } from "node:child_process";

import { execFileSync, spawnSync } from "node:child_process";

import type { Outcome } from "./outcome.ts";

import { describeError } from "./output.ts";

/** The outcome of a commit: its short hash, or why it failed. */
export type CommitResult =
  | {
      /**
       * The new commit's short hash.
       *
       * @example "1a2b3c4"
       */
      hash: string;

      /**
       * Whether the commit was made; `true` here.
       *
       * @example true
       */
      isOk: true;
    }
  | {
      /**
       * Whether the commit was made; `false` here.
       *
       * @example false
       */
      isOk: false;

      /**
       * What git and its hooks printed.
       *
       * @example "eslint found 1 problem"
       */
      reason: string;
    };

/**
 * The fields a failed `execFileSync` call attaches to its error.
 *
 * - Each is `undefined` when the error doesn't carry it with its type, such
 *   as Node's `null` for the signal of a git that exited on its own.
 */
export type GitFailure = {
  /**
   * The system error code, set when git couldn't be started at all.
   *
   * @example "ENOENT"
   */
  code: string | undefined;

  /**
   * The signal that stopped git, such as a timeout's.
   *
   * @example "SIGTERM"
   */
  signal: string | undefined;

  /**
   * The status git exited with.
   *
   * @example 128
   */
  status: number | undefined;

  /**
   * What git printed to stderr before it failed.
   *
   * @example "fatal: not a git repository (or any of the parent directories): .git"
   */
  stderr: string | undefined;

  /**
   * What git printed to stdout before it failed, such as a hook's output.
   *
   * @example "eslint found 1 problem"
   */
  stdout: string | undefined;
};

/** A three-way merge of one file, as `mergeFile` reads it. */
export type MergedFile = {
  /**
   * How many conflicts git left markers for, at most 127; `0` for a clean
   * merge.
   *
   * @example 1
   */
  conflicts: number;

  /**
   * The merged file's bytes, as git wrote them.
   *
   * @example `Buffer.from("# Title\n")`
   */
  merged: Buffer;
};

/**
 * The states in which git refuses a commit of only some files, by the ref
 * each one leaves.
 */
const PARTIAL_COMMIT_BLOCKERS = [
  { name: "A merge", ref: "MERGE_HEAD" },
  { name: "A cherry-pick", ref: "CHERRY_PICK_HEAD" },
] as const;

/** The branch a record counts as changed against when `origin/HEAD` is unset. */
const FALLBACK_BASE_REF = "main";

/** The options every git call shares. */
const GIT_EXEC_OPTIONS = {
  encoding: "utf8",

  // Unbounded, since Node's 1 MiB default fails a listing of a large repo.
  maxBuffer: Infinity,
  stdio: ["ignore", "pipe", "pipe"],
} satisfies ExecFileSyncOptionsWithStringEncoding;

/** The remote default branch tried when `origin/HEAD` isn't set. */
const REMOTE_MAIN = "origin/main";

/** The hash a commit reports when git can't read it back. */
const UNKNOWN_HASH = "(hash unknown)";

/**
 * Say why git would refuse to commit just these files, before they're
 * written, so a refusal leaves them as they were.
 *
 * - A merge or cherry-pick in progress refuses a commit of only some files.
 *
 * - `git add --dry-run` refuses an ignored path, or one beyond a symlink,
 *   without staging anything.
 */
export function checkCommittable(params: {
  /** The files' paths, relative to the repo root. @example ["kb/a.md"] */
  filePaths: readonly string[];
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<undefined> {
  const { filePaths, repoRoot } = params;

  const blocker = PARTIAL_COMMIT_BLOCKERS.find(
    ({ ref }) =>
      tryGit({ args: ["rev-parse", "--quiet", "--verify", ref], repoRoot }) !==
      undefined
  );

  if (blocker !== undefined) {
    return {
      isOk: false,
      reason: `${blocker.name} is in progress, and git won't commit only some files during one; finish or abort it first.`,
    };
  }

  try {
    runGit({ args: ["add", "--dry-run", "--", ...filePaths], repoRoot });
  } catch (error) {
    return {
      isOk: false,
      reason: `git won't stage ${filePaths.join(", ")}: ${describeGitFailure(error)}`,
    };
  }

  return { isOk: true, value: undefined };
}

/**
 * Commit just the given files, so nothing else staged rides along.
 *
 * - When the commit fails (a hook rejects it), the files are unstaged again,
 *   so staging done before the run for those same files is lost; their
 *   content isn't.
 */
export function commitFiles(params: {
  /** The files' paths, relative to the repo root. @example ["kb/a.md"] */
  filePaths: readonly string[];
  /** The commit message. @example "docs: 📝 add a record" */
  message: string;
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): CommitResult {
  const { filePaths, message, repoRoot } = params;

  try {
    runGit({ args: ["add", "--", ...filePaths], repoRoot });
    runGit({ args: ["commit", "-m", message, "--", ...filePaths], repoRoot });
  } catch (error) {
    const { stderr, stdout } = readGitFailure(error);

    /*
     * Unstaged again, so the next unrelated commit doesn't pick them up; the
     * edits stay in the working tree.
     *
     * - Best effort: whatever broke the commit can break this too, and the
     *   commit's own output is what the person needs to see.
     */
    try {
      runGit({ args: ["reset", "--quiet", "--", ...filePaths], repoRoot });
    } catch {
      // The reason below already says the commit failed.
    }

    // `join` reads a missing stream as an empty string.
    return { isOk: false, reason: [stdout, stderr].join("") };
  }

  // The commit is made by now, so a hash git can't read isn't a failure.
  return {
    hash:
      tryGit({ args: ["rev-parse", "--short", "HEAD"], repoRoot }) ??
      UNKNOWN_HASH,
    isOk: true,
  };
}

/**
 * Say why a git call failed: what it printed to stderr, else the signal that
 * stopped it or the status it exited with, else its error.
 *
 * - Node's own message names only the command, so a git that printed nothing
 *   is described by its signal or status instead.
 */
export function describeGitFailure(error: unknown): string {
  const { signal, status, stderr } = readGitFailure(error);
  const detail = stderr?.trim() ?? "";

  if (detail !== "") {
    return detail;
  }

  if (signal !== undefined) {
    return `git was stopped by ${signal}`;
  }

  return status === undefined
    ? describeError(error)
    : `git exited with status ${String(status)}`;
}

/**
 * Find the root of the repo `cwd` is in.
 *
 * - Says why git failed rather than guessing: a missing `git` binary and a
 *   directory outside any repo are different problems.
 */
export function findRepoRoot(cwd: string): Outcome<string> {
  try {
    const value = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      ...GIT_EXEC_OPTIONS,
      cwd,
    }).trim();

    return { isOk: true, value };
  } catch (error) {
    return {
      isOk: false,
      reason:
        readGitFailure(error).code === "ENOENT"
          ? "git isn't installed, or isn't on PATH."
          : `Couldn't find the repo root: ${describeGitFailure(error)}`,
    };
  }
}

/**
 * Whether the repo is a shallow clone, whose oldest commits are listed without
 * their parents; `false` when git can't say.
 */
export function isShallowRepo(repoRoot: string): boolean {
  return (
    tryGit({ args: ["rev-parse", "--is-shallow-repository"], repoRoot }) ===
    "true"
  );
}

/**
 * Merge three versions of a file with `git merge-file`, git's own three-way
 * merge, writing nothing.
 *
 * - It runs from `cwd`, so the repo's `merge.conflictStyle` shapes the
 *   markers, as it does for git's own merge.
 *
 * - Bytes in and bytes out, so a file that isn't UTF-8 merges unchanged.
 *
 * @returns the merge and its conflict count, or why git couldn't merge.
 */
export function mergeFile(params: {
  /** The common ancestor's file. @example "/tmp/okf-merge/base" */
  basePath: string;

  /** Where git runs, for the repo's config. @example "/repo" */
  cwd: string;

  /**
   * The labels after the markers: ancestor, ours, theirs.
   *
   * @example `{ base: "base", ours: "HEAD", theirs: "main" }`
   */
  labels: {
    /**
     * The ancestor's label, after `|||||||`.
     *
     * @example "merged common ancestors"
     */
    base: string;

    /** The current side's label, after `<<<<<<<`. @example "HEAD" */
    ours: string;

    /** The other side's label, after `>>>>>>>`. @example "feature/x" */
    theirs: string;
  };

  /** How many characters each conflict marker is. @example 7 */
  markerSize: number;

  /** The current side's file. @example "/tmp/okf-merge/ours" */
  oursPath: string;

  /** The other side's file. @example "/tmp/okf-merge/theirs" */
  theirsPath: string;
}): Outcome<MergedFile> {
  const { basePath, cwd, labels, markerSize, oursPath, theirsPath } = params;
  const result = spawnSync(
    "git",
    [
      "merge-file",
      "--stdout",
      "--quiet",
      // As merge-ort diffs, so a body merges as git's own merge would.
      "--diff-algorithm=histogram",
      `--marker-size=${String(markerSize)}`,
      "-L",
      labels.ours,
      "-L",
      labels.base,
      "-L",
      labels.theirs,
      oursPath,
      basePath,
      theirsPath,
    ],
    // Unbounded, as for every other git call: a merge's output is the file.
    { cwd, maxBuffer: Infinity, stdio: ["ignore", "pipe", "pipe"] }
  );

  // At most 127 conflicts are counted; anything above is git's own error.
  if (
    result.error !== undefined ||
    result.status === null ||
    result.status > 127
  ) {
    return {
      isOk: false,
      reason: `git merge-file failed: ${
        result.error === undefined
          ? result.stderr.toString("utf8").trim()
          : describeError(result.error)
      }`,
    };
  }

  return {
    isOk: true,
    value: { conflicts: result.status, merged: result.stdout },
  };
}

/**
 * Read the ref a record counts as changed against: the remote's default
 * branch (`origin/HEAD`), else `origin/main`, else the local `main`.
 *
 * - A remote-tracking ref first, not a local branch of the same name, which a
 *   fresh clone may not have and which may be behind.
 *
 * - `origin/HEAD` is set by `git clone` but not by `git remote add`, so
 *   `origin/main` covers a repo that gained its remote later.
 */
export function readBaseRef(repoRoot: string): string {
  const remoteHead = tryGit({
    args: ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"],
    repoRoot,
  });

  if (remoteHead !== undefined) {
    return remoteHead;
  }

  const hasRemoteMain =
    tryGit({
      args: ["rev-parse", "--verify", "--quiet", `refs/remotes/${REMOTE_MAIN}`],
      repoRoot,
    }) !== undefined;

  return hasRemoteMain ? REMOTE_MAIN : FALLBACK_BASE_REF;
}

/**
 * Read a git config value as git would use it, from every scope.
 *
 * @returns the value, or `undefined` when it's unset or git can't read it.
 */
export function readConfigValue(params: {
  /** The config key. @example "merge.okf.driver" */
  key: string;
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string | undefined {
  const { key, repoRoot } = params;

  return tryGit({ args: ["config", "--get", key], repoRoot });
}

/**
 * Read what a failed `execFileSync` call attached to its error.
 *
 * - A `catch` binding is `unknown`, and Node documents these fields rather
 *   than typing them on the error, so each is checked rather than cast.
 */
export function readGitFailure(error: unknown): GitFailure {
  const readValue = (key: keyof GitFailure): unknown =>
    error instanceof Error ? Reflect.get(error, key) : undefined;
  const readField = (key: keyof GitFailure): string | undefined => {
    const value = readValue(key);

    return typeof value === "string" ? value : undefined;
  };
  const status = readValue("status");

  return {
    code: readField("code"),
    signal: readField("signal"),
    status: typeof status === "number" ? status : undefined,
    stderr: readField("stderr"),
    stdout: readField("stdout"),
  };
}

/**
 * Read the commit a branch's changes are judged against: where `HEAD` left
 * the base ref, else `HEAD` itself.
 *
 * - `HEAD`, when the base can't be read, such as in a shallow clone or a
 *   repo with no remote, so uncommitted changes are still judged.
 *
 * @returns the commit and whether it's the branch's base, or `undefined` in
 * a repo with no commits.
 */
export function readMergeBase(repoRoot: string):
  | {
      /**
       * The commit the branch's changes are judged against, as a hash.
       *
       * @example "1a2b3c4d5e6f"
       */
      commit: string;

      /**
       * Whether it is where the branch left the base ref, not just `HEAD`.
       *
       * @example true
       */
      isBranchBase: boolean;
    }
  | undefined {
  const mergeBase = tryGit({
    args: ["merge-base", readBaseRef(repoRoot), "HEAD"],
    repoRoot,
  });

  if (mergeBase !== undefined) {
    return { commit: mergeBase, isBranchBase: true };
  }

  const head = tryGit({
    args: ["rev-parse", "--verify", "--quiet", "HEAD"],
    repoRoot,
  });

  return head === undefined ? undefined : { commit: head, isBranchBase: false };
}

/**
 * Run a git command from the repo root.
 *
 * @returns its standard output.
 */
export function runGit(params: {
  /** The arguments to git, after `git`. @example ["status", "--porcelain"] */
  args: readonly string[];

  /** What to write to its stdin, closed without it. @example "1a2b3c4d…" */
  input?: string | undefined;
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string {
  const { args, input, repoRoot } = params;

  // Literal, so a record named `[ab].md` names only itself, never `a.md`.
  return execFileSync("git", ["--literal-pathspecs", ...args], {
    ...GIT_EXEC_OPTIONS,
    cwd: repoRoot,
    ...(input === undefined
      ? {}
      : { input, stdio: ["pipe", "pipe", "pipe"] as const }),
  });
}

/**
 * The key two spellings of one path from the repo root share, for comparing
 * a name from the disk with one git printed.
 *
 * - NFC, since git on macOS composes the names it prints
 *   (`core.precomposeUnicode`), while the disk keeps the form the file was
 *   created with, which some tools write decomposed.
 */
export function toPathKey(filePath: string): string {
  return filePath.normalize("NFC");
}

/**
 * Run a git command that may fail.
 *
 * @returns its trimmed output, or `undefined` when it failed.
 */
export function tryGit(
  params: Parameters<typeof runGit>[0]
): string | undefined {
  try {
    return runGit(params).trim();
  } catch {
    return undefined;
  }
}

/** Set a git config value in the repo's own config, `.git/config`. */
export function writeConfigValue(params: {
  /** The config key. @example "merge.okf.driver" */
  key: string;
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
  /** The value to set. @example "okf sign-off stamps" */
  value: string;
}): Outcome<undefined> {
  const { key, repoRoot, value } = params;

  try {
    runGit({ args: ["config", "--local", key, value], repoRoot });

    return { isOk: true, value: undefined };
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't set ${key}: ${describeGitFailure(error)}`,
    };
  }
}
