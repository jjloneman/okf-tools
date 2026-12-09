/*
 * How `okf index` reads an index's body: into lines kept as written and runs
 * of record lines, each a top-level list item that opens with a link to a
 * record, with the lines indented under it.
 *
 * - The tag index is kept as one piece, its lines as written, which
 *   `index-write.ts` lists afresh, so reading imports nothing from writing.
 *
 * - The paths every list line links to are listed in the same pass, so each
 *   line is read once, and the lines are walked by index, never shifted off
 *   an array, so reading stays linear in the line count.
 */

import type { IndexRecord } from "./index-sync.ts";
import type { BodyLine, MaskedLine } from "./markdown.ts";

import { resolveTarget } from "./index-links.ts";
import { splitLines, splitMaskedLines } from "./markdown.ts";
import { isRecordFileName } from "./repo-paths.ts";

/**
 * A piece of the body: a line kept as is, text kept as is, the tag index, or
 * a run of record lines.
 */
export type BodyPiece =
  | {
      /**
       * A line kept as written.
       *
       * @example "line"
       */
      kind: "line";

      /**
       * The line.
       *
       * @example `{ content: "# Decisions", ending: "\n" }`
       */
      line: BodyLine;
    }
  | {
      /**
       * Text written as is, such as a line of fenced code.
       *
       * @example "raw"
       */
      kind: "raw";

      /**
       * The text.
       *
       * @example "~~~"
       */
      text: string;
    }
  | {
      /**
       * The line break after the end marker, or none when it ends the file.
       *
       * @example `"\n"`
       */
      ending: string;

      /**
       * The tag index, listed afresh when the body is written.
       *
       * @example "tag-index"
       */
      kind: "tag-index";

      /**
       * The tag index's lines as written, which hold each tag's meaning.
       *
       * @example `[{ content: "<!-- tag-index:start -->", ending: "\n" }, …]`
       */
      regionLines: BodyLine[];
    }
  | {
      /**
       * The line break after the run's last line, as written.
       *
       * @example `"\n"`
       */
      ending: string;

      /**
       * The record lines, sorted when the body is written.
       *
       * @example `[{ record: { path: "docs/decisions/a.md", … }, … }]`
       */
      items: RecordItem[];

      /**
       * Consecutive record lines.
       *
       * @example "run"
       */
      kind: "run";
    };

/** One record line, and the lines indented under it. */
export type RecordItem = {
  /**
   * The list marker.
   *
   * @example "-"
   */
  bullet: string;

  /**
   * The lines indented under it, kept as written.
   *
   * @example `[{ content: "  - A note.", ending: "\n" }]`
   */
  children: BodyLine[];

  /**
   * The spaces before the list marker.
   *
   * @example ""
   */
  indent: string;

  /**
   * The line as written, and where it starts in the body, or `undefined`
   * for a record a sync adds.
   *
   * @example `{ line: { content: "- [A](a.md)", ending: "\n" }, offset: 9 }`
   */
  read:
    | {
        /** The line as written. @example `{ content: "- [A](a.md)", … }` */
        line: BodyLine;

        /** Where the line starts in the body. @example 9 */
        offset: number;
      }
    | undefined;

  /**
   * The record it links to.
   *
   * @example `{ path: "docs/decisions/a.md", title: "A", … }`
   */
  record: IndexRecord;

  /**
   * What sits between the link and the description.
   *
   * @example " - "
   */
  separator: string;

  /**
   * The link's target, as written.
   *
   * @example "a.md"
   */
  target: string;
};

/** The named groups `ITEM_LINE` captures. */
type ItemGroups = {
  /**
   * The list marker.
   *
   * @example "-"
   */
  bullet: string;

  /**
   * The spaces before the list marker.
   *
   * @example ""
   */
  indent: string;

  /**
   * The link text, as written.
   *
   * @example "What every export promises"
   */
  label: string;

  /**
   * What follows the link.
   *
   * @example " - Every export returns a fallback."
   */
  rest: string;

  /**
   * The link's target, as written.
   *
   * @example "package-promise.md"
   */
  target: string;
};

/**
 * The default list marker and separator, for a record line with no
 * separator, or an index with no record line.
 */
export const DEFAULT_STYLE = {
  bullet: "-",
  indent: "",
  separator: " - ",
} as const;

/**
 * A top-level list item opening with a link: its indent, marker, link text,
 * target, and the rest of the line.
 */
const ITEM_LINE =
  /^(?<indent> {0,3})(?<bullet>[*+-]) \[(?<label>(?:\\.|[^\\\]])*)\]\((?<target><[^<>\n]*>|[^\s()]+)\)(?<rest>.*)$/u;

/** Any list item, nested or numbered, opening with a link: its target. */
const LINKED_LINE =
  /^[\t ]*(?:[*+-]|\d{1,9}[.)])[\t ]+\[(?:\\.|[^\\\]])*\]\((?<target><[^<>\n]*>|[^\s()]+)\)/u;

