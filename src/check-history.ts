/*
 * The history `okf check` reads for the source rules: each cited path's
 * changes, the commits that re-stamped or signed off each record, and which
 * commits to its sources aren't in the history of those.
 *
 * - Each path a record's `sources` cite in the repo has its history read
 *   once, with the record's own.
 *
 * - Which of a record's commits re-stamped or signed it off is read by
 *   `restamp-commits.ts`, across its moves, which `record-lineage.ts`
 *   follows.
 *
 * - Which cited paths the record's unseen commits changed only in their
 *   layout and where their named imports come from, or only in their action
 *   pins, is read by `import-only.ts`.
 *
 * - Which re-stamp or sign-off the cited files are compared with, in a
 *   history with a merge, is read by `last-stamp.ts`.
 *
 * - Which cited paths git renamed with no change, or a module with none but
 *   where its imports come from, since that one is read by
 *   `renamed-sources.ts`.
 *
 * - Which cited modules a split moved code into or out of since then,
 *   leaving the record citing only code it cited then, is read by
 *   `split-sources.ts`.
 *
 * - The working tree is diffed against `HEAD` at most once, for all of them,
 *   and only when one needs it.
 *
 * - For `okf verify` and `okf status`, the cited paths are judged as `HEAD`
 *   holds them: an uncommitted change would otherwise hide a commit under
 *   it, or keep a reformat, a rename or a split from being recognized.
 */

import { DateTime } from "luxon";

import type {
  CheckedFile,
  FileChange,
  StampCommit,
  UnseenCommits,
} from "./check-file.ts";
import type { Outcome } from "./outcome.ts";

import { toSeconds } from "./frontmatter/shared.ts";
import {
  listPathChanges,
  listPathChangesTogether,
  listUnreachedCommits,
  type PathChanges,
} from "./git-history.ts";
import {
  type HeadChanges,
  readHeadAlone,
  readWorkingTree,
} from "./git-renames.ts";
import { markImportOnlyPaths } from "./import-only.ts";
import { markComparedStamps } from "./last-stamp.ts";
import { markRenamedPaths } from "./renamed-sources.ts";
import { listRestampCommits, type RecordStamps } from "./restamp-commits.ts";
import { markSplitSources } from "./split-sources.ts";

/** A file `okf check` read, with the paths in the repo its `sources` cite. */
export type CitingFile = {
  /** The file, as read. @example `readCheckedFile({ … })` */
  file: CheckedFile;

  /** The paths it cites, from the repo root. @example `["src/a.ts"]` */
  paths: readonly string[];
};

/**
 * Every commit read, newest first, when every path was read at once from a
 * history with no merge; else `undefined`, and git places each commit.
 */
type CommitOrder = readonly string[] | undefined;

/**
 * Read the history the source rules judge each file that cites a path by: each
 * path's changes into `history`, and each record's unseen commits into
 * `unseen`, with the cited paths that changed only in their layout and where
 * their named imports come from, or only in their action pins, in its unseen
 * commits, those renamed with no change, and those a split changed.
 *
 * @returns why git couldn't read a path's history, or say which commits
 *   re-stamped or signed off a record, or which are in its history, or read
 *   its cited modules, one line each, ending with what the source rules do
 *   without it.
 */
export function readSourceHistory(params: {
  /**
   * Each file read, with the paths in the repo its `sources` cite.
   *
   * @example `[{ file, paths: ["src/check.ts"] }]`
   */
  cited: readonly CitingFile[];

  /** Whether the branch has a commit for `git log` to read. @example true */
  hasHead: boolean;

  /**
   * Where each path's changes go, by path from the repo root.
   *
   * @example `new Map()`
   */
  history: Map<string, readonly FileChange[]>;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /**
   * Whether the cited paths' uncommitted changes count when judging what
   * changed; without them, each is judged as `HEAD` holds it. A record's own
   * always count, since they may re-stamp it.
   *
   * @example true
   */
  shouldCountUncommitted: boolean;

  /**
   * Where each record's unseen commits go, by its path from the repo root.
   *
   * @example `new Map()`
   */
  unseen: Map<string, UnseenCommits>;
}): string[] {
  const { cited, hasHead, history, repoRoot, shouldCountUncommitted, unseen } =
    params;
  const pathChanges = new Map<string, PathChanges>();
  const { failures, order } = readHistory({
    filePaths: cited.flatMap(({ file, paths }) =>
      paths.length === 0 ? [] : [file.filePath, ...paths]
    ),
    hasHead,
    history,
    pathChanges,
    repoRoot,
  });
  let sinceHead: Outcome<HeadChanges> | undefined;
  const readSinceHead = (): Outcome<HeadChanges> =>
    (sinceHead ??= readWorkingTree(repoRoot));
  let sourcesSinceHead: Outcome<HeadChanges> | undefined;
  const readSourcesSinceHead = (): Outcome<HeadChanges> =>
    (sourcesSinceHead ??= shouldCountUncommitted
      ? readSinceHead()
      : readHeadAlone(repoRoot));
  const stamped = listRestampCommits({
    cited,
    hasHead,
    pathChanges,
    readSinceHead,
    repoRoot,
  });
  const unseenFailures = listUnseenCommits({
    cited,
    order,
    repoRoot,
    stamps: stamped.stamps,
    unseen,
  });

  const importFailures = markImportOnlyPaths({
    cited,
    isLinear: order !== undefined,
    pathChanges: shouldCountUncommitted
      ? pathChanges
      : new Map(
          [...pathChanges].map(([filePath, changes]) => [
            filePath,
            { ...changes, isDirty: false },
          ])
        ),
    repoRoot,
    unseen,
  });

  // With no merge, the newest re-stamp saw every other, and it's set above.
  const stampFailures =
    order === undefined
      ? markComparedStamps({
          carried: stamped.stamps.carried,
          cited,
          repoRoot,
          unseen,
        })
      : [];

  const renameFailures = markRenamedPaths({
    cited,
    readSinceHead: readSourcesSinceHead,
    repoRoot,
    unseen,
  });

  // After the two above, so it reads only the modules they leave.
  const splitFailures = markSplitSources({
    cited,
    readSinceHead: readSourcesSinceHead,
    repoRoot,
    unseen,
  });

  return [
    ...[...failures.values(), ...stamped.failures, ...unseenFailures].map(
      (reason) => `${reason}; the source rules skip it.`
    ),
    ...importFailures,
    ...stampFailures,
    ...renameFailures,
    ...splitFailures,
  ];
}

