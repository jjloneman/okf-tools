/*
 * The pure logic `okf index` runs on one `index.md`: it rewrites each list
 * line that links to a record from that record's frontmatter, and the tag
 * index between its markers, keeping everything else as written.
 *
 * - `index-read.ts` reads the body into pieces, and `index-write.ts` writes
 *   them back.
 *
 * - A record line is a top-level list item that opens with a link to a
 *   record: `- [Title](file.md) - description`.
 *
 * - Lines are rewritten in place, so a grouped index keeps each record under
 *   the heading it's already in; each run of record lines is sorted by title,
 *   ignoring case.
 *
 * - The frontmatter, such as a root index's `okf_version`, fenced code, and
 *   every line that isn't a record line are never touched.
 */

import path from "node:path";

import type { IndexLister } from "./index-nearest.ts";

import { findMarkedBlock } from "./agent-block.ts";
import { rememberProbes } from "./index-links.ts";
import { type BodyPiece, readPieces, type RecordItem } from "./index-read.ts";
import {
  addMissingRecords,
  compareRecords,
  isItemCurrent,
  TAG_INDEX_END,
  TAG_INDEX_START,
  writePieces,
} from "./index-write.ts";
import { maskFences } from "./markdown-code.ts";
import { findBodyStart } from "./markdown.ts";
import { findOwningBundle } from "./repo-paths.ts";

/** Where an index differs from what `okf index` would write. */
export type IndexDrift = {
  /**
   * How: a scoped record no line links to, a line whose title or
   * description differs from its record's, or a line out of order in its
   * run.
   *
   * @example "stale"
   */
  kind: "missing" | "order" | "stale";

  /**
   * The 1-based line in the index, or `undefined` for a missing record.
   *
   * @example 7
   */
  line: number | undefined;

  /**
   * The record's path from the repo root.
   *
   * @example "docs/decisions/a.md"
   */
  recordPath: string;
};

/** A record as an index lists it, read from its frontmatter. */
export type IndexRecord = {
  /**
   * Its `description`, or `undefined` when it has none.
   *
   * @example "Every export returns a fallback instead of throwing."
   */
  description: string | undefined;

  /**
   * Its path from the repo root, with `/` separators.
   *
   * @example "docs/decisions/package-promise.md"
   */
  path: string;

  /**
   * Its tags, each once.
   *
   * @example `["api", "cli"]`
   */
  tags: readonly string[];

  /**
   * Its `title`, or `undefined` when it has none.
   *
   * @example "What every export promises"
   */
  title: string | undefined;
};

/** An index's text after a sync, or why it can't be synced. */
export type IndexSync =
  | {
      /**
       * Whether it could be synced; `false` here.
       *
       * @example false
       */
      isOk: false;

      /**
       * Why not, worded to follow a subject such as "it", without the index's
       * path.
       *
       * @example "has a tag-index:start marker but no tag-index:end"
       */
      problem: string;
    }
  | {
      /**
       * Whether it could be synced; `true` here.
       *
       * @example true
       */
      isOk: true;

      /**
       * The synced text, the same as the input when it was already current.
       *
       * @example `"# Decisions\n\n- [A](a.md) - The first.\n"`
       */
      text: string;
    };

/** What `syncIndex` needs to rewrite one index. */
export type SyncIndexParams = {
  /**
   * The bundles' folders, from the repo root, so a link with a leading `/`
   * resolves from its index's bundle root (§6).
   *
   * @example ["docs/decisions"]
   */
  bundleDirs: readonly string[];

  /**
   * Whether a path from the repo root exists, so a line linking to a record
   * that's gone can be dropped.
   *
   * @example `(filePath) => existsSync(path.join(repoRoot, filePath))`
   */
  doesExist: (filePath: string) => boolean;

  /**
   * Find the index that lists a path, by the one rule in
   * `index-nearest.ts`: this index lists the records it finds this index
   * for, adds one no line links to yet, lists only those in its tag index,
   * and drops a gone line only for a path it lists.
   *
   * @example `buildIndexLister({ bundleDirs, excludeGlobs, indexPaths })`
   */
  findIndex: IndexLister;

  /**
   * The index's path from the repo root, with `/` separators.
   *
   * @example "docs/decisions/index.md"
   */
  indexPath: string;

  /**
   * Every record in the bundles, so a line linking to any of them is
   * rewritten, wherever it's listed.
   *
   * @example `[{ path: "docs/decisions/a.md", title: "A", … }]`
   */
  records: readonly IndexRecord[];

  /**
   * The index's text.
   *
   * @example `"---\nokf_version: \"0.2\"\n---\n\n# Decisions\n"`
   */
  text: string;
};

/**
 * Find where an index differs from what `syncIndex` would write: each
 * missing record, each stale line, and in each run the first line that
 * sorts before the line above it; or why it can't be synced.
 */
