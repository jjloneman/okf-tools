/*
 * Which commits re-stamped or signed off each record that cites a path, for
 * the source rules, by its frontmatter at each commit and its parents.
 *
 * - A re-stamp or sign-off is a change to `generated`, or a `verified`
 *   entry gained or renewed, from what every parent held, each read by what
 *   it means, by `readStamp`; a sign-off only taken out isn't one.
 *
 * - A merge is one only when no parent held what it wrote: one that only
 *   combines its sides' stamps, such as by keeping both sign-offs, checked
 *   the record against nothing. A side that never had the record is left
 *   out.
 *
 * - Which of them `HEAD`'s stamp still rests on is said too, for
 *   `last-stamp.ts`.
 *
 * - A record's commits are followed back across its moves, as
 *   `record-lineage.ts` reads them, and a commit is read against its parents
 *   at the path the record had there, so a move is no re-stamp.
 *
 * - A stamp another side of a merge wrote at a path the record was moved from
 *   is found by `moved-stamps.ts`.
 *
 * - The frontmatter at every commit is read in one `git cat-file --batch`
 *   for every record.
 */

import type { StampCommit } from "./check-file.ts";
import type { CitingFile } from "./check-history.ts";
import type { PathChanges } from "./git-history.ts";
import type { HeadChanges } from "./git-renames.ts";
import type { Outcome } from "./outcome.ts";

import { readTextsAt } from "./git-blobs.ts";
import { addMovedStamps } from "./moved-stamps.ts";
import { type LineageCommit, readRecordLineages } from "./record-lineage.ts";
import {
  isRestamp,
  listParentPaths,
  readRestamps,
  type Restamp,
} from "./record-restamps.ts";
import { readStamp, type RecordStamp } from "./source-rules.ts";

/**
 * Which commits re-stamped or signed off each record, and which records the
 * working tree re-stamps.
 */
export type RecordStamps = {
  /**
   * The re-stamps and sign-offs in `commits` that `HEAD`'s stamp still rests
   * on, by `isCarried`, by the record's path now from the repo root.
   *
   * @example
   * ```ts
   * new Map([["kb/a.md", [{ hash: "1a2b3c4d…", path: "kb/a.md", … }]]])
   * ```
   */
  carried: ReadonlyMap<string, readonly StampCommit[]>;

  /**
   * Each record's re-stamps and sign-offs, newest first, each with the
   * record's path there, by its path now from the repo root.
   *
   * @example
   * ```ts
   * new Map([["kb/a.md", [{ hash: "1a2b3c4d…", path: "kb/a.md", … }]]])
   * ```
   */
  commits: ReadonlyMap<string, readonly StampCommit[]>;

  /**
   * The records re-stamped or signed off in the working tree, by path from
   * the repo root, as `UnseenCommits.hasUncommittedStamp` says.
   *
   * @example `new Set(["kb/a.md"])`
   */
  uncommitted: ReadonlySet<string>;
};

/**
 * List, for each record that cites a path, the commits that re-stamped or
 * signed it off: changed its `generated`, or gained or renewed a `verified`
 * entry, against what every parent held, by `isRestamp`, in one
 * `git cat-file --batch` for them all.
 *
 * - A commit that added the record counts, unless it moved it there, and one
 *   that deleted it doesn't.
 *
 * - A commit whose parent held frontmatter that can't be read doesn't count,
 *   since what changed can't be told, so repairing a broken frontmatter
 *   isn't a re-stamp.
 *
 * - A merge that took the record from one side doesn't count, since that
 *   side's own commit did, and nor does one that only combined its sides'
 *   stamps, or one a side of which lost the record, or moved it where it
 *   isn't known by, since what that side's stamp was can't be told.
 *
 * - One another side of a merge wrote at a path the record was moved from
 *   counts too, by `addMovedStamps`, while `HEAD` holds what it wrote.
 *
 * - A record whose own history couldn't be read gets nothing, and so does
 *   one whose path has a line break, which `git cat-file --batch` can't
 *   name, and every record when git can't read the files, so the source
 *   rules skip them.
 *
 * - A record with uncommitted changes counts as re-stamped in the working
 *   tree by the same test, against the newest commit that changed it, which
 *   holds it as `HEAD` does, at the path an uncommitted move brought it from
 *   when one did: its stamp there can be read and re-stamps or signs off that
 *   commit's, or no commit has changed it yet; a clean one never does, and
 *   nor does one whose newest commit has no blob for it, or one that only
 *   takes a sign-off out.
 *
 * @returns each record's re-stamps and sign-offs, and why git couldn't say,
 *   for each record.
 */
