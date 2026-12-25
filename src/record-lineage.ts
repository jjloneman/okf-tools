/*
 * The commits that changed each record, followed back across its moves, for
 * `restamp-commits.ts`, `sign-off-diff.ts` and `sign-off-diffs.ts`.
 *
 * - A record's history at its path is followed through each commit that
 *   moved it there, on to the path it had in that commit's parent, read from
 *   that parent on, so a later file at the old path, or an earlier one at
 *   the new path, is never mixed in.
 *
 * - A move is a rename with no change, as `git-renames.ts` pairs one for the
 *   source rules, or else one `record-arrivals.ts` finds by the record's
 *   sign-off or the stub at its old path, so an edit in the same commit, or
 *   a stub, doesn't hide it.
 *
 * - A move git's index holds, as an uncommitted `git mv` leaves it, or a
 *   `git add -N` of the new path, is followed to the path it came from in
 *   `HEAD`.
 *
 * - A move in a merge, or one git wasn't told of, isn't followed, so the
 *   commit that added the record counts.
 */

import type { FileCommit, PathChanges } from "./git-history.ts";
import type { Outcome } from "./outcome.ts";
import type { RecordOrigin } from "./record-origin.ts";

import { type FileHistory, listFileCommitsTogether } from "./file-commits.ts";
import { type HeadChanges, listCommitChanges } from "./git-renames.ts";
import { type Arrival, readRecordOrigins } from "./record-arrivals.ts";

/** A commit that changed a record, with where the record was. */
export type LineageCommit = {
  /**
   * Whether the commit brought the record to its path with a sign-off held
   * before it, by a record that can't be told, so it isn't where the record
   * was signed off.
   *
   * @example false
   */
  isOriginUnclear: boolean;

  /**
   * The record's path in each of the commit's parents, from the repo root:
   * where the commit moved it from, or else its `path`.
   *
   * @example "kb/old/a.md"
   */
  parentPath: string;

  /**
   * The record's path at the commit, from the repo root.
   *
   * @example "kb/a.md"
   */
  path: string;
} & FileCommit;

/** A move of a record, whose history to follow on at the path it came from. */
type Move = {
  /** Where the record's commits go. @example `[]` */
  lineage: LineageCommit[];

  /** The record's path now, from the repo root. @example "kb/a.md" */
  record: string;
} & FileHistory;

/** A stretch of a record's history at one path, still to follow back. */
type Segment = {
  /**
   * The commits at the path, newest first.
   *
   * @example `[{ hash: "1a2b…", … }]`
   */
  commits: readonly FileCommit[];

  /** Where the record's commits go. @example `[]` */
  lineage: LineageCommit[];

  /** The path, from the repo root. @example "kb/a.md" */
  path: string;

  /** The record's path now, from the repo root. @example "kb/a.md" */
  record: string;
};

/**
 * List, for each record, the commits that changed it, newest first, across
 * every move it made, each with its path there and in its parents.
 *
 * - Each round of moves is read in one `git log --no-walk` for every
 *   record, with what `readRecordOrigins` reads, and the paths the moves
 *   found came from in one more `git log`, or one each in a history with a
 *   merge, as `file-commits.ts` says.
 *
 * - The working tree is read through `readSinceHead`, and only for a record
 *   with uncommitted changes, which may replace a stub or another record at
 *   its path, so a clean one reads no more git, and one git doesn't track
 *   isn't judged.
 *
 * - A record whose lineage git couldn't read, or whose earlier path has a
 *   line break, which `git cat-file --batch` can't name, gets none, so the
 *   source rules skip it.
 *
 * @returns each record's lineage, by its path now, and why git couldn't
 *   say, one line a record.
 */
