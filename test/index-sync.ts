/*
 * Fabricated records and a sync over them, for the tests of `okf index`'s
 * rewrite of one index, imported as `#test/index-sync`.
 */
import type { IndexRecord, SyncIndexParams } from "../src/index-sync.ts";

import { syncIndex } from "../src/index-sync.ts";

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

/** Build a fabricated record, with no description, tags, or title unless given. */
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
  const records = params.records ?? [A, B, C];
  const result = syncIndex({
    doesExist: params.doesExist ?? (() => false),
    indexPath: params.indexPath ?? INDEX_PATH,
    records,
    scoped: params.scoped ?? records,
    text,
  });

  if (!result.isOk) {
    throw new Error(result.problem);
  }

  return result.text;
}
