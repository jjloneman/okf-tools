/*
 * Which cited files git renamed with no change since a record's newest
 * re-stamp or sign-off, so `T008` can say where a gone source went and
 * `T007` doesn't warn about the path it took.
 *
 * - A rename counts only from a path the record cited at that re-stamp or
 *   sign-off, read from the record as that commit holds it, so citing a new
 *   path by hand never hides a change.
 *
 * - The commit is diffed against `HEAD`, and `HEAD` against the working
 *   tree, with git pairing only a deleted and an added file of the same
 *   content, and the two chained as `git-renames.ts` says, so a rename with
 *   any change, or one undone, counts as before, and a rename followed by
 *   more renames is listed once, from the first path to the last.
 *
 * - The working tree is diffed once, however many re-stamps are, since that
 *   diff reads every tracked file's state, and `HEAD` is read once, so each
 *   diff names the same commit.
 *
 * - Only a record that cites a path git history has that's gone from the
 *   working tree, or one with a change that's unseen or uncommitted and no
 *   file at the re-stamp, as a rename's new path has, is diffed, so a
 *   record `T007` and `T008` have nothing to say about runs no more git,
 *   and the rest share one `git cat-file --batch` to tell.
 *
 * - Only a history with no merge is read, since there the newest re-stamp
 *   saw every earlier one; with a merge, another re-stamp's text may have
 *   been written against another version of the file, as `import-only.ts`
 *   says, so a rename counts as before.
 *
 * - Paths are keyed by `toPathKey`, since git on macOS composes the names
 *   it prints, and a record may spell a path decomposed.
 */
import type { UnseenCommits } from "./check-engine.ts";
import type { CitingFile } from "./check-history.ts";
import type { ExactChanges, ExactRename } from "./git-renames.ts";
import type { Outcome } from "./outcome.ts";

import { readCheckedFile } from "./check-engine.ts";
import { readTextsAt } from "./git-blobs.ts";
import {
  chainRenames,
  listExactChanges,
  readHeadCommit,
} from "./git-renames.ts";
import { toPathKey } from "./git.ts";
import { readSourcePaths } from "./source-rules.ts";

/** `HEAD`'s commit, and what changed from it to the working tree. */
type HeadChanges = {
  /**
   * What changed from `HEAD` to the working tree.
   *
   * @example `{ renames: [], touched: new Set(["src/a.ts"]) }`
   */
  changes: ExactChanges;

  /** `HEAD`'s commit, as a full hash. @example "9a8b7c6d…" */
  head: string;
};

/**
 * Mark the cited paths of each record in `unseen` that git renamed with no
 * change since its newest re-stamp or sign-off, as
 * `UnseenCommits.renamedPaths`.
 *
 * - Records with the same newest re-stamp share one `git diff` to `HEAD`,
 *   every record shares the one from `HEAD` to the working tree, run only
 *   when a record needs it, and every record's text at its re-stamp, with
 *   its cited files', is read in one `git cat-file --batch`.
 *
 * - A record no commit re-stamped or signed off has nothing to compare with,
 *   and one whose path has a line break can't be named to git, so neither
 *   is read.
 *
 * @returns why git couldn't say, one line a record, which then keeps its
 *   findings.
 */
