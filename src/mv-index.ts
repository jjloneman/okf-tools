/*
 * `okf mv`'s index half: syncs the index that listed the moved record and the
 * one that will list it, as `okf index` would once the move is made, from the
 * texts the move plans, writing nothing.
 */

import { lstatSync } from "node:fs";
import path from "node:path";

import type { IndexLister } from "./index-nearest.ts";
import type { Outcome } from "./outcome.ts";
import type { BundleContext } from "./run-context.ts";

import { makeExactProbe } from "./exact-paths.ts";
import { NO_SIGNER, toIndexRecord } from "./index-command.ts";
import { doesNamePath } from "./index-item.ts";
import { type IndexRecord, syncIndex } from "./index-sync.ts";
import { applyEdits } from "./migrate-edits.ts";
import { planBodyEdits } from "./mv-plan.ts";
import { findOwningBundle } from "./repo-paths.ts";
import { loadCandidates } from "./repo.ts";

/**
 * The indexes a move touches: the one that listed the record, and its new
 * one.
 */
export type MoveIndexes = {
  /**
   * The index that will list it after the move; `undefined` when none will.
   *
   * @example "docs/decisions/sub/index.md"
   */
  after: string | undefined;

  /**
   * The index that lists the record before the move, from the repo root;
   * `undefined` when none does.
   *
   * @example "docs/decisions/index.md"
   */
  before: string | undefined;
};

/** Find the index that lists the record before the move, and after it. */
export function findMoveIndexes(params: {
  /**
   * Find the index that lists a path, from `findHeldIndexes`; the indexes
   * the bundles hold don't move with the record.
   *
   * @example `(filePath) => "docs/decisions/index.md"`
   */
  findIndex: IndexLister;

  /** The record's path before the move. @example "docs/decisions/a.md" */
  from: string;

  /** Its path after the move. @example "docs/decisions/sub/a.md" */
  to: string;
}): MoveIndexes {
  const { findIndex, from, to } = params;

  return { after: findIndex(to), before: findIndex(from) };
}

/**
 * Sync each index a move touches, over the texts the move plans for them,
 * seeing the record at its new path and its old path as gone, or as the
 * stub's.
 *
 * @returns each index's synced text, by its path, or why one can't be synced:
 * it's a symlink, or a record it lists can't be read.
 */