/**
 * Read into `unseen`, for each record that cites a path, which commits to the
 * paths it cites aren't in the history of any commit that re-stamped or
 * signed it off, and the newest such commit.
 *
 * - With the commits' `order` from a history with no merge, a commit is in
 *   a record's history when it comes no earlier than the record's newest
 *   re-stamp or sign-off, so no more git is run.
 *
 * - Otherwise records with the same re-stamps and sign-offs share one
 *   `git rev-list`.
 *
 * - A record no commit re-stamped or signed off has seen none of them.
 *
 * - A record with no entry in `stamps.commits` gets nothing, and so does
 *   one whose commits git couldn't place, so the source rules skip it.
 *
 * @returns why git couldn't say, for each record.
 */
function listUnseenCommits(params: {
  /**
   * Each file read, with the paths in the repo its `sources` cite.
   *
   * @example `[{ file, paths: ["src/check.ts"] }]`
   */
  cited: readonly CitingFile[];

  /** The commits' order. @example `["1a2b3c4d…", "5e6f7a8b…"]` */
  order: CommitOrder;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /** Each record's re-stamps and sign-offs. @example `{ commits, … }` */
  stamps: RecordStamps;

  /**
   * Where each record's unseen commits go, by its path from the repo root.
   *
   * @example `new Map()`
   */
  unseen: Map<string, UnseenCommits>;
}): string[] {
  const { cited, order, repoRoot, stamps, unseen } = params;
  const failures: string[] = [];
  const groups = new Map<
    string,
    {
      /**
       * The full hashes of the commits that may be unseen, for the records in
       * this group.
       *
       * @example `new Set(["1a2b3c4d…"])`
       */
      candidates: Set<string>;

      /**
       * The full hashes of the commits that re-stamped or signed off these
       * records, newest first.
       *
       * @example `["1a2b3c4d…"]`
       */
      from: string[];

      /**
       * The records in the group, each with the last commit of its history
       * that re-stamped or signed it off.
       *
       * @example `[{ filePath: "docs/a.md", lastSeen: undefined }]`
       */
      records: {
        /** The record's path from the repo root. @example "docs/a.md" */
        filePath: string;

        /** That commit, when there is one. @example undefined */
        lastSeen: StampCommit | undefined;
      }[];
    }
  >();

  for (const { file, paths } of cited) {
    const stamped = stamps.commits.get(file.filePath);

    if (paths.length === 0 || stamped === undefined) {
      continue;
    }

    const from = stamped.map(({ hash }) => hash);
    const key = from.join(" ");
    const group = groups.get(key) ?? {
      candidates: new Set<string>(),
      from,
      records: [],
    };

    for (const { commit } of paths.flatMap((filePath) =>
      file.readChanges(filePath)
    )) {
      if (commit !== undefined) {
        group.candidates.add(commit.hash);
      }
    }

    group.records.push({ filePath: file.filePath, lastSeen: stamped[0] });
    groups.set(key, group);
  }

  for (const { candidates, from, records } of groups.values()) {
    const listed = placeCommits({ candidates, from, order, repoRoot });

    if (!listed.isOk) {
      failures.push(
        ...records.map(
          ({ filePath }) =>
            `Couldn't tell which commits are in the history of ${filePath}: ${listed.reason}`
        )
      );

      continue;
    }

    for (const { filePath, lastSeen } of records) {
      unseen.set(filePath, {
        comparedStamp: order === undefined ? undefined : lastSeen,
        hasUncommittedStamp: stamps.uncommitted.has(filePath),
        importOnlyPaths: new Set(),
        importOnlyRenames: new Set(),
        lastSeen,
        renamedPaths: new Map(),
        restamps: from,
        splitOrigins: new Map(),
        splitPaths: new Set(),
        splitTargets: new Map(),
        unseen: listed.value,
      });
    }
  }

  return failures;
}