export function findIndexDrift(params: SyncIndexParams):
  | {
      /** Where the index differs from what a sync would write. @example `[]` */
      drift: IndexDrift[];

      /** Whether the index could be read; `true` here. @example true */
      isOk: true;
    }
  | {
      /** Whether the index could be read; `false` here. @example false */
      isOk: false;

      /**
       * Why it can't be synced, worded to follow a subject such as "it",
       * without the index's path.
       *
       * @example "has a tag-index:start marker but no tag-index:end"
       */
      problem: string;
    } {
  const read = readIndex(params);

  if (!read.isOk) {
    return read;
  }

  const { bodyStart, pieces } = read;
  const body = params.text.slice(bodyStart);
  const headLines = params.text.slice(0, bodyStart).split("\n").length - 1;
  const toLine = (offset: number): number =>
    headLines + body.slice(0, offset).split("\n").length;

  const drift = pieces.flatMap((piece) => {
    if (piece.kind !== "run") {
      return [];
    }

    /*
     * The line that sorts before the one above it is the one that moved, so
     * it's the one named; a missing record is reported as missing instead,
     * and a record linked twice ranks level, so it stays where it is.
     */
    let above: IndexRecord | undefined;
    let firstOut: RecordItem | undefined;

    for (const item of piece.items.filter(({ read }) => read !== undefined)) {
      if (
        firstOut === undefined &&
        above !== undefined &&
        compareRecords(above, item.record) > 0
      ) {
        firstOut = item;
      }

      above = item.record;
    }

    return piece.items.flatMap((item): IndexDrift[] => {
      const recordPath = item.record.path;

      const { read } = item;

      if (read === undefined) {
        return [{ kind: "missing", line: undefined, recordPath }];
      }

      const line = toLine(read.offset);

      // The same test `okf index` keeps a line by, so `--check` and the rule
      // agree on a wrapped line.
      return [
        ...(isItemCurrent({ ...item, read })
          ? []
          : [{ kind: "stale" as const, line, recordPath }]),
        ...(item === firstOut
          ? [{ kind: "order" as const, line, recordPath }]
          : []),
      ];
    });
  });

  return { drift, isOk: true };
}

/**
 * Rewrite one index from its records' frontmatter.
 *
 * - Each record line is rewritten from the record it links to: its title,
 *   escaped as link text, then the separator the line already uses, then the
 *   description on one line.
 *
 * - A line linking to a gone Markdown file that this index would list is
 *   dropped, since its record was removed: one `findIndex` finds this index
 *   for.
 *
 * - A scoped record no line links to joins the first run of record lines, or
 *   a new list under the first heading, or at the end with none.
 *
 * - The tag index, when both markers are there, lists each tag with the
 *   meaning already written beside it, then its records; malformed markers
 *   refuse the whole index.
 */
export function syncIndex(params: SyncIndexParams): IndexSync {
  const read = readIndex(params);

  if (!read.isOk) {
    return read;
  }

  const { bodyStart, lineBreak, pieces, scoped } = read;
  const { text } = params;
  const head = text.slice(0, bodyStart);
  const written = writePieces({ ...params, lineBreak, pieces, scoped });

  // A closing fence that ends the file needs a line break before a line.
  const joint = written !== "" && head.endsWith("---") ? lineBreak : "";

  return { isOk: true, text: `${head}${joint}${written}` };
}

/**
 * Read an index into pieces, with each scoped record no line links to
 * added, or say why it can't be synced.
 */
function readIndex(params: SyncIndexParams):
  | {
      /**
       * The index in the text where the body starts, after the frontmatter.
       *
       * @example 34
       */
      bodyStart: number;

      /** Whether the index could be read; `true` here. @example true */
      isOk: true;

      /**
       * The line break the index uses, so a line added matches.
       *
       * @example `"\n"`
       */
      lineBreak: string;

      /** The body's pieces, in order. @example `[]` */
      pieces: BodyPiece[];

      /**
       * The records this index lists, those `findIndex` finds it for.
       *
       * @example `[{ path: "docs/decisions/a.md", title: "A", … }]`
       */
      scoped: IndexRecord[];
    }
  | {
      /** Whether the index could be read; `false` here. @example false */
      isOk: false;

      /**
       * Why it can't be synced, worded to follow a subject such as "it",
       * without the index's path.
       *
       * @example "has a tag-index:start marker but no tag-index:end"
       */
      problem: string;
    } {
  const { indexPath, text } = params;
  const bodyStart = findBodyStart(text);
  const body = text.slice(bodyStart);
  const lineBreak = /^[^\n]*\r\n/u.test(text) ? "\r\n" : "\n";

  // Marker lines quoted in fenced code, such as a README's example, aren't
  // the tag index's own.
  const masked = maskFences(body);
  const region = findMarkedBlock({
    endMarker: TAG_INDEX_END,
    startMarker: TAG_INDEX_START,
    text: masked,
  });

  if (region.kind === "malformed") {
    return { isOk: false, problem: region.problem };
  }

  const isListedHere = (filePath: string): boolean =>
    params.findIndex(filePath) === indexPath;
  const scoped = params.records.filter((record) => isListedHere(record.path));
  const tagIndex = region.kind === "found" ? region : undefined;
  const { linked, pieces } = readPieces({
    ...params,
    body,
    bundleDir: findOwningBundle({
      bundleDirs: params.bundleDirs,
      filePath: indexPath,
    }),
    doesExist: rememberProbes(params.doesExist),
    indexDir: path.posix.dirname(indexPath),
    isListedHere,
    masked,
    region: tagIndex,
  });

  addMissingRecords({ ...params, lineBreak, linked, pieces, scoped });

  return { bodyStart, isOk: true, lineBreak, pieces, scoped };
}
