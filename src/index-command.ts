/*
 * `okf index`: syncs each bundle's `index.md` lines, and its tag index, from
 * the records' frontmatter, or with `--check` only reports the ones that
 * differ.
 *
 * - It edits only index files that already exist; writing an index's own
 *   prose or headings is left to people.
 */

import { lstatSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { Outcome } from "./outcome.ts";
import type { Candidate, RecordEdit } from "./records.ts";
import type { BundleContext } from "./run-context.ts";

import { makeExactProbe } from "./exact-paths.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import { readWorkingPaths } from "./git-paths.ts";
import {
  buildIndexLister,
  type IndexLister,
  listHeldIndexes,
} from "./index-nearest.ts";
import { type IndexRecord, syncIndex } from "./index-sync.ts";
import { describeError, toTerminalLine } from "./output.ts";
import { loadCandidates, readRecordText, type SkippedRecord } from "./repo.ts";

/**
 * The actor records are read as. An index needs no one's sign-off, so no
 * real actor is asked for; `okf` isn't a producer name a record would carry.
 */
export const NO_SIGNER = "okf:none";

/** The indexes the bundles hold, and which one lists a path. */
export type HeldIndexes = {
  /**
   * Find the index that lists a path, by `index-nearest.ts`'s rule.
   *
   * @example `(filePath) => "docs/decisions/index.md"`
   */
  findIndex: IndexLister;

  /**
   * The indexes the bundles hold, from the repo root, in path order.
   *
   * @example ["docs/decisions/index.md"]
   */
  indexPaths: string[];
};

/** One index's synced text, worked out but not written, or why it can't be. */
type PlannedSync =
  | {
      /**
       * It could be synced.
       *
       * @example "planned"
       */
      kind: "planned";

      /**
       * Its text now, to compare with or restore.
       *
       * @example `"# Decisions\n"`
       */
      originalText: string;

      /**
       * Its synced text, the same as `originalText` when it's current.
       *
       * @example `"# Decisions\n\n- [A](a.md) - The first.\n"`
       */
      text: string;
    }
  | Extract<
      SyncResult,
      {
        /** It couldn't be synced. @example "refused" */
        kind: "refused";
      }
    >;

/** What syncing one index reads. */
type SyncParams = {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /**
   * Whether a path from the repo root is on disk, spelled as it is there.
   *
   * @example `makeExactProbe("/repo")`
   */
  doesExist: (filePath: string) => boolean;

  /**
   * Find the index that lists a path, by `index-nearest.ts`'s rule.
   *
   * @example `(filePath) => "docs/decisions/index.md"`
   */
  findIndex: IndexLister;

  /** The index's path from the repo root. @example "docs/decisions/index.md" */
  indexPath: string;

  /** Every record in the bundles. @example [] */
  records: readonly IndexRecord[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /**
   * Every file in the bundles that couldn't be read as a record; one this
   * index lists refuses it.
   *
   * @example `[{ filePath: "docs/decisions/b.md", reason: "…" }]`
   */
  skipped: readonly SkippedRecord[];
};

/** What syncing one index came to. */
type SyncResult =
  | {
      /**
       * It couldn't be synced.
       *
       * @example "refused"
       */
      kind: "refused";

      /**
       * Why, worded to follow the index's path and "can't be synced:".
       *
       * @example "it has a tag-index:start marker but no tag-index:end"
       */
      reason: string;
    }
  | {
      /**
       * It was already current.
       *
       * @example "current"
       */
      kind: "current";
    }
  | {
      /**
       * It was out of date: written, or under `--check` only reported.
       *
       * @example "changed"
       */
      kind: "changed";
    };

/**
 * Find the indexes the bundles hold, from the paths git would track, and
 * build the rule for which one lists a path.
 */
export function findHeldIndexes(params: {
  /**
   * The repo, config and bundles this run reads.
   *
   * @example `{ bundleDirs: ["docs/decisions"], … }`
   */
  context: BundleContext;

  /**
   * The paths git would track, from `readWorkingPaths`.
   *
   * @example ["docs/decisions/index.md", "docs/decisions/a.md"]
   */
  listed: readonly string[];
}): HeldIndexes {
  const { context, listed } = params;
  const { bundleDirs, excludeGlobs, repoRoot } = context;
  const indexPaths = listHeldIndexes({
    bundleDirs,
    excludeGlobs,
    listed,
    repoRoot,
  }).sort();

  return {
    findIndex: buildIndexLister({ bundleDirs, excludeGlobs, indexPaths }),
    indexPaths,
  };
}

/**
 * Work out each named index's synced text, as `okf index` would write it,
 * writing nothing, for `okf check --fix`.
 *
 * @returns an edit for each index that differs, and why each that can't be
 * synced can't, naming it.
 */
export function planIndexSyncs(params: {
  /**
   * The repo, config and bundles this run reads.
   *
   * @example `{ bundleDirs: ["docs/decisions"], … }`
   */
  context: BundleContext;

  /**
   * The indexes to plan, from the repo root.
   *
   * @example ["docs/decisions/index.md"]
   */
  indexPaths: readonly string[];
}): Outcome<{
  /** The edits to write, one for each index that differs. @example [] */
  edits: RecordEdit[];

  /**
   * Why each index that can't be synced can't, naming it.
   *
   * @example `["docs/decisions/index.md can't be synced: it's a symlink; …"]`
   */
  refusals: string[];
}> {
  const { context, indexPaths } = params;
  const loaded = loadIndexInputs(context);

  if (!loaded.isOk) {
    return loaded;
  }

  const { findIndex, records, skipped } = loaded.value;
  const doesExist = makeExactProbe(context.repoRoot);
  const edits: RecordEdit[] = [];
  const refusals: string[] = [];

  for (const indexPath of indexPaths) {
    const planned = planSync({
      bundleDirs: context.bundleDirs,
      doesExist,
      findIndex,
      indexPath,
      records,
      repoRoot: context.repoRoot,
      skipped,
    });

    if (planned.kind === "refused") {
      refusals.push(`${indexPath} can't be synced: ${planned.reason}`);
    } else {
      // The rule judged it by the index `okf index` writes, so it differs.
      edits.push({
        filePath: indexPath,
        originalText: planned.originalText,
        text: planned.text,
      });
    }
  }

  return { isOk: true, value: { edits, refusals } };
}

/**
 * Work out the index a new record would be listed in, synced with it as
 * `okf index` syncs it, before the record is written.
 *
 * @returns the index's path, its text now, and its synced text; `undefined`
 * when no folder up to the bundle has an index; or why it can't be synced.
 */
export function planIndexWithRecord(params: {
  /**
   * The repo, config and bundles this run reads.
   *
   * @example `{ bundleDirs: ["docs/decisions"], … }`
   */
  context: BundleContext;

  /**
   * The record to list, as it will be written.
   *
   * @example `{ path: "docs/decisions/a.md", … }`
   */
  record: IndexRecord;
}): Outcome<RecordEdit | undefined> {
  const { context, record } = params;
  const held = readHeldIndexes(context);

  if (!held.isOk) {
    return held;
  }

  const { findIndex } = held.value;
  const indexPath = findIndex(record.path);

  if (indexPath === undefined) {
    return { isOk: true, value: undefined };
  }

  const loaded = loadIndexRecords(context);

  if (!loaded.isOk) {
    return loaded;
  }

  const { skipped } = loaded.value;
  const planned = planSync({
    bundleDirs: context.bundleDirs,
    doesExist: makeExactProbe(context.repoRoot),
    findIndex,
    indexPath,
    records: [...loaded.value.records, record],
    repoRoot: context.repoRoot,
    skipped,
  });

  return planned.kind === "refused"
    ? {
        isOk: false,
        reason: `${indexPath} can't be synced: ${planned.reason}`,
      }
    : {
        isOk: true,
        value: {
          filePath: indexPath,
          originalText: planned.originalText,
          text: planned.text,
        },
      };
}

/** Read the paths git would track, then find the indexes the bundles hold. */
export function readHeldIndexes(context: BundleContext): Outcome<HeldIndexes> {
  const listed = readWorkingPaths(context.repoRoot);

  return listed.isOk
    ? { isOk: true, value: findHeldIndexes({ context, listed: listed.value }) }
    : listed;
}

/**
 * Run `okf index`: sync every index in the bundles, or with `isCheck` only
 * report the ones out of date.
 *
 * - Exits `1` when an index can't be synced, or under `isCheck` when one
 *   differs; a record it can't read refuses only the index that lists it, since
 *   that index can't be written without its line.
 */
export function runIndex(params: {
  /**
   * The repo, config and bundles this run reads.
   *
   * @example `{ bundleDirs: ["docs/decisions"], … }`
   */
  context: BundleContext;

  /**
   * Whether to only report out-of-date indexes, writing nothing.
   *
   * @example false
   */
  isCheck: boolean;
}): ExitCode {
  const { context, isCheck } = params;
  const { output, repoRoot } = context;
  const loaded = loadIndexInputs(context);

  if (!loaded.isOk) {
    output.error(loaded.reason);

    return EXIT_CODES.failure;
  }

  const { findIndex, indexPaths, records, skipped } = loaded.value;
  const doesExist = makeExactProbe(repoRoot);

  if (indexPaths.length === 0) {
    output.info("No index.md in the bundles to sync.");

    return EXIT_CODES.ok;
  }

  let isFailed = false;
  let didReport = false;

  for (const indexPath of indexPaths) {
    const result = syncOne({
      bundleDirs: context.bundleDirs,
      doesExist,
      findIndex,
      indexPath,
      isCheck,
      records,
      repoRoot,
      skipped,
    });

    if (result.kind === "current") {
      continue;
    }

    didReport = true;

    if (result.kind === "refused") {
      isFailed = true;

      // A reason can quote a record's own text, such as a YAML error.
      output.error(
        toTerminalLine(`${indexPath} can't be synced: ${result.reason}`)
      );
    } else if (isCheck) {
      isFailed = true;

      output.error(
        toTerminalLine(`${indexPath} is out of date; run okf index to sync it.`)
      );
    } else {
      output.info(toTerminalLine(`Updated ${indexPath}.`));
    }
  }

  if (!didReport) {
    output.info("Every index is current.");
  }

  return isFailed ? EXIT_CODES.failure : EXIT_CODES.ok;
}

/** Read a loaded record as an index lists it. */
export function toIndexRecord(candidate: Candidate): IndexRecord {
  const { filePath, summary } = candidate;

  return {
    description: summary.description,
    path: filePath,
    tags: summary.tags ?? [],
    title: summary.title,
  };
}

/** What every index sync reads: the held indexes, and the records. */
function loadIndexInputs(context: BundleContext): Outcome<
  {
    /** Every record in the bundles. @example [] */
    records: IndexRecord[];

    /** The files that couldn't be read as records. @example [] */
    skipped: SkippedRecord[];
  } & HeldIndexes
> {
  const held = readHeldIndexes(context);

  if (!held.isOk) {
    return held;
  }

  const loaded = loadIndexRecords(context);

  return loaded.isOk
    ? { isOk: true, value: { ...held.value, ...loaded.value } }
    : loaded;
}

/** Load every record in the bundles, read-only, as an index lists it. */
function loadIndexRecords(context: BundleContext): Outcome<{
  /** Every record in the bundles. @example [] */
  records: IndexRecord[];

  /** The files that couldn't be read as records. @example [] */
  skipped: SkippedRecord[];
}> {
  const { bundleDirs, excludeGlobs, repoRoot } = context;
  const loaded = loadCandidates({
    bundleDirs,
    excludeGlobs,
    isReadOnly: true,
    repoRoot,
    verifiedBy: NO_SIGNER,
  });

  return loaded.isOk
    ? {
        isOk: true,
        value: {
          records: loaded.value.candidates.map((candidate) =>
            toIndexRecord(candidate)
          ),
          skipped: loaded.value.skipped,
        },
      }
    : loaded;
}

/**
 * Work out one index's synced text, from every record and the ones it lists,
 * writing nothing.
 *
 * - A symlink is refused, as records are, since git commits the link, not the
 *   file it points to.
 */
function planSync(params: SyncParams): PlannedSync {
  const {
    bundleDirs,
    doesExist,
    findIndex,
    indexPath,
    records,
    repoRoot,
    skipped,
  } = params;
  const absolutePath = path.join(repoRoot, indexPath);
  const unreadable = skipped.find(
    ({ filePath }) => findIndex(filePath) === indexPath
  );

  if (unreadable !== undefined) {
    return {
      kind: "refused",
      reason: `a record it lists can't be read. ${unreadable.reason}`,
    };
  }

  let text: string;

  try {
    if (lstatSync(absolutePath).isSymbolicLink()) {
      return {
        kind: "refused",
        reason: "it's a symlink; an index is synced only at its own path",
      };
    }

    text = readRecordText({ filePath: indexPath, repoRoot });
  } catch (error) {
    return { kind: "refused", reason: describeError(error) };
  }

  const synced = syncIndex({
    bundleDirs,
    doesExist,
    findIndex,
    indexPath,
    records,
    text,
  });

  return synced.isOk
    ? { kind: "planned", originalText: text, text: synced.text }
    : { kind: "refused", reason: `it ${synced.problem}` };
}

/** Sync one index, and write it back when it changed, unless `isCheck`. */
function syncOne(
  params: {
    /** Whether to only report, writing nothing. @example false */
    isCheck: boolean;
  } & SyncParams
): SyncResult {
  const { indexPath, isCheck, repoRoot } = params;
  const planned = planSync(params);

  if (planned.kind === "refused") {
    return planned;
  }

  if (planned.text === planned.originalText) {
    return { kind: "current" };
  }

  if (!isCheck) {
    try {
      writeFileSync(path.join(repoRoot, indexPath), planned.text);
    } catch (error) {
      return { kind: "refused", reason: describeError(error) };
    }
  }

  return { kind: "changed" };
}