/**
 * Find where a list line's first link target starts in the line, as a record
 * line's target is read, or `undefined` for a line that isn't one.
 */
export function findLinkedTarget(content: string): number | undefined {
  return LINKED_TARGET.exec(content)?.indices?.groups?.target?.[0];
}

/** `LINKED_LINE` with where each group starts and ends. */
const LINKED_TARGET = new RegExp(LINKED_LINE, "du");

/** A separator at the start of what follows the link, such as ` - `. */
const SEPARATOR = /^[\t ]+[:–—-][\t ]+|^:[\t ]+/u;

/**
 * Read the body into pieces: lines kept as written, runs of record lines,
 * and the tag index's lines, and list every path a list line links to, in
 * the same pass over its lines.
 */
export function readPieces(params: {
  /** The index's body, after its frontmatter. @example `"# Decisions\n"` */
  body: string;

  /**
   * Whether a path from the repo root exists on disk.
   *
   * @example `(filePath) => existsSync(path.join(repoRoot, filePath))`
   */
  doesExist: (filePath: string) => boolean;

  /**
   * The index's folder from the repo root, `.` for the root.
   *
   * @example "docs/decisions"
   */
  indexDir: string;

  /**
   * Whether this index is the one that lists a path from the repo root, so
   * a line linking to a gone one is dropped.
   *
   * @example `(filePath) => findIndex(filePath) === indexPath`
   */
  isListedHere: (filePath: string) => boolean;

  /** The body with its fenced code blanked out. @example "- [A](a.md)" */
  masked: string;

  /**
   * Every record in the bundles.
   *
   * @example `[{ path: "docs/decisions/a.md", title: "A", … }]`
   */
  records: readonly IndexRecord[];

  /** The tag index's place, when the body has one. @example `undefined` */
  region:
    | {
        /** The index in the body just past the tag index. @example 120 */
        end: number;

        /** The index in the body where the tag index starts. @example 80 */
        start: number;
      }
    | undefined;
}): {
  /**
   * Every path a list line links to, folded to lower case, outside fenced
   * code and the tag index: top-level or nested, bulleted or numbered.
   *
   * @example `new Set(["docs/decisions/a.md"])`
   */
  linked: Set<string>;

  /** The body's pieces, in order. @example `[]` */
  pieces: BodyPiece[];
} {
  const { body, masked, region } = params;
  const byPath = new Map(params.records.map((record) => [record.path, record]));
  const linked = new Set<string>();
  const lines = splitMaskedLines({ body, masked });
  const pieces: BodyPiece[] = [];
  let next = 0;
  let offset = 0;

  /** Add the path a line links to, when it links to one. */
  function addLinkedKey(line: MaskedLine): void {
    const key = readLinkedKey({ ...params, byPath, masked: line.masked });

    if (key !== undefined) {
      linked.add(key);
    }
  }

  for (let line = lines[next]; line !== undefined; line = lines[next]) {
    const lineStart = offset;

    next += 1;
    offset += line.content.length + line.ending.length;

    // The tag index opens on this line, after a byte order mark when one
    // opens the body, since the marker is found past it.
    if (
      region !== undefined &&
      region.start >= lineStart &&
      region.start < offset
    ) {
      const regionText = body.slice(region.start, region.end);
      const regionLines = splitLines(regionText);

      if (region.start > lineStart) {
        pieces.push({ kind: "raw", text: body.slice(lineStart, region.start) });
      }

      // The rest of the tag index's lines come next, and its links are its
      // own, so none of them is read.
      next += regionLines.length - 1;
      offset = region.end;
      pieces.push({
        ending: /\r?\n$/u.exec(regionText)?.[0] ?? "",
        kind: "tag-index",
        regionLines,
      });
      continue;
    }

    addLinkedKey(line);

    // Fenced code is written as is, so no heading in it takes a new list.
    // The fences were found once over every line, a child's included.
    if (line.masked !== line.content) {
      pieces.push({ kind: "raw", text: `${line.content}${line.ending}` });
      continue;
    }

    const item = readItem({ ...params, byPath, line });

    if (item === undefined) {
      pieces.push({ kind: "line", line });
      continue;
    }

    const children = takeChildren({ indent: item.indent, lines, start: next });

    next += children.length;

    for (const child of children) {
      addLinkedKey(child);
      offset += child.content.length + child.ending.length;
    }

    // A gone record's line goes, but what's written under it is the
    // person's own, so a line with any is kept as it is.
    if (item.record === undefined && children.length > 0) {
      pieces.push(
        { kind: "line", line },
        ...children.map((child) => ({ kind: "line" as const, line: child }))
      );
      continue;
    }

    const last = pieces.at(-1);
    const run: Extract<
      BodyPiece,
      {
        /** Marks the piece as a run of record lines. @example "run" */
        kind: "run";
      }
    > = last?.kind === "run" ? last : { ending: "", items: [], kind: "run" };

    if (run !== last) {
      pieces.push(run);
    }

    run.ending = (children.at(-1) ?? line).ending;

    if (item.record !== undefined) {
      run.items.push({
        ...item,
        children,
        read: { line, offset: lineStart },
        record: item.record,
      });
    }
  }

  return {
    linked,

    // A run whose every line was dropped writes nothing, and keeps no ending.
    pieces: pieces.filter(
      (piece) => piece.kind !== "run" || piece.items.length
    ),
  };
}

