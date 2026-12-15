/*
 * The index house rules, `index-entry-missing`, `index-entry-order` and
 * `index-entry-stale`: each judges an index against what `okf index` would
 * write, so running it clears every one.
 *
 * - `okf check --fix` reads the same judgment, so it syncs the very index a
 *   finding judged.
 */

import type { BundleHit, CheckedBundle } from "./check-engine.ts";
import type { CheckedFile } from "./check-file.ts";
import type { IndexLister } from "./index-nearest.ts";

import { readRecordSummary } from "./frontmatter/read.ts";
import { NO_SIGNER } from "./index-command.ts";
import {
  findIndexDrift,
  type IndexDrift,
  type IndexRecord,
} from "./index-sync.ts";
import { isConceptFile } from "./spec-readers.ts";

/**
 * Report where each index in a bundle differs from what `okf index` would
 * write, in one way: a missing record on the record, a line on the index.
 */
export function checkIndexes(params: {
  /**
   * The bundle whose indexes are judged.
   *
   * @example `{ bundleDir: "docs/decisions", files: […] }`
   */
  bundle: CheckedBundle;

  /**
   * Find the index that lists a path, as `okf index` does.
   *
   * @example `(filePath) => "docs/decisions/index.md"`
   */
  findIndex: IndexLister;

  /** The kind of drift this rule reports. @example "missing" */
  kind: IndexDrift["kind"];
}): BundleHit[] {
  const { kind } = params;

  return judgeIndexes(params).flatMap(({ found, indexPath }) => {
    // Every index rule says so, since each alone would otherwise pass it.
    if (!found.isOk) {
      return [
        {
          line: 1,
          message: `can't judge ${indexPath} against its records, since okf index can't read it: it ${found.problem}`,
          path: indexPath,
        },
      ];
    }

    return found.drift
      .filter((drift) => drift.kind === kind)
      .map((drift) => describeDrift({ drift, indexPath }));
  });
}

/**
 * Judge each index in a bundle as the index rules do: where it differs from
 * what `okf index` would write, or why `okf index` can't read it.
 *
 * - `okf check --fix` reads it too, so it syncs the very index a finding
 *   judged.
 */
export function judgeIndexes(params: {
  /**
   * The bundle whose indexes are judged.
   *
   * @example `{ bundleDir: "docs/decisions", files: […] }`
   */
  bundle: CheckedBundle;

  /**
   * Find the index that lists a path, as `okf index` does.
   *
   * @example `(filePath) => "docs/decisions/index.md"`
   */
  findIndex: IndexLister;
}): {
  /**
   * Where the index differs from what `okf index` would write, or why it
   * can't be judged.
   *
   * @example `{ drift: [], isOk: true }`
   */
  found: ReturnType<typeof findIndexDrift>;

  /** The index's path from the repo root. @example "kb/index.md" */
  indexPath: string;
}[] {
  const { bundle, findIndex } = params;
  const records = bundle.files.flatMap((file) => readIndexRecord(file));

  return bundle.files
    .filter((file) => file.kind === "index")
    .map((index) => ({
      found: findIndexDrift({
        bundleDirs: [bundle.bundleDir],
        doesExist: index.doesExist,
        findIndex,
        indexPath: index.filePath,
        records,
        text: index.text,
      }),
      indexPath: index.filePath,
    }));
}

/**
 * Say how an index differs, on the record, since a change to the record is
 * what usually puts its line out of date, and `--changed` reports only on
 * the files a branch changed.
 */
function describeDrift(params: {
  /**
   * Where the index differs from its record.
   *
   * @example `{ kind: "stale", line: 7, recordPath: "kb/a.md" }`
   */
  drift: IndexDrift;

  /** The index's path from the repo root. @example "kb/index.md" */
  indexPath: string;
}): BundleHit {
  const { drift, indexPath } = params;
  const where = `its line in ${indexPath}:${String(drift.line)}`;
  const messages: Record<IndexDrift["kind"], string> = {
    missing: `no line in ${indexPath} links to this record; run okf index`,
    order: `${where} sorts before the line above it, but okf index sorts by title, ignoring case; run okf index`,
    stale: `${where} differs from the record's title or description; run okf index`,
  };

  return { line: 1, message: messages[drift.kind], path: drift.recordPath };
}

/**
 * Read a file as `okf index` lists it, or nothing for a file that isn't a
 * concept (§3.2), which `okf index` skips too.
 */
function readIndexRecord(file: CheckedFile): IndexRecord[] {
  const summary = isConceptFile(file)
    ? readRecordSummary({ text: file.text, verifiedBy: NO_SIGNER })
    : undefined;

  return summary === undefined
    ? []
    : [
        {
          description: summary.description,
          path: file.filePath,

          // The index rules judge record lines only, never the tag index.
          tags: [],
          title: summary.title,
        },
      ];
}
