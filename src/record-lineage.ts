/*
 * The commits that changed each record, followed back across the renames
 * git made with no change, for `restamp-commits.ts` and `sign-off-diff.ts`.
 *
 * - A record's history at its path is followed through each commit that
 *   renamed it there with no change, on to the path it had in that commit's
 *   parent, read from that parent on, so a later file at the old path, or
 *   an earlier one at the new path, is never mixed in.
 *
 * - A rename git's index holds, as an uncommitted `git mv` leaves it, or a
 *   `git add -N` of the new path, is followed to the path it came from in
 *   `HEAD`.
 *
 * - Only an exact rename is followed, as `git-renames.ts` pairs one for the
 *   source rules, so a rename with any change, one in a merge, or one git
 *   wasn't told of counts as before: the commit that added the record.
 */
import type { FileCommit, PathChanges } from "./git-history.ts";
import type { ExactRename, HeadChanges } from "./git-renames.ts";
import type { Outcome } from "./outcome.ts";

import { listFileCommits } from "./git-history.ts";
import { listCommitRenames } from "./git-renames.ts";

/** A commit that changed a record, with where the record was. */
export type LineageCommit = {
  /**
   * The record's path in each of the commit's parents, from the repo root:
   * where git renamed it from with no change, or else its `path`.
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
 * every rename git made of it with no change, each with its path there and
 * in its parents.
 *
 * - Each round of renames is read in one `git log --no-walk` for every
 *   record, and each rename found adds one `git log` of the path it came
 *   from.
 *
 * - The working tree is read through `readSinceHead`, and only for a record
 *   git's index added, so a record that isn't new to the index reads no
 *   more git.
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
    changes: PathChanges;

    /** Its path now, from the repo root. @example "kb/a.md" */
    filePath: string;
  }[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): {
  /**
   * Why git couldn't say, one line a record.
   *
   * @example `["Couldn't tell which commits re-stamped or signed off kb/a.md: …"]`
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
  const follow = (where: {
    /** The commit to read the path's history from. @example "HEAD" */
    from: string;
    /** Where the record's commits go. @example `[]` */
    lineage: LineageCommit[];
    /** The path it came from. @example "kb/old/a.md" */
    path: string;
    /** The record's path now. @example "kb/a.md" */
    record: string;
  }): Segment[] => {
    const { from, lineage, path, record } = where;

    if (path.includes("\n")) {
      fail(record, `git cat-file can't read its earlier path ${path}`);

      return [];
    }

    const commits = listFileCommits({ filePath: path, from, repoRoot });

    if (!commits.isOk) {
      fail(record, commits.reason);

      return [];
    }

    return [{ commits: commits.value, lineage, path, record }];
  };
  let segments: Segment[] = [];

  for (const { changes, filePath } of records) {
    const lineage: LineageCommit[] = [];
    const here = { commits: changes.commits, lineage, path: filePath };

    lineages.set(filePath, lineage);

    if (!hasHead || !changes.isAdded) {
      segments.push({ ...here, record: filePath });

      continue;
    }

    const sinceHead = readSinceHead();

    if (!sinceHead.isOk) {
      fail(filePath, sinceHead.reason);

      continue;
    }

    const { changes: working, head } = sinceHead.value;
    const rename = working.renames.find(({ to }) => to === filePath);

    segments.push(
      ...(rename === undefined
        ? [{ ...here, record: filePath }]
        : follow({ from: head, lineage, path: rename.from, record: filePath }))
    );
  }

  while (segments.length > 0) {
    const candidates = [
      ...new Set(
        segments.flatMap(({ commits }) =>
          commits
            .filter(({ parents }) => parents.length === 1)
            .map(({ hash }) => hash)
        )
      ),
    ];
    const renames =
      candidates.length === 0
        ? { isOk: true as const, value: new Map<string, ExactRename[]>() }
        : listCommitRenames({ commits: candidates, repoRoot });

    if (!renames.isOk) {
      for (const { record } of segments) {
        fail(record, renames.reason);
      }

      break;
    }

    segments = segments.flatMap(({ commits, lineage, path, record }) => {
      for (const commit of commits) {
        const origin = renames.value
          .get(commit.hash)
          ?.find(({ to }) => to === path)?.from;

        lineage.push({ ...commit, parentPath: origin ?? path, path });

        if (origin !== undefined) {
          return follow({
            from: `${commit.hash}^`,
            lineage,
            path: origin,
            record,
          });
        }
      }

      return [];
    });
  }

  return { failures, lineages };
}