export function planMoveIndexes(params: {
  /**
   * The repo, config and bundles this run reads.
   *
   * @example `{ bundleDirs: ["docs/decisions"], … }`
   */
  context: BundleContext;

  /**
   * Find the index that lists a path, as `findMoveIndexes` did.
   *
   * @example `(filePath) => "docs/decisions/index.md"`
   */
  findIndex: IndexLister;

  /** The record's path before the move. @example "docs/decisions/a.md" */
  from: string;

  /**
   * The indexes to sync, from `findMoveIndexes`.
   *
   * @example `{ after: "docs/decisions/index.md", … }`
   */
  indexes: MoveIndexes;

  /**
   * Whether the disk finds a path from the repo root, spelled as given, as
   * the record's own file, as `planMoveEdits` asks.
   *
   * @example `makeSameFileProbe({ filePath: from, repoRoot })`
   */
  isRecordFile: (filePath: string) => boolean;

  /**
   * The stub the move leaves at the old path, or `undefined` when it leaves
   * none.
   *
   * @example `{ path: "docs/decisions/a.md", title: "A (moved)", … }`
   */
  stub: IndexRecord | undefined;

  /**
   * The texts the move plans, by path from the repo root, before the index
   * sync, each index's included; an index with no text here isn't synced.
   *
   * @example `new Map([["docs/decisions/index.md", "# Decisions\n…"]])`
   */
  texts: ReadonlyMap<string, string>;

  /** Its path after the move. @example "docs/decisions/sub/a.md" */
  to: string;
}): Outcome<Map<string, string>> {
  const { context, findIndex, from, indexes, isRecordFile, stub, texts, to } =
    params;
  const { bundleDirs, excludeGlobs, repoRoot } = context;
  const indexTexts = [...texts].filter(
    ([filePath]) => filePath === indexes.before || filePath === indexes.after
  );
  const synced = new Map<string, string>();

  if (indexTexts.length === 0) {
    return { isOk: true, value: synced };
  }

  const loaded = loadCandidates({
    bundleDirs,
    excludeGlobs,
    isReadOnly: true,
    repoRoot,
    verifiedBy: NO_SIGNER,
  });

  if (!loaded.isOk) {
    return loaded;
  }

  const records = loaded.value.candidates.map((candidate) => {
    const record = toIndexRecord(candidate);

    return record.path === from ? { ...record, path: to } : record;
  });
  const isOnDisk = makeExactProbe(repoRoot);
  const withStub = stub === undefined ? records : [...records, stub];

  // After the move, no spelling of `from` that names the record is on disk,
  // by the same test `planMoveEdits` rewrites a link to it by.
  const doesExist = (filePath: string): boolean =>
    filePath === to ||
    (!doesNamePath({
      doesFind: isRecordFile,
      filePath: from,
      linkedPath: filePath,
    }) &&
      isOnDisk(filePath));

  for (const [indexPath, text] of indexTexts) {
    const reason = findSyncProblem({
      indexPath,
      repoRoot,
      unreadable: loaded.value.skipped.find(
        (skipped) => findIndex(skipped.filePath) === indexPath
      )?.reason,
    });

    if (reason !== undefined) {
      return { isOk: false, reason: `${indexPath} can't be synced: ${reason}` };
    }

    /*
     * The index the record leaves is synced twice: the sync drops a line
     * to the old path, but keeps one it doesn't read as a record line.
     *
     * - Such as one with a note under it, which is the person's own, or a
     *   nested or numbered one.
     *
     * - Each is rewritten to the new path between the two syncs, so the
     *   second reads it as listing the record, as `okf index` would.
     *
     * - A stub joins only the last sync, once no line names the old path
     *   for the record, so its line is its own.
     */
    const passes =
      indexPath === indexes.before && indexes.before !== indexes.after ? 2 : 1;
    let current = text;

    for (let pass = 1; pass <= passes; pass += 1) {
      const isLast = pass === passes;
      const result = syncIndex({
        bundleDirs,
        doesExist: (filePath) =>
          (isLast && filePath === stub?.path) || doesExist(filePath),
        findIndex,
        indexPath,
        records: isLast ? withStub : records,
        text: current,
      });

      if (!result.isOk) {
        return {
          isOk: false,
          reason: `${indexPath} can't be synced: it ${result.problem}`,
        };
      }

      current = isLast
        ? result.text
        : applyEdits({
            edits: planBodyEdits({
              bundleDir: findOwningBundle({
                bundleDirs,
                filePath: indexPath,
              }),
              filePath: indexPath,
              from,
              isRecordFile,
              shouldKeepRecordLine: false,
              text: result.text,
              to,
            }),
            text: result.text,
          });
    }

    synced.set(indexPath, current);
  }

  return { isOk: true, value: synced };
}

/**
 * Say why an index can't be synced, as `okf index` refuses one, or
 * `undefined` when it can.
 */
function findSyncProblem(params: {
  /** The index's path from the repo root. @example "docs/decisions/index.md" */
  indexPath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /**
   * Why a record it lists can't be read, when one can't.
   *
   * @example "docs/decisions/a.md: the frontmatter isn't valid YAML"
   */
  unreadable: string | undefined;
}): string | undefined {
  const { indexPath, repoRoot, unreadable } = params;

  if (unreadable !== undefined) {
    return `a record it lists can't be read. ${unreadable}`;
  }

  // The bundle holds it, so it's on disk to look at.
  return lstatSync(path.join(repoRoot, indexPath)).isSymbolicLink()
    ? "it's a symlink; an index is synced only at its own path"
    : undefined;
}
