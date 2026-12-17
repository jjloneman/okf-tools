/*
 * Where the files a changed record names went on the branch, for `T006` and
 * `T001`, which don't count a path that only follows its file.
 *
 * - The branch is read as one change, from the base commit to the working
 *   tree, so a move is found whatever the history's shape, such as on the
 *   merge commit GitHub makes for a pull request, even for a record whose
 *   re-stamps `last-stamp.ts` can't settle on one of.
 *
 * - A file renamed with no change is followed from anywhere; a module moved
 *   or split is followed for a path the base copy cited, once it's
 *   committed, as `renamed-sources.ts` and `split-sources.ts` read them,
 *   given the branch as one commit.
 *
 * - A record that moved with a change is followed as `moved-records.ts` pairs
 *   it, never only because its old path is gone.
 *
 * - Only a record whose body or frontmatter changed under a sign-off, or
 *   whose frontmatter changed while it's a draft, is read, so any other
 *   costs no git call.
 */

import type { Outcome } from "./outcome.ts";

import {
  type CheckedFile,
  type FileChange,
  readCheckedFile,
  type UnseenCommits,
} from "./check-file.ts";
import {
  type ContentMoves,
  listChangedKeys,
  type PathLister,
} from "./content-keys.ts";
import { listNamedPaths } from "./content-values.ts";
import { RECORD_STATUSES } from "./frontmatter/types.ts";
import { readTimestamp } from "./frontmatter/values.ts";
import { readTextsAt } from "./git-blobs.ts";
import {
  chainRenames,
  type ExactChanges,
  type ExactRename,
  type HeadChanges,
  listExactChanges,
  readWorkingTree,
} from "./git-renames.ts";
import { toPathKey } from "./git.ts";
import {
  type ComparedRecord,
  isRootRelativeBundle,
  readRecordMoves,
  toIndexPath,
} from "./moved-records.ts";
import { markRenamedPaths } from "./renamed-sources.ts";
import { readSourcePaths } from "./source-rules.ts";
import { isRootRelativeIndex } from "./spec-checks.ts";
import { readParsed } from "./spec-readers.ts";
import { markSplitSources } from "./split-sources.ts";
import { isSameBody, listHeldSignOffs, readBaseFile } from "./trust-events.ts";

/** How the base copies' bundles read a bare path. */
type BaseReadings = {
  /**
   * The files a bare path in a bundle of `rootRelative` may name, from the
   * repo root, that the base commit held.
   *
   * @example `new Set(["kb/sub/b.md"])`
   */
  heldPaths: ReadonlySet<string>;

  /**
   * The folders of the bundles that read one from their roots too.
   *
   * @example `new Set(["kb"])`
   */
  rootRelative: ReadonlySet<string>;
};

/** What the branch changed, and where its history stands. */
type BranchChanges = {
  /**
   * `HEAD`, and what changed from it to the working tree.
   *
   * @example `{ changes: { renames: [], touched: new Set() }, head: "9a8b…" }`
   */
  sinceHead: HeadChanges;

  /**
   * What changed from the base commit to `HEAD`.
   *
   * @example `{ renames: [], touched: new Set(["src/a.ts"]) }`
   */
  toHead: ExactChanges;

  /**
   * What changed from the base commit to the working tree.
   *
   * @example `{ renames: [], touched: new Set(["src/a.ts"]) }`
   */
  whole: ExactChanges;
};

/**
 * The branch's one change, as the commit it would be squashed to. It's no
 * real commit, so it's never given to git.
 */
const BRANCH_COMMIT = { hash: "branch", shortHash: "branch" };

/**
 * Say where a record's sources' code was, from its unseen commits, beside any
 * other renames.
 */
export function listOrigins(params: {
  /** The commits, or none. @example `{ renamedPaths, splitOrigins, … }` */
  commits: undefined | UnseenCommits;

  /** Other renames. @example `[{ from: "kb/a.md", to: "kb/sub/a.md" }]` */
  renames?: readonly ExactRename[];
}): Pick<ContentMoves, "listRenames" | "listSplits"> {
  const { commits, renames = [] } = params;
  const origins = new Map<string, string[]>();

  for (const { from, to } of [
    ...renames,
    ...[...(commits?.renamedPaths ?? [])].map(([from, to]) => ({ from, to })),
  ]) {
    const key = toPathKey(to);

    origins.set(key, [...(origins.get(key) ?? []), from]);
  }

  const listSplits: PathLister = (filePath) =>
    commits?.splitOrigins.get(toPathKey(filePath)) ?? [];

  return {
    listRenames: (filePath) => origins.get(toPathKey(filePath)) ?? [],
    listSplits,
  };
}

