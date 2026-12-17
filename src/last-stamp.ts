/*
 * Which re-stamp or sign-off each record's sources are compared with in a
 * history with a merge, for `renamed-sources.ts` and `split-sources.ts`.
 *
 * - It's the one that has every other in its history, as the newest has
 *   with no merge: whoever wrote it saw what all of them did, so what
 *   counts is what a cited file held there and holds now, not which
 *   commits came between.
 *
 * - `HEAD`'s stamp must still rest on it, as `restamp-commits.ts` says, since
 *   a merge resolved by hand can put an older stamp back.
 *
 * - Two that never saw each other leave a record with none, so its files
 *   aren't followed, since each may have been written against another
 *   version of a file.
 */

import type { StampCommit, UnseenCommits } from "./check-file.ts";
import type { CitingFile } from "./check-history.ts";
import type { Outcome } from "./outcome.ts";

import { describeGitFailure, runGit } from "./git.ts";
import { isRenameCandidate } from "./renamed-sources.ts";

/**
 * Mark the re-stamp or sign-off each record in `unseen` is compared with, as
 * `UnseenCommits.comparedStamp`, when one has every other in its history.
 *
 * - Only a record that cites a path git history has that's gone, or one with
 *   a change that's unseen or uncommitted, is read, since no other has a
 *   file to follow.
 *
 * - Git is asked only about a record with two re-stamps or more, once for
 *   the records that share them.
 *
 * @returns why git couldn't say, one line a record, which then keeps its
 *   findings.
 */
export function markComparedStamps(params: {
  /**
   * The re-stamps and sign-offs each record's stamp at `HEAD` still rests
   * on, by its path from the repo root.
   *
   * @example `new Map([["kb/a.md", [{ hash: "1a2b3c4d…", … }]]])`
   */
  carried: ReadonlyMap<string, readonly StampCommit[]>;

  /**
   * Each file read, with the paths in the repo its `sources` cite.
   *
   * @example `[{ file, paths: ["src/check.ts"] }]`
   */
  cited: readonly CitingFile[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /**
   * Each record's unseen commits, by its path from the repo root, which
   * gets each record's compared re-stamp.
   *
   * @example `new Map([["kb/a.md", { restamps, unseen, … }]])`
   */
  unseen: Map<string, UnseenCommits>;
}): string[] {
  const { carried, cited, repoRoot, unseen } = params;
  const failures: string[] = [];
  const lastByStamps = new Map<string, Outcome<readonly string[]>>();

  for (const { file, paths } of cited) {
    const { filePath } = file;
    const commits = unseen.get(filePath);
    const stamps = carried.get(filePath) ?? [];

    if (
      commits === undefined ||
      stamps.length === 0 ||
      !paths.some((cites) =>
        isRenameCandidate({ commits, file, filePath: cites })
      )
    ) {
      continue;
    }

    const { restamps } = commits;
    const key = restamps.join(" ");
    const last =
      lastByStamps.get(key) ?? listLastCommits({ commits: restamps, repoRoot });

    lastByStamps.set(key, last);

    if (!last.isOk) {
      failures.push(
        `Couldn't tell which re-stamp or sign-off of ${filePath} saw the others: ${last.reason}; T006 to T008 judge its renamed and split sources as changed.`
      );

      continue;
    }

    const [only, ...others] = last.value;

    unseen.set(filePath, {
      ...commits,
      comparedStamp:
        others.length === 0
          ? stamps.find(({ hash }) => hash === only)
          : undefined,
    });
  }

  return failures;
}

/**
 * List which of some commits are in the history of none of the others, in
 * one `git merge-base`, or none for a single commit.
 *
 * - The hashes are arguments, since the command reads none from stdin; one
 *   record's re-stamps are far too few to outgrow a command line.
 */
function listLastCommits(params: {
  /** The commits, as full hashes. @example `["1a2b3c4d…", "5e6f7a8b…"]` */
  commits: readonly string[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): Outcome<readonly string[]> {
  const { commits, repoRoot } = params;

  if (commits.length < 2) {
    return { isOk: true, value: commits };
  }

  try {
    const output = runGit({
      args: ["merge-base", "--independent", ...commits],
      repoRoot,
    });

    return { isOk: true, value: output.trim().split("\n") };
  } catch (error) {
    return { isOk: false, reason: describeGitFailure(error) };
  }
}
