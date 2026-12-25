/*
 * The git calls that say which version of each file some commits hold, and
 * diff several files at once, each from a version of its own.
 *
 * - `git diff` compares every file with one commit, so files signed off in
 *   different commits would each need a call. A scratch index, outside the
 *   repo, holds each file's own version instead, for one diff with `HEAD`.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Outcome } from "./outcome.ts";

import { describeGitFailure, runGit, tryGit } from "./git.ts";

/** The mode git gives the side of a change that doesn't have the file. */
const NO_FILE_MODE = "000000";

/**
 * Where one file's part of `git diff`'s output starts: only at its start or
 * after a newline, since `^` with the `m` flag also matches after a carriage
 * return, which a file's own text may hold.
 */
const FILE_DIFF_START = /(?<=^|\n)(?=diff --git )/u;

/** The git config that changes the prefixes `git diff` puts before a path. */
const PREFIX_CONFIG = "^diff\\.(noprefix|mnemonicprefix|srcprefix|dstprefix)$";

/** A line of that config that turns an option off, as git does by default. */
const PREFIX_CONFIG_OFF = /^diff\.(?:noprefix|mnemonicprefix) false$/u;

/**
 * Config that keeps git to the scratch index.
 *
 * - A split index's shared part would go in `.git`, and a file monitor would
 *   be started.
 *
 * - A `post-index-change` hook would run for an index that isn't the repo's.
 *   `hook.<event>.enabled` turns off one from a file or from git's config, and
 *   `core.hooksPath` one from a file for a git too old to know that switch. A
 *   git that runs hooks from config but lacks the switch, such as 2.54, still
 *   runs one from config.
 */
const SCRATCH_CONFIG = [
  "-c",
  "core.splitIndex=false",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "hook.post-index-change.enabled=false",
] as const;

/** A file to diff, from a version of its own. */
export type FileVersion = {
  /** The version to diff from. @example `{ blob: "3b18…", mode: "100644" }` */
  from: HeldFile;

  /** The file's path now, from the repo root. @example "kb/a.md" */
  path: string;
};

/** A file as a commit's tree holds it. */
export type HeldFile = {
  /** Its blob, as a full ID. @example "3b18e512dba79e4c8300dd08" */
  blob: string;

  /** Its mode, as git writes one, in octal. @example "100644" */
  mode: string;
};

/** What a commit did to a file. */
export type PathChange = {
  /**
   * The file it holds, or `undefined` for none.
   *
   * @example `{ blob: "3b18…", mode: "100644" }`
   */
  after: HeldFile | undefined;

  /** Whether a parent that differs from it has no such file. @example false */
  isNew: boolean;
};

/**
 * Diff each file from a version of its own to the one `HEAD` holds, as
 * `diffSince` would for each, in one `git diff`.
 *
 * - Each file needs a path of its own and a version that differs from
 *   `HEAD`'s, and `HEAD` must hold it.
 *
 * - The scratch index is the side git diffs to, so `-R` swaps the two back,
 *   and the prefixes with them. Config that sets other prefixes fails, since
 *   the options that undo the swap would hide it.
 *
 * @returns each file's diff, by its path, or why they can't be told.
 */