/**
 * Say which of some commits aren't in the history of any of a record's
 * re-stamps and sign-offs.
 *
 * - All of them, when it has none.
 *
 * - By their place in `order`, when the history has no merge and the
 *   newest re-stamp or sign-off is in it.
 *
 * - Else by asking git, as for a record whose newest re-stamp or sign-off
 *   was at a path it was renamed from, which `order` doesn't list.
 */
function placeCommits(params: {
  /**
   * The full hashes of the commits to place.
   *
   * @example `new Set(["1a2b3c4d…"])`
   */
  candidates: ReadonlySet<string>;

  /**
   * The full hashes of the record's re-stamps and sign-offs, newest first.
   *
   * @example `["5e6f7a8b…"]`
   */
  from: readonly string[];

  /** The commits' order. @example `["1a2b3c4d…", "5e6f7a8b…"]` */
  order: CommitOrder;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): Outcome<ReadonlySet<string>> {
  const { candidates, from, order, repoRoot } = params;
  const [newest] = from;

  if (newest === undefined || candidates.size === 0) {
    return { isOk: true, value: candidates };
  }

  const place = order?.indexOf(newest) ?? -1;

  if (order === undefined || place === -1) {
    return listUnreachedCommits({ commits: [...candidates], from, repoRoot });
  }

  return {
    isOk: true,
    value: new Set(
      order.slice(0, place).filter((hash) => candidates.has(hash))
    ),
  };
}

/**
 * Read the history of each path into `history`: its uncommitted changes as
 * one change at the current time, then its commits, newest first, and what
 * git read of it, its commits with their parents, into `pathChanges`.
 *
 * - Every path's history is read at once, and one path at a time only when
 *   that fails, as in a history with a merge, so a failure names its path.
 *
 * - A repo with no commits yet has no history to read.
 *
 * - A path git can't read has no history, so the source rules skip it.
 *
 * @returns why git couldn't read a path's history, and the commits' order.
 */
function readHistory(params: {
  /** The paths to read, from the repo root. @example `["src/a.ts"]` */
  filePaths: readonly string[];

  /** Whether the branch has a commit for `git log` to read. @example true */
  hasHead: boolean;

  /**
   * Where each path's changes go, by path from the repo root.
   *
   * @example `new Map()`
   */
  history: Map<string, readonly FileChange[]>;

  /**
   * Where what git read of each path goes, by path from the repo root.
   *
   * @example `new Map()`
   */
  pathChanges: Map<string, PathChanges>;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): {
  /**
   * Why git couldn't read a path's history, by path from the repo root.
   *
   * @example `new Map([["sub/a.ts", "fatal: …"]])`
   */
  failures: Map<string, string>;

  /** The commits' order. @example `["1a2b3c4d…", "5e6f7a8b…"]` */
  order: CommitOrder;
} {
  const { filePaths, hasHead, history, pathChanges, repoRoot } = params;
  const failures = new Map<string, string>();
  const now = toSeconds(DateTime.utc());
  const uniquePaths = [...new Set(filePaths)];

  if (uniquePaths.length === 0) {
    return { failures, order: undefined };
  }

  const together = listPathChangesTogether({
    filePaths: uniquePaths,
    hasHead,
    repoRoot,
  });
  const read: {
    /** What reading the path's history gave. @example `{ isOk: true, … }` */
    changes: Outcome<PathChanges>;

    /** The path from the repo root. @example "docs/a.md" */
    filePath: string;
  }[] = together.isOk
    ? together.value.paths.map(({ changes, filePath }) => ({
        changes: { isOk: true, value: changes },
        filePath,
      }))
    : uniquePaths.map((filePath) => ({
        changes: listPathChanges({ filePath, hasHead, repoRoot }),
        filePath,
      }));

  for (const { changes, filePath } of read) {
    if (!changes.isOk) {
      failures.set(filePath, changes.reason);

      continue;
    }

    const { commits, isDirty } = changes.value;

    pathChanges.set(filePath, changes.value);

    history.set(filePath, [
      ...(isDirty ? [{ at: now, commit: undefined }] : []),
      ...commits.map(({ committedAt, hash, shortHash }) => ({
        at: committedAt,
        commit: { hash, shortHash },
      })),
    ]);
  }

  return { failures, order: together.isOk ? together.value.order : undefined };
}
