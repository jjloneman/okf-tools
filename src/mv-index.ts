/*
 * `okf mv`'s index half: syncs the index that listed the moved record and the
 * one that will list it, as `okf index` would once the move is made, from the
 * texts the move plans, writing nothing.
 */
import { existsSync, lstatSync } from "node:fs";
import path from "node:path";

import type { Outcome } from "./outcome.ts";
import type { BundleContext } from "./run-context.ts";

import { findNearestIndex, NO_SIGNER, toIndexRecord } from "./index-command.ts";
import { syncIndex } from "./index-sync.ts";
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
   * The repo, config and bundles this run reads.
   *
   * @example `{ bundleDirs: ["docs/decisions"], … }`
   */
  context: BundleContext;

  /** The record's path before the move. @example "docs/decisions/a.md" */
  from: string;

  /** Its path after the move. @example "docs/decisions/sub/a.md" */
  to: string;
}): MoveIndexes {
  const { context, from, to } = params;
  const { bundleDirs, repoRoot } = context;

  return {
    after: findNearestIndex({ bundleDirs, filePath: to, repoRoot }),
    before: findNearestIndex({ bundleDirs, filePath: from, repoRoot }),
  };
}

/**
 * Sync each index a move touches, over the texts the move plans for them,
 * seeing the record at its new path and its old path as gone.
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

  /** The record's path before the move. @example "docs/decisions/a.md" */
  from: string;

  /**
   * The indexes to sync, from `findMoveIndexes`.
   *
   * @example `{ after: "docs/decisions/index.md", … }`
   */
  indexes: MoveIndexes;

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
  const { context, from, indexes, texts, to } = params;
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
  const listerOf = (filePath: string): string | undefined =>
    findNearestIndex({ bundleDirs, filePath, repoRoot });
  const doesExist = (filePath: string): boolean =>
    filePath === to ||
    (filePath !== from && existsSync(path.join(repoRoot, filePath)));

  for (const [indexPath, text] of indexTexts) {
    const reason = findSyncProblem({
      indexPath,
      repoRoot,
      unreadable: loaded.value.skipped.find(
        (skipped) => listerOf(skipped.filePath) === indexPath
      )?.reason,
    });

    if (reason !== undefined) {
      return { isOk: false, reason: `${indexPath} can't be synced: ${reason}` };
    }

    const result = syncIndex({
      doesExist,
      indexPath,
      records,
      scoped: records.filter((record) => listerOf(record.path) === indexPath),
      text,
    });

    if (!result.isOk) {
      return {
        isOk: false,
        reason: `${indexPath} can't be synced: it ${result.problem}`,
      };
    }

    synced.set(indexPath, result.text);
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

  // `findNearestIndex` found it on disk, so it's there to look at.
  return lstatSync(path.join(repoRoot, indexPath)).isSymbolicLink()
    ? "it's a symlink; an index is synced only at its own path"
    : undefined;
}