export function readRecordLineages(params: {
  /** Whether the branch has a commit for `git log` to read. @example true */
  hasHead: boolean;

  /**
   * Read, once for the whole check, `HEAD`'s commit and what changed from it
   * to the working tree.
   *
   * @example `() => readWorkingTree(repoRoot)`
   */
  readSinceHead: () => Outcome<HeadChanges>;

  /**
   * Each record, with what git read of its path now.
   *
   * @example `[{ changes: { commits: [], isAdded: false, isDirty: false }, filePath: "kb/a.md" }]`
   */
  records: readonly {
    /** What git read of its path. @example `{ commits: [], … }` */
    changes: {
      /** The commits that changed it, newest first. @example `[]` */
      commits: readonly FileCommit[];
    } & Pick<PathChanges, "isAdded" | "isDirty">;

    /** Its path now, from the repo root. @example "kb/a.md" */
    filePath: string;
  }[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): {
  /**
   * Why git couldn't say, one line a record.
   *
   * @example
   * ```ts
   * ["Couldn't tell which commits re-stamped or signed off kb/a.md: …"]
   * ```
   */
  failures: string[];

  /**
   * Each record's commits, newest first, by its path now.
   *
   * @example `new Map([["kb/a.md", [{ hash: "1a2b…", path: "kb/a.md", … }]]])`
   */
  lineages: Map<string, LineageCommit[]>;
} {
  const { hasHead, readSinceHead, records, repoRoot } = params;
  const failures: string[] = [];
  const lineages = new Map<string, LineageCommit[]>();
  const fail = (record: string, reason: string): void => {
    failures.push(
      `Couldn't tell which commits re-stamped or signed off ${record}: ${reason}`
    );

    lineages.delete(record);
  };
  let head = "HEAD";
  const follow = (moves: readonly Move[]): Segment[] => {
    const named = moves.filter(({ filePath, record }) => {
      const canBeNamed = !filePath.includes("\n");

      if (!canBeNamed) {
        fail(record, `git cat-file can't read its earlier path ${filePath}`);
      }

      return canBeNamed;
    });
    const histories = listFileCommitsTogether({ files: named, head, repoRoot });

    return histories.flatMap(({ commits, file }) => {
      const { filePath, lineage, record } = file;

      if (!commits.isOk) {
        fail(record, commits.reason);

        return [];
      }

      return [{ commits: commits.value, lineage, path: filePath, record }];
    });
  };
  const uncommitted: Arrival[] = [];
  let segments: Segment[] = [];

  for (const { changes, filePath } of records) {
    const lineage: LineageCommit[] = [];

    lineages.set(filePath, lineage);

    if (hasHead && (changes.isAdded || changes.isDirty)) {
      const sinceHead = readSinceHead();

      if (!sinceHead.isOk) {
        fail(filePath, sinceHead.reason);

        continue;
      }

      head = sinceHead.value.head;

      if (sinceHead.value.changes.touched.has(filePath)) {
        uncommitted.push({
          after: undefined,
          before: sinceHead.value.head,
          changes: sinceHead.value.changes,
          filePath,
        });
      }
    }

    segments.push({
      commits: changes.commits,
      lineage,
      path: filePath,
      record: filePath,
    });
  }

  const staged = findMoves({ arrivals: uncommitted, repoRoot });
  const stagedMoves: Move[] = [];

  segments = segments.flatMap((segment) => {
    const { lineage, record } = segment;
    const arrival = uncommitted.find(({ filePath }) => filePath === record);

    if (arrival === undefined) {
      return [segment];
    }

    if (!staged.isOk) {
      fail(record, staged.reason);

      return [];
    }

    const origin = staged.value.get(toMoveKey(arrival));

    if (origin?.kind !== "found") {
      return [segment];
    }

    stagedMoves.push({
      after: undefined,
      filePath: origin.path,
      lineage,
      record,
    });

    return [];
  });

  segments.push(...follow(stagedMoves));

  while (segments.length > 0) {
    const moves = findCommitMoves({ repoRoot, segments });

    if (!moves.isOk) {
      for (const { record } of segments) {
        fail(record, moves.reason);
      }

      break;
    }

    const found: Move[] = [];

    for (const { commits, lineage, path, record } of segments) {
      for (const commit of commits) {
        const origin = moves.value.get(
          toMoveKey({ after: commit.hash, filePath: path })
        );
        const from = origin?.kind === "found" ? origin.path : undefined;

        lineage.push({
          ...commit,
          isOriginUnclear: origin?.kind === "unclear",
          parentPath: from ?? path,
          path,
        });

        if (from !== undefined) {
          found.push({ after: commit.hash, filePath: from, lineage, record });

          break;
        }
      }
    }

    segments = follow(found);
  }

  return { failures, lineages };
}

/**
 * Find where each commit at some records' paths moved its record from, in
 * one `git log --no-walk` and what `readRecordOrigins` reads.
 *
 * - A merge, which shows no changes of its own, moved nothing.
 *
 * @returns each commit's origin of its record, by `toMoveKey`, or why git
 *   couldn't say.
 */
function findCommitMoves(params: {
  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /** The stretches of history to judge. @example `[{ commits: [], … }]` */
  segments: readonly Segment[];
}): Outcome<Map<string, RecordOrigin>> {
  const { repoRoot, segments } = params;
  const steps = segments.flatMap(({ commits, path }) =>
    commits.flatMap(({ hash, parents }) => {
      const [before] = parents;

      return before === undefined || parents.length > 1
        ? []
        : [{ after: hash, before, filePath: path }];
    })
  );

  if (steps.length === 0) {
    return { isOk: true, value: new Map() };
  }

  const listed = listCommitChanges({
    commits: [...new Set(steps.map(({ after }) => after))],
    repoRoot,
  });

  if (!listed.isOk) {
    return listed;
  }

  const stepsByKey = new Map(steps.map((step) => [toMoveKey(step), step]));

  return findMoves({
    arrivals: [...listed.value].flatMap(([after, changes]) =>
      [...changes.touched].flatMap((filePath) => {
        const step = stepsByKey.get(toMoveKey({ after, filePath }));

        return step === undefined ? [] : [{ ...step, changes }];
      })
    ),
    repoRoot,
  });
}

/**
 * Find where each change moved the record at a path from: where git paired
 * it whole, or else where `readRecordOrigins` finds it.
 *
 * @returns each origin, by `toMoveKey`, or why git couldn't say.
 */
function findMoves(params: {
  /** The changes to judge. @example `[{ after: "1a2b…", … }]` */
  arrivals: readonly Arrival[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): Outcome<Map<string, RecordOrigin>> {
  const { arrivals, repoRoot } = params;
  const moves = new Map<string, RecordOrigin>();
  const unpaired: Arrival[] = [];

  for (const arrival of arrivals) {
    const { changes, filePath } = arrival;
    const rename = changes.renames.find(({ to }) => to === filePath);

    if (rename === undefined) {
      unpaired.push(arrival);
    } else {
      moves.set(toMoveKey(arrival), { kind: "found", path: rename.from });
    }
  }

  const origins = readRecordOrigins({ arrivals: unpaired, repoRoot });

  if (!origins.isOk) {
    return origins;
  }

  for (const { arrival, origin } of origins.value) {
    moves.set(toMoveKey(arrival), origin);
  }

  return { isOk: true, value: moves };
}

/** The key one change's origin of the record at one path is kept by. */
function toMoveKey(move: Pick<Arrival, "after" | "filePath">): string {
  const { after, filePath } = move;

  return `${after ?? ""}:${filePath}`;
}