export function diffFilesTogether(params: {
  /**
   * The files.
   *
   * @example `[{ from: { blob: "3b18…", mode: "100644" }, path: "kb/a.md" }]`
   */
  files: readonly FileVersion[];

  /** The commit to diff to, as a full hash. @example "9a8b7c6d…" */
  head: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<Map<string, string>> {
  const { files, head, repoRoot } = params;

  const prefixes = tryGit({
    args: ["config", "--get-regexp", PREFIX_CONFIG],
    repoRoot,
  });

  if (
    prefixes?.split("\n").every((line) => PREFIX_CONFIG_OFF.test(line)) ===
    false
  ) {
    return { isOk: false, reason: "git's config sets the prefixes of a diff" };
  }

  let output: string;

  try {
    output = diffFromScratchIndex({ files, head, repoRoot });
  } catch (error) {
    return { isOk: false, reason: describeGitFailure(error) };
  }

  const diffs = splitByFile(output);

  // Git lists files by their paths' bytes, which a string's own order isn't.
  const paths = files
    .map((file) => file.path)
    .sort((left, right) =>
      Buffer.compare(Buffer.from(left), Buffer.from(right))
    );

  return diffs.length === paths.length
    ? {
        isOk: true,
        value: new Map(
          paths.map((name, index) => [name, String(diffs[index])])
        ),
      }
    : { isOk: false, reason: "git diffed other files than it was asked for" };
}

/**
 * List what each of some commits did to each of some paths, in one
 * `git diff-tree`.
 *
 * - A merge is compared with each of its parents.
 *
 * - The hashes go in on stdin, so no list of them outgrows a command line.
 *
 * @returns each change, by `<commit>:<path>`, for the paths a commit changed.
 */
export function listChangesAt(params: {
  /** The commits' full hashes. @example `["1a2b3c4d…"]` */
  commits: readonly string[];

  /** The paths, from the repo root. @example ["kb/a.md"] */
  paths: readonly string[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<Map<string, PathChange>> {
  const { commits, paths, repoRoot } = params;
  let output: string;

  try {
    output = runGit({
      args: [
        "diff-tree",
        "--stdin",
        "-m",
        "--no-renames",
        "--raw",
        "--root",
        "-r",
        "-z",
        "--",
        ...paths,
      ],
      input: [...commits, ""].join("\n"),
      repoRoot,
    });
  } catch (error) {
    return { isOk: false, reason: describeGitFailure(error) };
  }

  const changes = new Map<string, PathChange>();
  let commit = "";
  let entry: string | undefined;

  /*
   * A commit's hash, then for each file an entry, `:<old mode> <mode> <old
   * blob> <blob> <status>`, and its path, and for a merge the same again for
   * each parent, every field ended by a NUL, so the last field is empty.
   */
  for (const field of output.split("\0").slice(0, -1)) {
    if (entry !== undefined) {
      const key = `${commit}:${field}`;
      const [oldMode, mode, , blob] = entry.slice(1).split(" ");

      changes.set(key, {
        after:
          mode === NO_FILE_MODE
            ? undefined
            : { blob: String(blob), mode: String(mode) },
        isNew: oldMode === NO_FILE_MODE || changes.get(key)?.isNew === true,
      });

      entry = undefined;
    } else if (field.startsWith(":")) {
      entry = field;
    } else {
      commit = field;
    }
  }

  return { isOk: true, value: changes };
}

/**
 * Write the files' versions to a scratch index, and diff it with a commit.
 *
 * - The index is in a folder of its own in the OS's temporary folder, removed
 *   again whatever happens, and no object is written.
 *
 * - It throws when git, or the folder, fails.
 */
function diffFromScratchIndex(params: {
  /** The files. @example `[{ from: { … }, path: "kb/a.md" }]` */
  files: readonly FileVersion[];

  /** The commit to diff to, as a full hash. @example "9a8b7c6d…" */
  head: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string {
  const { files, head, repoRoot } = params;
  const scratch = mkdtempSync(path.join(tmpdir(), "okf-diff-"));
  const run = (command: {
    /** The arguments to git, after its config. @example ["diff"] */
    args: readonly string[];

    /** What to write to its stdin. @example "" */
    input: string;
  }): string =>
    execFileSync(
      "git",
      ["--literal-pathspecs", ...SCRATCH_CONFIG, ...command.args],
      {
        cwd: repoRoot,
        encoding: "utf8",
        env: { ...process.env, GIT_INDEX_FILE: path.join(scratch, "index") },
        input: command.input,
        maxBuffer: Infinity,
        stdio: ["pipe", "pipe", "pipe"],
      }
    );

  try {
    run({
      args: ["update-index", "-z", "--index-info"],
      input: files
        .map(({ from, path: name }) => `${from.mode} ${from.blob}\t${name}\0`)
        .join(""),
    });

    return run({
      args: [
        "diff",
        "--cached",
        "-R",
        "-O/dev/null",
        "--src-prefix=b/",
        "--dst-prefix=a/",
        "--no-color",
        "--no-ext-diff",
        "--no-textconv",
        "--text",
        head,
        "--",
        ...files.map((file) => file.path),
      ],
      input: "",
    });
  } finally {
    rmSync(scratch, { force: true, recursive: true });
  }
}

/**
 * Split `git diff`'s output into each file's part, in git's order.
 *
 * - No line of a file's text starts a part, since git puts a space, a sign or
 *   a backslash before each one.
 *
 * - A file that became a link, or the reverse, has two parts, which start
 *   with the same line, so they're joined.
 */
function splitByFile(output: string): string[] {
  const diffs = new Map<string, string>();

  for (const part of output.split(FILE_DIFF_START).filter(Boolean)) {
    const header = part.slice(0, part.indexOf("\n"));

    diffs.set(header, `${diffs.get(header) ?? ""}${part}`);
  }

  return [...diffs.values()];
}
