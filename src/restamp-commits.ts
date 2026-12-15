/*
 * Which commits re-stamped or signed off each record that cites a path, for
 * the source rules, by its frontmatter at each commit and its parents.
 *
 * - A re-stamp or sign-off is a change to `generated`, or a `verified`
 *   entry gained or renewed, from what every parent held, each read by what
 *   it means, by `readStamp`; a sign-off only taken out isn't one.
 *
 * - A record's commits are followed back across each rename git made of it
 *   with no change, as `record-lineage.ts` reads them, and a commit is read
 *   against its parents at the path the record had there, so a rename with
 *   no change is no re-stamp.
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
import { readRecordLineages } from "./record-lineage.ts";
import { readStamp, type RecordStamp } from "./source-rules.ts";

/**
 * Which commits re-stamped or signed off each record, and which records the
 * working tree re-stamps.
 */
export type RecordStamps = {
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
 * - A commit that added the record counts, unless it renamed it there with
 *   no change, and one that deleted it doesn't.
 *
 * - A commit whose parent held frontmatter that can't be read doesn't count,
 *   since what changed can't be told, so repairing a broken frontmatter
 *   isn't a re-stamp.
 *
 * - A merge that took the record from one side doesn't count, since that
 *   side's own commit did.
 *
 * - A record whose own history couldn't be read gets nothing, and so does
 *   one whose path has a line break, which `git cat-file --batch` can't
 *   name, and every record when git can't read the files, so the source
 *   rules skip them.
 *
 * - A record with uncommitted changes counts as re-stamped in the working
 *   tree by the same test, against the newest commit that changed it, which
 *   holds it as `HEAD` does, at the path git's index renamed it from with no
 *   change when it did: its stamp there can be read and re-stamps or signs
 *   off that commit's, or no commit has changed it yet; a clean one
 *   never does, and nor does one whose newest commit has no blob for it, or
 *   one that only takes a sign-off out.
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
    own.flatMap(({ hash, parentPath, parents, path }) => [
      `${hash}:${path}`,
      ...parents.map((parent) => `${parent}:${parentPath}`),
    ])
  );
  const read =
    names.length === 0
      ? { isOk: true as const, value: new Map<string, string | undefined>() }
      : readTextsAt({ names: [...new Set(names)], repoRoot });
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
      stamps: { commits: stamps, uncommitted: uncommittedStamps },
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

    stamps.set(
      filePath,
      own
        .filter(({ hash, parentPath, parents, path }) =>
          isRestamp({
            parentTexts: parents.map((parent) =>
              texts.get(`${parent}:${parentPath}`)
            ),
            stamp: readStamp(texts.get(`${hash}:${path}`)),
          })
        )
        .map(({ hash, path, shortHash }) => ({ hash, path, shortHash }))
    );
  }

  return {
    failures,
    stamps: { commits: stamps, uncommitted: uncommittedStamps },
  };
}

/**
 * Say whether a version of a record re-stamped or signed it off: its
 * `generated` and `verified` can be read, and, against every version it
 * follows that held the record, each of which can be read too, its
 * `generated` differs or its `verified` holds a sign-off that one doesn't.
 *
 * - A sign-off is a `by` and `at` pair, so a renewed one counts, and one
 *   only taken out, as `okf verify --revoke` does, doesn't, since no one
 *   read the record against its sources to take it out.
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

  return (
    stamp !== undefined &&
    parentTexts.every((text) => {
      const parentStamp = readStamp(text);

      return (
        text === undefined ||
        (parentStamp !== undefined &&
          (parentStamp.generated !== stamp.generated ||
            [...stamp.signOffs].some(
              (signOff) => !parentStamp.signOffs.has(signOff)
            )))
      );
    })
  );
}
