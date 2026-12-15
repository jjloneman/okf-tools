/*
 * Fabricated records and a sync over them, for the tests of `okf index`'s
 * rewrite of one index, imported as `#test/index-sync`.
 */

import path from "node:path";

import { buildIndexLister, type IndexLister } from "../src/index-nearest.ts";
import {
  type IndexRecord,
  syncIndex,
  type SyncIndexParams,
} from "../src/index-sync.ts";

/** The bundle every test's index is in. */
export const BUNDLE_DIRS: readonly string[] = ["docs/decisions"];

/** The index every test syncs, unless it names another. */
export const INDEX_PATH = "docs/decisions/index.md";

/** A fabricated record, `a.md`, with a title, a description, and tags. */
export const A: IndexRecord = makeRecord({
  description: "The first.",
  path: "docs/decisions/a.md",
  tags: ["api", "cli"],
  title: "A",
});

/** A fabricated record, `b.md`, with a title, a description, and a tag. */
export const B: IndexRecord = makeRecord({
  description: "The second.",
  path: "docs/decisions/b.md",
  tags: ["cli"],
  title: "B",
});

/** A fabricated record, `c.md`, with a title and a description. */
export const C: IndexRecord = makeRecord({
  description: "The third.",
  path: "docs/decisions/c.md",
  title: "C",
});

/** What a test changes about a fabricated record. */
export type RecordFields = {
  /**
   * Its description.
   *
   * @example "The first."
   */
  description?: string;

  /**
   * Its path from the repo root.
   *
   * @example "docs/decisions/a.md"
   */
  path: string;

  /**
   * Its tags.
   *
   * @example `["api"]`
   */
  tags?: readonly string[];

  /**
   * Its title.
   *
   * @example "A"
   */
  title?: string;
};

/**
 * Find the index for a path as a bundle at the index's folder would, holding
 * only that index, so it lists every record in its folder or below.
 */
export function listIn(indexPath: string): IndexLister {
  return buildIndexLister({
    bundleDirs: [path.posix.dirname(indexPath)],
    excludeGlobs: [],
    indexPaths: [indexPath],
  });
}

/** Find `INDEX_PATH` for these records' paths alone, and no index otherwise. */
export function listOnly(records: readonly IndexRecord[]): IndexLister {
  const paths = new Set(records.map((record) => record.path));

  return (filePath) => (paths.has(filePath) ? INDEX_PATH : undefined);
}

/**
 * Build a fabricated record, with no description, tags, or title unless given.
 */
export function makeRecord(fields: RecordFields): IndexRecord {
  return {
    description: fields.description,
    path: fields.path,
    tags: fields.tags ?? [],
    title: fields.title,
  };
}

/**
 * Sync an index's text, with every record in scope and no other file on
 * disk unless the test says otherwise.
 *
 * @returns the synced text, failing the test when it can't be synced.
 */
export function sync(
  text: string,
  params: Partial<Omit<SyncIndexParams, "text">> = {}
): string {
  const indexPath = params.indexPath ?? INDEX_PATH;
  const result = syncIndex({
    bundleDirs: params.bundleDirs ?? BUNDLE_DIRS,
    doesExist: params.doesExist ?? (() => false),
    findIndex: params.findIndex ?? listIn(indexPath),
    indexPath,
    records: params.records ?? [A, B, C],
    text,
  });

  if (!result.isOk) {
    throw new Error(result.problem);
  }

  return result.text;
}
