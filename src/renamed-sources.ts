/*
 * Which cited files git renamed with no change since a record's newest
 * re-stamp or sign-off, so `T008` can say where a gone source went and
 * `T007` doesn't report the path it took.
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
 *
 * - A cited module the exact diffs leave unexplained, gone or with no file
 *   at the re-stamp, may have moved with its imports changed, as
 *   `moved-sources.ts` says, which is read only for those records, once a
 *   commit lies between the re-stamp and `HEAD`.
 */

import type { CitingFile } from "./check-history.ts";
import type { Outcome } from "./outcome.ts";

import {
  readCheckedFile,
  type StampCommit,
  type UnseenCommits,
} from "./check-file.ts";
import { readTextsAt } from "./git-blobs.ts";
import {
  chainRenames,
  type ExactChanges,
  type ExactRename,
  type HeadChanges,
  listExactChanges,
} from "./git-renames.ts";
import { toPathKey } from "./git.ts";
import { isInsideFolder } from "./index-links.ts";
import { isModulePath } from "./moved-code.ts";
import { markMovedModules, type MoveCandidate } from "./moved-sources.ts";
import { readSourcePaths } from "./source-rules.ts";

/** What the exact diffs from one re-stamp say. */
type ExactDiff = {
  /** `HEAD`'s commit, as a full hash. @example "9a8b7c6d…" */
  head: string;

  /**
   * Each file renamed with no change from the re-stamp to the working tree.
   *
   * @example `[{ from: "src/a.ts", to: "src/lib/a.ts" }]`
   */
  renames: ExactRename[];

  /**
   * What changed from `HEAD` to the working tree.
   *
   * @example `{ renames: [], touched: new Set() }`
   */
  sinceHead: ExactChanges;

  /**
   * What changed from the re-stamp to `HEAD`, or `undefined` when the
   * re-stamp is `HEAD`.
   *
   * @example `{ renames: [], touched: new Set(["src/a.ts"]) }`
   */
  toHead: ExactChanges | undefined;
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
 *   and one whose path at that commit has a line break can't be named to
 *   git, so neither is read.
 *
 * - A record moved into its bundle from outside it since then isn't read
 *   either, since a path from the bundle root would resolve from another
 *   bundle's.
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

  /**
   * Read, once for the whole check, `HEAD`'s commit and what changed from it
   * to the working tree.
   *
   * @example `() => readWorkingTree(repoRoot)`
   */
  readSinceHead: () => Outcome<HeadChanges>;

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
  const { cited, isLinear, readSinceHead, repoRoot, unseen } = params;

  if (!isLinear) {
    return [];
  }

  const records = cited.flatMap(({ file, paths }) => {
    const commits = unseen.get(file.filePath);
    const lastSeen = readHeldStamp({ commits, file });

    if (commits === undefined || lastSeen === undefined) {
      return [];
    }

    const candidates = paths.filter((filePath) =>
      isRenameCandidate({ commits, file, filePath })
    );

    return candidates.length === 0
      ? []
      : [
          {
            candidates,
            commits,
            file,
            heldPath: lastSeen.path,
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
        records.flatMap(({ heldPath, lastSeen, present }) =>
          [heldPath, ...present].map((filePath) => `${lastSeen}:${filePath}`)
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
  const diffs = new Map<string, Outcome<ExactDiff>>();
  const moves: MoveCandidate[] = [];

  for (const {
    candidates,
    commits,
    file,
    heldPath,
    isGone,
    lastSeen,
    present,
  } of records) {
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

    const heldPaths = readHeldPaths({
      file,
      heldPath,
      text: texts.value.get(`${lastSeen}:${heldPath}`),
    });
    const heldKeys = new Set(heldPaths.map(toPathKey));
    const { head, renames: exact, sinceHead, toHead } = renames.value;
    const renamedPaths = new Map(
      exact.flatMap(({ from, to }) =>
        heldKeys.has(toPathKey(from)) ? [[toPathKey(from), to] as const] : []
      )
    );
    const marked = { ...commits, renamedPaths };

    unseen.set(file.filePath, marked);

    /*
     * A cited module that's gone, or that had no file at the re-stamp, with
     * no exact rename to say why, may have moved with its imports changed,
     * but only from a path the record cited then that's gone now.
     */
    const explained = new Set([
      ...renamedPaths.keys(),
      ...[...renamedPaths.values()].map(toPathKey),
    ]);
    const hasUnexplained = candidates.some(
      (filePath) =>
        isModulePath(filePath) &&
        !explained.has(toPathKey(filePath)) &&
        texts.value.get(`${lastSeen}:${filePath}`) === undefined
    );

    if (
      toHead !== undefined &&
      hasUnexplained &&
      heldPaths.some((filePath) => !file.doesExist(filePath))
    ) {
      moves.push({
        commits: marked,
        head,
        heldKeys,
        lastSeen,
        recordPath: file.filePath,
        sinceHead,
        toHead,
      });
    }
  }

  return [
    ...failures,
    ...markMovedModules({
      candidates: moves,
      readTexts: (names) => readTextsAt({ names, repoRoot }),
      repoRoot,
      unseen,
    }),
  ];
}

/**
 * Read the paths a record cited at its newest re-stamp or sign-off, from its
 * text there, read as the working tree's is, so a path resolves by the same
 * rules, from where it was written.
 */
export function readHeldPaths(params: {
  /** The record, as read now. @example `readCheckedFile({ … })` */
  file: CitingFile["file"];

  /** The path it had then, from the repo root. @example "kb/a.md" */
  heldPath: string;

  /** Its text then. @example `"---\ntype: Decision\n---\n"` */
  text: string | undefined;
}): string[] {
  const { file, heldPath, text } = params;

  return readSourcePaths(
    readCheckedFile({
      bundleDir: file.bundleDir,
      doesExist: file.doesExist,
      filePath: heldPath,
      text: text ?? "",
    })
  );
}

/**
 * Read the commit that last re-stamped or signed off a record, when the
 * record can be read there, or `undefined`.
 *
 * - One no commit re-stamped or signed off has nothing to compare with, one
 *   whose path there has a line break can't be named to git, and one moved
 *   into its bundle since would resolve a path from the bundle root from
 *   another bundle's.
 */
export function readHeldStamp(params: {
  /** The record's unseen commits. @example `{ lastSeen, unseen, … }` */
  commits: undefined | UnseenCommits;

  /** The record, as read now. @example `readCheckedFile({ … })` */
  file: CitingFile["file"];
}): StampCommit | undefined {
  const { commits, file } = params;
  const lastSeen = commits?.lastSeen;

  return lastSeen === undefined ||
    lastSeen.path.includes("\n") ||
    !isInsideFolder({ folder: file.bundleDir, linkedPath: lastSeen.path })
    ? undefined
    : lastSeen;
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
 * one of its changes is uncommitted or in an unseen commit, as the path a
 * rename added has, even when an older file had its name before the record's
 * newest re-stamp.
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
}): Outcome<ExactDiff> {
  const { commit, readSinceHead, repoRoot } = params;
  const sinceHead = readSinceHead();

  if (!sinceHead.isOk) {
    return sinceHead;
  }

  const { changes, head } = sinceHead.value;

  if (commit === head) {
    return {
      isOk: true,
      value: {
        head,
        renames: changes.renames,
        sinceHead: changes,
        toHead: undefined,
      },
    };
  }

  const toHead = listExactChanges({ from: commit, repoRoot, to: head });

  return toHead.isOk
    ? {
        isOk: true,
        value: {
          head,
          renames: chainRenames({ sinceHead: changes, toHead: toHead.value }),
          sinceHead: changes,
          toHead: toHead.value,
        },
      }
    : toHead;
}
