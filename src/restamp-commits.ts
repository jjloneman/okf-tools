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
 * - The frontmatter at every commit is read in one `git cat-file --batch`
 *   for every record.
 */

import type { StampCommit } from "./check-file.ts";
import type { CitingFile } from "./check-history.ts";
import type { PathChanges } from "./git-history.ts";
import type { HeadChanges } from "./git-renames.ts";
import type { Outcome } from "./outcome.ts";

import { readTextsAt } from "./git-blobs.ts";
import { describeGitFailure, runGit } from "./git.ts";
import { type LineageCommit, readRecordLineages } from "./record-lineage.ts";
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

/** A commit that re-stamped or signed off a record, with what it followed. */
type Restamp = {
  /** The commit. @example `{ hash: "1a2b3c4d…", path: "kb/a.md", … }` */
  commit: StampCommit;

  /**
   * The record's text in each parent, by `readParentTexts`.
   *
   * @example `["---\ngenerated: …\n---\n"]`
   */
  parentTexts: readonly (string | undefined)[];

  /** The commit's stamp. @example `{ generated: "…", signOffs }` */
  stamp: RecordStamp | undefined;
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
        listParentPaths({ commit, own }).map(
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

    const restamps = readRestamps({ own, repoRoot, texts });

    if (!restamps.isOk) {
      failures.push(
        `Couldn't tell which commits re-stamped or signed off ${filePath}: ${restamps.reason}`
      );

      continue;
    }

    const atHead = readStamp(held);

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
 * Say whether a commit's history ever changed one of some paths, in one
 * `git rev-list` that stops at the first it finds.
 *
 * - The whole history is read, since git would otherwise leave out a side
 *   that added a file and deleted it again.
 */
function didEverHold(params: {
  /** The commit, as a full hash. @example "1a2b3c4d…" */
  parent: string;

  /** The paths, from the repo root. @example `["kb/a.md"]` */
  paths: readonly string[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): boolean {
  const { parent, paths, repoRoot } = params;
  const output = runGit({
    args: [
      "rev-list",
      "--full-history",
      "--max-count=1",
      parent,
      "--",
      ...paths,
    ],
    repoRoot,
  });

  return output !== "";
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
  stamp: RecordStamp | undefined;
}): boolean {
  const { atHead, parentTexts, stamp } = params;

  return (
    atHead !== undefined &&
    atHead.generated === stamp?.generated &&
    [...atHead.signOffs].every((signOff) => stamp.signOffs.has(signOff)) &&
    isRestamp({ parentTexts, stamp: atHead })
  );
}

/**
 * Say whether a version of a record re-stamped or signed it off: its
 * `generated` and `verified` can be read, and it holds a `generated`, or a
 * sign-off, that no version it follows held, each of which can be read too.
 *
 * - A sign-off is a `by` and `at` pair, so a renewed one counts, and one
 *   only taken out, as `okf verify --revoke` does, doesn't, since no one
 *   read the record against its sources to take it out.
 *
 * - One that only some of the versions it follows held can't be told, since
 *   another may have held it at a path that isn't known; `readParentTexts`
 *   leaves out a side that never had it.
 */
function isRestamp(params: {
  /**
   * The text of each version it follows, a commit's parents or the working
   * tree's `HEAD`, or `undefined` for one that didn't hold the record.
   *
   * @example `["---\ngenerated: …\n---\n"]`
   */
  parentTexts: readonly (string | undefined)[];

  /** Its stamp, by `readStamp`. @example `{ generated: "…", signOffs }` */
  stamp: RecordStamp | undefined;
}): boolean {
  const { parentTexts, stamp } = params;
  const held = parentTexts.filter((text) => text !== undefined);
  const before = held.map(readStamp).filter((each) => each !== undefined);

  return (
    stamp !== undefined &&
    before.length === held.length &&
    (held.length === 0 || held.length === parentTexts.length) &&
    (before.every(({ generated }) => generated !== stamp.generated) ||
      [...stamp.signOffs].some((signOff) =>
        before.every(({ signOffs }) => !signOffs.has(signOff))
      ))
  );
}

/**
 * List the paths to look for a record at in a commit's parents: where the
 * commit moved it from, or its own path, and, for a merge, every other path
 * the record had, since a side may have moved it.
 */
function listParentPaths(params: {
  /** The commit. @example `{ hash: "1a2b…", parentPath: "kb/a.md", … }` */
  commit: LineageCommit;

  /** Every commit that changed the record. @example `[commit]` */
  own: readonly LineageCommit[];
}): string[] {
  const { commit, own } = params;

  return commit.parents.length < 2
    ? [commit.parentPath]
    : [...new Set([commit.parentPath, ...own.map(({ path }) => path)])];
}

/**
 * Read a record's text in each parent of a commit, or `undefined` for one
 * that doesn't hold it at a path it's known by.
 *
 * - A merge that brought the record to a side that never had it follows only
 *   the sides that did, so a stamp it wrote counts. Git is asked only when
 *   the merge's stamp is new to those, which a plain merge's never is.
 *
 * @returns the texts, or why git couldn't read a side's history.
 */
function readParentTexts(params: {
  /** The commit. @example `{ hash: "1a2b…", parents: ["5e6f…"], … }` */
  commit: LineageCommit;

  /** Every commit that changed the record. @example `[commit]` */
  own: readonly LineageCommit[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /** The commit's stamp. @example `{ generated: "…", signOffs }` */
  stamp: RecordStamp | undefined;

  /**
   * The text of each file read, by `<commit>:<path>`.
   *
   * @example `new Map([["1a2b…:kb/a.md", "---\n…"]])`
   */
  texts: ReadonlyMap<string, string | undefined>;
}): Outcome<readonly (string | undefined)[]> {
  const { commit, own, repoRoot, stamp, texts } = params;
  const paths = listParentPaths({ commit, own });
  const sides = commit.parents.map((parent) => ({
    parent,
    text: paths
      .map((filePath) => texts.get(`${parent}:${filePath}`))
      .find((text) => text !== undefined),
  }));
  const value = sides.map(({ text }) => text);
  const held = value.filter((text) => text !== undefined);

  if (
    held.length === 0 ||
    held.length === value.length ||
    !isRestamp({ parentTexts: held, stamp })
  ) {
    return { isOk: true, value };
  }

  try {
    return {
      isOk: true,
      value: sides
        .filter(
          ({ parent, text }) =>
            text !== undefined || didEverHold({ parent, paths, repoRoot })
        )
        .map(({ text }) => text),
    };
  } catch (error) {
    return { isOk: false, reason: describeGitFailure(error) };
  }
}

/** Read which of a record's commits re-stamped or signed it off. */
function readRestamps(params: {
  /** Every commit that changed the record. @example `[commit]` */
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
  const { own, repoRoot, texts } = params;
  const restamps: Restamp[] = [];

  for (const commit of own) {
    const { hash, path, shortHash } = commit;
    const stamp = readStamp(texts.get(`${hash}:${path}`));
    const parentTexts = readParentTexts({
      commit,
      own,
      repoRoot,
      stamp,
      texts,
    });

    if (!parentTexts.isOk) {
      return parentTexts;
    }

    const restamp = {
      commit: { hash, path, shortHash },
      parentTexts: parentTexts.value,
      stamp,
    };

    if (isRestamp(restamp)) {
      restamps.push(restamp);
    }
  }

  return { isOk: true, value: restamps };
}
