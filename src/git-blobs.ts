/*
 * The git calls that read a file's text as a commit holds it, or diff it since
 * one, always relative to the repo root.
 */
import { execFileSync } from "node:child_process";

import type { Outcome } from "./outcome.ts";

import { describeGitFailure, runGit } from "./git.ts";

/**
 * The similarity git needs to pair a file's old path with its new one, as
 * `--find-renames` takes it: one percent, so git pairs the two whenever they
 * share anything, since the diff names no other path to pair them with.
 */
const RENAME_SIMILARITY = "1%";

/**
 * Diff a file from a commit to the working tree, as plain text: no color, no
 * external diff driver, no text conversion, and never a "binary files differ"
 * line, whatever the config and `.gitattributes` say.
 *
 * - From another path the commit held the file at, git pairs the two paths
 *   as one rename, under `rename from` and `rename to` lines, when it finds
 *   them alike; otherwise it prints the old path deleted, and the new one
 *   only when git's index holds it.
 */
export function diffSince(params: {
  /** The commit to diff from, as a hash. @example "1a2b3c4d" */
  commit: string;

  /** The file's path, relative to the repo root. @example "kb/a.md" */
  filePath: string;

  /**
   * The file's path at the commit, when it was another, relative to the
   * repo root.
   *
   * @example "kb/old/a.md"
   */
  fromPath?: string | undefined;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<string> {
  const { commit, filePath, fromPath, repoRoot } = params;

  try {
    return {
      isOk: true,
      value: runGit({
        args: [
          "diff",
          "--no-color",
          "--no-ext-diff",
          "--no-textconv",
          "--text",
          ...(fromPath === undefined
            ? []
            : [`--find-renames=${RENAME_SIMILARITY}`]),
          commit,
          "--",
          ...(fromPath === undefined ? [] : [fromPath]),
          filePath,
        ],
        repoRoot,
      }),
    };
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't diff ${filePath} since ${commit}: ${describeGitFailure(error)}`,
    };
  }
}

/**
 * Read a file as `HEAD` holds it.
 *
 * - A record never committed reads as `undefined`, not as a failure (see
 *   `readTextAt`).
 */
export function readCommittedText(params: {
  /** The file's path, relative to the repo root. @example "kb/a.md" */
  filePath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<string | undefined> {
  return readTextAt({ ...params, ref: "HEAD" });
}

/**
 * Read a file as a commit holds it.
 *
 * - `git ls-tree` prints nothing for a path the commit doesn't have, so a
 *   file missing there reads as `undefined`, not as a failure.
 */
export function readTextAt(params: {
  /** The file's path, relative to the repo root. @example "kb/a.md" */
  filePath: string;

  /** The commit or ref to read the file at. @example "HEAD" */
  ref: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<string | undefined> {
  const { filePath, ref, repoRoot } = params;

  try {
    const entry = runGit({
      args: ["ls-tree", "-z", ref, "--", filePath],
      repoRoot,
    });

    return {
      isOk: true,
      value:
        entry === ""
          ? undefined
          : runGit({ args: ["show", `${ref}:${filePath}`], repoRoot }),
    };
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't read ${filePath} at ${ref}: ${describeGitFailure(error)}`,
    };
  }
}

/**
 * Read several files as commits hold them, each named `<commit>:<path>`, in
 * one `git cat-file --batch`.
 *
 * - The names go in on stdin, one a line, so a path with a line break can't
 *   be named, and fails.
 *
 * - A file the commit doesn't have, or a commit that doesn't exist, such as
 *   the parent of a root commit, reads as `undefined`.
 *
 * - The output is read as bytes, since git gives each file's size in bytes.
 *
 * @returns each file's text, by its name.
 */
export function readTextsAt(params: {
  /**
   * The files to read, each as `<commit>:<path>`, the path from the repo
   * root.
   *
   * @example `["1a2b3c4d…:kb/a.md"]`
   */
  names: readonly string[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): Outcome<Map<string, string | undefined>> {
  const { names, repoRoot } = params;

  if (names.some((name) => name.includes("\n"))) {
    return {
      isOk: false,
      reason: "git cat-file can't read a path with a line break",
    };
  }

  let output: Buffer;

  try {
    output = execFileSync("git", ["cat-file", "--batch"], {
      cwd: repoRoot,
      input: names.map((name) => `${name}\n`).join(""),
      maxBuffer: Infinity,
      stdio: ["pipe", "pipe", "pipe"],
    });
  } catch (error) {
    return { isOk: false, reason: describeGitFailure(error) };
  }

  const texts = new Map<string, string | undefined>();
  let position = 0;

  // Each answer is a header line, then, unless it says the file is missing,
  // the file's bytes and a line break.
  for (const name of names) {
    const headerEnd = output.indexOf("\n", position);
    const header = output.toString("utf8", position, headerEnd);

    position = headerEnd + 1;

    if (header.endsWith(" missing")) {
      texts.set(name, undefined);

      continue;
    }

    const size = Number(header.slice(header.lastIndexOf(" ") + 1));

    texts.set(name, output.toString("utf8", position, position + size));
    position += size + 1;
  }

  return { isOk: true, value: texts };
}