export function markRenamedPaths(params: {
  /**
   * Each file read, with the paths in the repo its `sources` cite.
   *
   * @example `[{ file, paths: ["src/check.ts"] }]`
   */
  cited: readonly CitingFile[];

  /**
   * Whether the paths' history has no merge, so the newest re-stamp is the
   * only one to compare with.
   *
   * @example true
   */
  isLinear: boolean;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /**
   * Each record's unseen commits, by its path from the repo root, which
   * gets each record's renamed paths.
   *
   * @example `new Map([["kb/a.md", { lastSeen, unseen, … }]])`
   */
  unseen: Map<string, UnseenCommits>;
}): string[] {
  const { cited, isLinear, repoRoot, unseen } = params;

  if (!isLinear) {
    return [];
  }

  const records = cited.flatMap(({ file, paths }) => {
    const commits = unseen.get(file.filePath);
    const lastSeen = commits?.lastSeen;

    if (
      commits === undefined ||
      lastSeen === undefined ||
      file.filePath.includes("\n")
    ) {
      return [];
    }

    const candidates = paths.filter((filePath) =>
      isRenameCandidate({ commits, file, filePath })
    );

    return candidates.length === 0
      ? []
      : [
          {
            commits,
            file,
            isGone: candidates.some((filePath) => !file.doesExist(filePath)),
            lastSeen: lastSeen.hash,
            present: candidates.filter(
              (filePath) => file.doesExist(filePath) && !filePath.includes("\n")
            ),
          },
        ];
  });

  if (records.length === 0) {
    return [];
  }

  const texts = readTextsAt({
    names: [
      ...new Set(
        records.flatMap(({ file, lastSeen, present }) =>
          [file.filePath, ...present].map(
            (filePath) => `${lastSeen}:${filePath}`
          )
        )
      ),
    ],
    repoRoot,
  });

  if (!texts.isOk) {
    return records.map(({ file }) =>
      describeFailure({ filePath: file.filePath, reason: texts.reason })
    );
  }

  const failures: string[] = [];
  const diffs = new Map<string, Outcome<ExactRename[]>>();
  let sinceHead: Outcome<HeadChanges> | undefined;
  const readSinceHead = (): Outcome<HeadChanges> =>
    (sinceHead ??= readWorkingTree(repoRoot));

  for (const { commits, file, isGone, lastSeen, present } of records) {
    // A rename's new path had no file at the re-stamp, so a record citing
    // none such, and none that's gone, has no rename to read.
    if (
      !isGone &&
      present.every(
        (filePath) => texts.value.get(`${lastSeen}:${filePath}`) !== undefined
      )
    ) {
      continue;
    }

    const renames =
      diffs.get(lastSeen) ??
      listRenamesSince({ commit: lastSeen, readSinceHead, repoRoot });

    diffs.set(lastSeen, renames);

    if (!renames.isOk) {
      failures.push(
        describeFailure({ filePath: file.filePath, reason: renames.reason })
      );

      continue;
    }

    // The record as its newest re-stamp or sign-off held it, read as the
    // working tree's is, so a path resolves by the same rules.
    const held = readCheckedFile({
      bundleDir: file.bundleDir,
      doesExist: file.doesExist,
      filePath: file.filePath,
      text: texts.value.get(`${lastSeen}:${file.filePath}`) ?? "",
    });
    const heldKeys = new Set(readSourcePaths(held).map(toPathKey));

    unseen.set(file.filePath, {
      ...commits,
      renamedPaths: new Map(
        renames.value.flatMap(({ from, to }) =>
          heldKeys.has(toPathKey(from)) ? [[toPathKey(from), to] as const] : []
        )
      ),
    });
  }

  return failures;
}

/** Say why git couldn't tell which of a record's sources were renamed. */
function describeFailure(params: {
  /** The record's path from the repo root. @example "kb/a.md" */
  filePath: string;

  /** Why git couldn't say. @example "fatal: …" */
  reason: string;
}): string {
  const { filePath, reason } = params;

  return `Couldn't tell which sources of ${filePath} were renamed: ${reason}; T007 and T008 report them as before.`;
}

/**
 * Say whether a cited path may be part of a rename with no change: git
 * history has it, as `T008` asks, and it's gone from the working tree, or
 * one of its changes is uncommitted or in an unseen commit, as the path a rename added has, even when an older file
 * had its name before the record's newest re-stamp.
 */
function isRenameCandidate(params: {
  /** The record's unseen commits. @example `{ lastSeen, unseen, … }` */
  commits: UnseenCommits;

  /** The record, as read. @example `readCheckedFile({ … })` */
  file: CitingFile["file"];

  /** The cited path, from the repo root. @example "src/a.ts" */
  filePath: string;
}): boolean {
  const { commits, file, filePath } = params;
  const changes = file.readChanges(filePath);

  return (
    changes.length > 0 &&
    (!file.doesExist(filePath) ||
      changes.some(
        ({ commit }) => commit === undefined || commits.unseen.has(commit.hash)
      ))
  );
}

/**
 * List the files renamed with no change from a commit to the working tree,
 * chaining its diff to `HEAD` with the one from `HEAD` on, or taking that one
 * alone for `HEAD` itself.
 */
function listRenamesSince(params: {
  /** The commit to diff from, as a full hash. @example "5e6f7a8b…" */
  commit: string;

  /**
   * Read, once, `HEAD`'s commit and what changed from it to the working tree.
   *
   * @example `() => readWorkingTree(repoRoot)`
   */
  readSinceHead: () => Outcome<HeadChanges>;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): Outcome<ExactRename[]> {
  const { commit, readSinceHead, repoRoot } = params;
  const sinceHead = readSinceHead();

  if (!sinceHead.isOk) {
    return sinceHead;
  }

  const { changes, head } = sinceHead.value;

  if (commit === head) {
    return { isOk: true, value: changes.renames };
  }

  const toHead = listExactChanges({ from: commit, repoRoot, to: head });

  return toHead.isOk
    ? {
        isOk: true,
        value: chainRenames({ sinceHead: changes, toHead: toHead.value }),
      }
    : toHead;
}

/** Read `HEAD`'s commit, and what changed from it to the working tree. */
function readWorkingTree(repoRoot: string): Outcome<HeadChanges> {
  const head = readHeadCommit(repoRoot);

  if (!head.isOk) {
    return head;
  }

  const changes = listExactChanges({ from: head.value, repoRoot });

  return changes.isOk
    ? { isOk: true, value: { changes: changes.value, head: head.value } }
    : changes;
}