/**
 * Read, for each changed record that needs it, where the files it names went
 * since the base commit.
 *
 * - A record git couldn't say it for still gets what git did say, marked
 *   `isIncomplete`, so `T006` judges it and says so.
 *
 * @returns the moves by the record's path from the repo root, and why git
 *   couldn't say, one line each.
 */
export function readBranchMoves(params: {
  /** The base commit, as a full hash. @example "5e6f7a8b…" */
  baseCommit: string;

  /** Every file read, its base copy picked. @example `[readCheckedFile(…)]` */
  files: readonly CheckedFile[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): {
  /** Why git couldn't say. @example `["Couldn't read HEAD's commit: …"]` */
  failures: string[];

  /** Each record's moves. @example `new Map([["kb/a.md", { … }]])` */
  moves: Map<string, ContentMoves>;
} {
  const { baseCommit, files, repoRoot } = params;
  const compared = files.flatMap((file) => {
    const base = readBaseFile(file);

    return base !== undefined && isMoveNeeded({ base, file })
      ? [{ base, file }]
      : [];
  });

  if (compared.length === 0) {
    return { failures: [], moves: new Map() };
  }

  const readings = readBaseReadings({
    baseCommit,
    bases: compared.map(({ base }) => base),
    repoRoot,
  });
  const heldPaths = readings.isOk
    ? readings.value.heldPaths
    : new Set<string>();
  const records = compared.map(({ base, file }): ComparedRecord => {
    const isRootRelative = isRootRelativeBundle({ file, files });

    return {
      base: { ...base, doesExist: (filePath) => heldPaths.has(filePath) },
      file,
      isBaseRootRelative: readings.isOk
        ? readings.value.rootRelative.has(base.bundleDir)
        : isRootRelative,
      isRootRelative,
    };
  });
  const changes = readBranchChanges({ baseCommit, repoRoot });
  const recordMoves = changes.isOk
    ? readRecordMoves({
        baseCommit,
        changes: changes.value.whole,
        files,
        records,
        repoRoot,
      })
    : { isOk: true as const, value: [] };
  const sources = changes.isOk
    ? markSources({ baseCommit, changes: changes.value, records, repoRoot })
    : { failures: [], unseen: new Map<string, UnseenCommits>() };
  const failures = [
    ...[readings, changes, recordMoves].flatMap((read) =>
      read.isOk ? [] : [`${read.reason}; T006 judges its paths as written.`]
    ),
    ...sources.failures,
  ];
  const renames = [
    ...(changes.isOk ? changes.value.whole.renames : []),
    ...(recordMoves.isOk ? recordMoves.value : []),
  ];

  return {
    failures,
    moves: new Map(
      records.map(({ file, isBaseRootRelative, isRootRelative }) => [
        file.filePath,
        {
          heldPaths,
          isBaseRootRelative,
          isIncomplete: failures.length > 0,
          isRootRelative,
          ...listOrigins({
            commits: sources.unseen.get(file.filePath),
            renames,
          }),
        },
      ])
    ),
  };
}

/**
 * Say whether a record's verdict may turn on where the files it names went:
 * its body or frontmatter changed under a sign-off its base copy held, or
 * its frontmatter did while it's a draft, which `T001` describes.
 */
function isMoveNeeded(params: {
  /** Its base copy. @example `readBaseFile(file)` */
  base: CheckedFile;

  /** The record. @example `readCheckedFile({ … })` */
  file: CheckedFile;
}): boolean {
  const { base, file } = params;
  const parsed = readParsed(file);

  if (file.kind !== "markdown" || parsed === undefined) {
    return false;
  }

  const keys = listChangedKeys({ after: file, before: base });
  const hasChangedKeys = keys === undefined || keys.length > 0;

  return (
    (hasChangedKeys &&
      readTimestamp(parsed.get("status")) === RECORD_STATUSES.draft) ||
    ((hasChangedKeys || !isSameBody({ base: base.text, text: file.text })) &&
      listHeldSignOffs({ base, parsed }).length > 0)
  );
}

/**
 * Mark where each record's cited files went, with the branch as the one
 * commit its base copy hasn't seen.
 */
function markSources(params: {
  /** The base commit, as a full hash. @example "5e6f7a8b…" */
  baseCommit: string;

  /** What the branch changed. @example `{ sinceHead, toHead, whole }` */
  changes: BranchChanges;

  /** The records. @example `[{ base, file, … }]` */
  records: readonly ComparedRecord[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): {
  /** Why git couldn't say. @example `[]` */
  failures: string[];

  /** Each record's marks, by its path. @example `new Map()` */
  unseen: Map<string, UnseenCommits>;
} {
  const { baseCommit, changes, records, repoRoot } = params;
  const { sinceHead, toHead } = changes;
  const committed = new Set([...toHead.touched].map(toPathKey));
  const uncommitted = new Set([...sinceHead.changes.touched].map(toPathKey));
  const readChanges = (filePath: string): FileChange[] => [
    ...(uncommitted.has(toPathKey(filePath))
      ? [{ at: 0, commit: undefined }]
      : []),
    ...(committed.has(toPathKey(filePath))
      ? [{ at: 0, commit: BRANCH_COMMIT }]
      : []),
  ];
  const unseen = new Map(
    records.map(({ base, file }): [string, UnseenCommits] => {
      const stamp = {
        hash: baseCommit,
        path: base.filePath,
        shortHash: baseCommit,
      };

      return [
        file.filePath,
        {
          comparedStamp: stamp,
          hasUncommittedStamp: false,
          importOnlyPaths: new Set(),
          importOnlyRenames: new Set(),
          lastSeen: stamp,
          renamedPaths: new Map(),
          restamps: [baseCommit],
          splitOrigins: new Map(),
          splitPaths: new Set(),
          splitTargets: new Map(),
          unseen: new Set([BRANCH_COMMIT.hash]),
        },
      ];
    })
  );
  const marked = {
    // In its base copy's bundle, since that's where its old paths resolve.
    cited: records.map(({ base, file }) => ({
      file: { ...file, bundleDir: base.bundleDir, readChanges },
      paths: readSourcePaths(file),
    })),
    readSinceHead: () => ({ isOk: true as const, value: sinceHead }),
    repoRoot,
    unseen,
  };

  return {
    failures: [...markRenamedPaths(marked), ...markSplitSources(marked)],
    unseen,
  };
}

/**
 * Read how the base copies' bundles read a bare path: which read one from
 * their roots too, by the `okf_version` each declared at the base commit,
 * and, for those, which of the files it may name the commit held.
 */
function readBaseReadings(params: {
  /** The base commit, as a full hash. @example "5e6f7a8b…" */
  baseCommit: string;

  /** The base copies. @example `[readBaseFile(file)]` */
  bases: readonly CheckedFile[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): Outcome<BaseReadings> {
  const { baseCommit, bases, repoRoot } = params;
  const bundles = new Map(bases.map((base) => [base.bundleDir, base]));
  const toName = (filePath: string): string => `${baseCommit}:${filePath}`;
  const toFailure = (reason: string): Outcome<never> => ({
    isOk: false,
    reason: `Couldn't read how the bundles' paths read at ${baseCommit}: ${reason}`,
  });
  const indexes = readTextsAt({
    names: [...bundles.keys()].map(toIndexPath).map(toName),
    repoRoot,
  });

  if (!indexes.isOk) {
    return toFailure(indexes.reason);
  }

  const rootRelative = new Set(
    [...bundles]
      .filter(([bundleDir, { doesExist }]) => {
        const filePath = toIndexPath(bundleDir);
        const text = indexes.value.get(toName(filePath));

        return isRootRelativeIndex(
          text === undefined
            ? undefined
            : readCheckedFile({ bundleDir, doesExist, filePath, text })
        );
      })
      .map(([bundleDir]) => bundleDir)
  );
  const named = bases
    .filter(({ bundleDir }) => rootRelative.has(bundleDir))
    .flatMap((base) =>
      // Each file it may name, whichever is there now.
      listNamedPaths({
        file: { ...base, doesExist: () => false },
        isRootRelative: true,
      })
    );

  if (named.length === 0) {
    return { isOk: true, value: { heldPaths: new Set(), rootRelative } };
  }

  const held = readTextsAt({
    names: [...new Set(named)].map(toName),
    repoRoot,
  });

  return held.isOk
    ? {
        isOk: true,
        value: {
          heldPaths: new Set(
            named.filter(
              (filePath) => held.value.get(toName(filePath)) !== undefined
            )
          ),
          rootRelative,
        },
      }
    : toFailure(held.reason);
}

/** Read what changed from the base commit to `HEAD`, and on to the disk. */
function readBranchChanges(params: {
  /** The base commit, as a full hash. @example "5e6f7a8b…" */
  baseCommit: string;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): Outcome<BranchChanges> {
  const { baseCommit, repoRoot } = params;
  const sinceHead = readWorkingTree(repoRoot);

  if (!sinceHead.isOk) {
    return sinceHead;
  }

  const { changes, head } = sinceHead.value;
  const toHead = listExactChanges({ from: baseCommit, repoRoot, to: head });

  return toHead.isOk
    ? {
        isOk: true,
        value: {
          sinceHead: sinceHead.value,
          toHead: toHead.value,
          whole: {
            renames: chainRenames({ sinceHead: changes, toHead: toHead.value }),
            touched: new Set([...toHead.value.touched, ...changes.touched]),
          },
        },
      }
    : toHead;
}