export function listRestampCommits(params: {
  /**
   * Each file read, with the paths in the repo its `sources` cite.
   *
   * @example `[{ file, paths: ["src/check.ts"] }]`
   */
  cited: readonly CitingFile[];

  /** Whether the branch has a commit for `git log` to read. @example true */
  hasHead: boolean;

  /**
   * What git read of each path: its commits, newest first, and whether it
   * has uncommitted changes, by path from the repo root.
   *
   * @example
   * ```ts
   * new Map([["kb/a.md", { commits: [], isAdded: false, isDirty: true }]])
   * ```
   */
  pathChanges: ReadonlyMap<string, PathChanges>;

  /**
   * Read, once for the whole check, `HEAD`'s commit and what changed from it
   * to the working tree.
   *
   * @example `() => readWorkingTree(repoRoot)`
   */
  readSinceHead: () => Outcome<HeadChanges>;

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

  /** Each record's re-stamps and sign-offs. @example `{ commits, … }` */
  stamps: RecordStamps;
} {
  const { cited, hasHead, pathChanges, readSinceHead, repoRoot } = params;
  const failures: string[] = [];
  const candidates = cited.flatMap(({ file, paths }) => {
    const changes = pathChanges.get(file.filePath);

    if (paths.length === 0 || changes === undefined) {
      return [];
    }

    if (file.filePath.includes("\n")) {
      failures.push(
        `Couldn't tell which commits re-stamped or signed off ${file.filePath}: git cat-file can't read a path with a line break`
      );

      return [];
    }

    return [{ changes, file }];
  });
  const lineage = readRecordLineages({
    hasHead,
    readSinceHead,
    records: candidates.map(({ changes, file }) => ({
      changes,
      filePath: file.filePath,
    })),
    repoRoot,
  });

  failures.push(...lineage.failures);

  const records = candidates.flatMap(({ changes, file }) => {
    const own = lineage.lineages.get(file.filePath);

    return own === undefined
      ? []
      : [
          {
            filePath: file.filePath,
            isDirty: changes.isDirty,
            own,
            text: file.text,
          },
        ];
  });
  const names = records.flatMap(({ own }) =>
    own.flatMap((commit) => [
      `${commit.hash}:${commit.path}`,
      ...commit.parents.flatMap((parent) =>
        listParentPaths({ commit, paths: own.map(({ path }) => path) }).map(
          (parentPath) => `${parent}:${parentPath}`
        )
      ),
    ])
  );
  const read =
    names.length === 0
      ? { isOk: true as const, value: new Map<string, string | undefined>() }
      : readTextsAt({ names: [...new Set(names)], repoRoot });
  const carried = new Map<string, readonly StampCommit[]>();
  const uncommittedStamps = new Set<string>();
  const stamps = new Map<string, readonly StampCommit[]>();

  if (!read.isOk) {
    return {
      failures: [
        ...failures,
        ...records.map(
          ({ filePath }) =>
            `Couldn't tell which commits re-stamped or signed off ${filePath}: ${read.reason}`
        ),
      ],
      stamps: { carried, commits: stamps, uncommitted: uncommittedStamps },
    };
  }

  const texts = read.value;

  for (const { filePath, isDirty, own, text } of records) {
    const [newest] = own;
    const held =
      newest === undefined
        ? undefined
        : texts.get(`${newest.hash}:${newest.path}`);

    /*
     * The newest commit to change the record holds it as `HEAD` does; one
     * with no blob for it, as when it deleted the record, or git names the
     * path another way, isn't a version to judge against, so the record
     * keeps its warnings.
     */
    if (
      isDirty &&
      (newest === undefined || held !== undefined) &&
      isRestamp({ parentTexts: [held], stamp: readStamp(text) })
    ) {
      uncommittedStamps.add(filePath);
    }

    const atHead = readStamp(held);
    const restamps = readAllRestamps({ atHead, own, repoRoot, texts });

    if (!restamps.isOk) {
      failures.push(
        `Couldn't tell which commits re-stamped or signed off ${filePath}: ${restamps.reason}`
      );

      continue;
    }

    carried.set(
      filePath,
      restamps.value
        .filter((restamp) => isCarried({ ...restamp, atHead }))
        .map(({ commit }) => commit)
    );

    stamps.set(
      filePath,
      restamps.value.map(({ commit }) => commit)
    );
  }

  return {
    failures,
    stamps: { carried, commits: stamps, uncommitted: uncommittedStamps },
  };
}

/**
 * Say whether `HEAD`'s stamp still rests on a re-stamp or sign-off, so the
 * record can be compared with what its sources held there.
 *
 * - The commit holds `HEAD`'s `generated` and every sign-off `HEAD` does,
 *   and wrote one of them, so a merge resolved by hand that put an older
 *   stamp back, or dropped the sign-off the commit added, doesn't rest on
 *   it.
 */
function isCarried(params: {
  /** `HEAD`'s stamp. @example `{ generated: "…", signOffs }` */
  atHead: RecordStamp | undefined;

  /**
   * The record's text in each of the commit's parents.
   *
   * @example `["---\ngenerated: …\n---\n"]`
   */
  parentTexts: readonly (string | undefined)[];

  /** The commit's stamp. @example `{ generated: "…", signOffs }` */
  stamp: RecordStamp;
}): boolean {
  const { atHead, parentTexts, stamp } = params;

  return (
    atHead?.generated === stamp.generated &&
    [...atHead.signOffs].every((signOff) => stamp.signOffs.has(signOff)) &&
    isRestamp({ parentTexts, stamp: atHead })
  );
}

/**
 * Read a record's re-stamps and sign-offs, newest first: those in its own
 * history, and those another side of a merge wrote at a path it was moved
 * from.
 */
function readAllRestamps(params: {
  /** `HEAD`'s stamp. @example `{ generated: "…", signOffs }` */
  atHead: RecordStamp | undefined;

  /** Every commit in the record's own history. @example `[commit]` */
  own: readonly LineageCommit[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /**
   * The text of each file read, by `<commit>:<path>`.
   *
   * @example `new Map([["1a2b…:kb/a.md", "---\n…"]])`
   */
  texts: ReadonlyMap<string, string | undefined>;
}): Outcome<readonly Restamp[]> {
  const { atHead, own, repoRoot, texts } = params;
  const restamps = readRestamps({
    commits: own,
    paths: own.map(({ path }) => path),
    repoRoot,
    texts,
  });

  return restamps.isOk
    ? addMovedStamps({ atHead, own, repoRoot, restamps: restamps.value })
    : restamps;
}