/**
 * Read a line as a record line: a top-level list item opening with a link to
 * a record, or to a gone Markdown file this index would list.
 *
 * @returns the item, with no record for a gone one, or `undefined` for any
 * other line.
 */
function readItem(params: {
  /**
   * Every record in the bundles, by its path.
   *
   * @example `new Map([["docs/decisions/a.md", { … }]])`
   */
  byPath: ReadonlyMap<string, IndexRecord>;

  /**
   * Whether a path from the repo root exists on disk.
   *
   * @example `(filePath) => existsSync(path.join(repoRoot, filePath))`
   */
  doesExist: (filePath: string) => boolean;

  /**
   * The index's folder from the repo root, `.` for the root.
   *
   * @example "docs/decisions"
   */
  indexDir: string;

  /**
   * Whether this index is the one that lists a path from the repo root.
   *
   * @example `(filePath) => findIndex(filePath) === indexPath`
   */
  isListedHere: (filePath: string) => boolean;

  /** The line to read. @example `{ content: "- [A](a.md)", ending: "\n" }` */
  line: BodyLine;
}):
  | ({
      /**
       * The record the line links to, or `undefined` for one that's gone.
       *
       * @example `undefined`
       */
      record: IndexRecord | undefined;
    } & Omit<RecordItem, "children" | "read" | "record">)
  | undefined {
  const { byPath, doesExist, indexDir, isListedHere, line } = params;
  const groups = ITEM_LINE.exec(line.content)?.groups;

  if (groups === undefined) {
    return undefined;
  }

  // Every group is in the pattern, so a match has each one.
  const { bullet, indent, rest, target } = groups as ItemGroups;
  const linkedPath = resolveTarget({ indexDir, target });

  if (linkedPath === undefined) {
    return undefined;
  }

  const record = byPath.get(linkedPath);

  // A record's name ends in `.md` exactly, so a gone `.MD` was never one,
  // and neither was a gone `index.md` or `log.md`.
  const isGone =
    record === undefined &&
    isRecordFileName(linkedPath) &&
    !doesExist(linkedPath) &&
    isListedHere(linkedPath);

  if (record === undefined && !isGone) {
    return undefined;
  }

  return {
    bullet,
    indent,
    record,
    separator: SEPARATOR.exec(rest)?.[0] ?? DEFAULT_STYLE.separator,
    target,
  };
}

/**
 * Read the path a list line links to, folded to lower case, or `undefined`
 * for a line that links to nothing in the bundles or on disk.
 */
function readLinkedKey(params: {
  /**
   * Every record in the bundles, by its path.
   *
   * @example `new Map([["docs/decisions/a.md", { … }]])`
   */
  byPath: ReadonlyMap<string, IndexRecord>;

  /**
   * Whether a path from the repo root exists on disk.
   *
   * @example `(filePath) => existsSync(path.join(repoRoot, filePath))`
   */
  doesExist: (filePath: string) => boolean;

  /**
   * The index's folder from the repo root, `.` for the root.
   *
   * @example "docs/decisions"
   */
  indexDir: string;

  /**
   * The line with its fenced code blanked out, so nothing in it counts.
   *
   * @example "- [A](a.md)"
   */
  masked: string;
}): string | undefined {
  const { byPath, doesExist, indexDir, masked } = params;
  const target = LINKED_LINE.exec(masked)?.groups?.target;
  const linkedPath =
    target === undefined ? undefined : resolveTarget({ indexDir, target });

  // A link to nothing on disk, in any case, lists no record, whether its
  // line is dropped as gone or kept for a nearer index.
  return linkedPath !== undefined &&
    (byPath.has(linkedPath) || doesExist(linkedPath))
    ? linkedPath.toLowerCase()
    : undefined;
}

/**
 * Take the lines indented under a record line: they belong to it, and move
 * with it when the run is sorted.
 */
function takeChildren(params: {
  /** The indent of the record line whose children are taken. @example "" */
  indent: string;

  /**
   * The body's lines.
   *
   * @example `[{ content: "  - A note.", ending: "\n", … }]`
   */
  lines: readonly MaskedLine[];

  /** The index of the line after the record line. @example 1 */
  start: number;
}): MaskedLine[] {
  const { indent, lines, start } = params;
  const children: MaskedLine[] = [];

  for (
    let next = lines[start];
    next !== undefined;
    next = lines[start + children.length]
  ) {
    const { content } = next;

    if (
      content.trim() === "" ||
      content.length - content.trimStart().length <= indent.length
    ) {
      break;
    }

    children.push(next);
  }

  return children;
}
