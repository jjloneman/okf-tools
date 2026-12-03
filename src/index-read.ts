/*
 * How `okf index` reads an index's body: into lines kept as written and runs
 * of record lines, each a top-level list item that opens with a link to a
 * record, with the lines indented under it.
 *
 * - The tag index is rewritten as it's read, with `index-write.ts`'s
 *   `writeTagIndex`, and kept as one piece written as is.
 */
import path from "node:path";

import type { IndexRecord } from "./index-sync.ts";
import type { BodyLine } from "./markdown.ts";

import { DEFAULT_STYLE, writeTagIndex } from "./index-write.ts";
import { hasScheme, splitLines } from "./markdown.ts";

/** A piece of the body: a line kept as is, or a run of record lines. */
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
       * Text written as is, such as the rewritten tag index.
       *
       * @example "raw"
       */
      kind: "raw";

      /**
       * The text.
       *
       * @example `"<!-- tag-index:start -->\n<!-- tag-index:end -->\n"`
       */
      text: string;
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

/** The file name of an index, which lists the records in its folder. */
export const INDEX_FILE = "index.md";

/**
 * A top-level list item opening with a link: its indent, marker, link text,
 * target, and the rest of the line.
 */
const ITEM_LINE =
  /^(?<indent> {0,3})(?<bullet>[*+-]) \[(?<label>(?:\\.|[^\\\]])*)\]\((?<target><[^<>\n]*>|[^\s()]+)\)(?<rest>.*)$/u;

/** Any list item, nested or numbered, opening with a link: its target. */
const LINKED_LINE =
  /^[\t ]*(?:[*+-]|\d{1,9}[.)])[\t ]+\[(?:\\.|[^\\\]])*\]\((?<target><[^<>\n]*>|[^\s()]+)\)/u;

/** A separator at the start of what follows the link, such as ` - `. */
const SEPARATOR = /^[\t ]+[:–—-][\t ]+|^:[\t ]+/u;

/**
 * List every path a list line links to, folded to lower case, outside fenced
 * code and the tag index: top-level or nested, bulleted or numbered.
 */
export function listLinkedKeys(params: {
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
   * The body with its fenced code blanked out, so nothing in it counts.
   *
   * @example "- [A](a.md)"
   */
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
}): Set<string> {
  const { doesExist, indexDir, masked, region } = params;
  const recordPaths = new Set(params.records.map((record) => record.path));
  const outside =
    region === undefined
      ? masked
      : `${masked.slice(0, region.start)}${masked.slice(region.end)}`;
  const keys = new Set<string>();

  for (const { content } of splitLines(outside)) {
    const target = LINKED_LINE.exec(content)?.groups?.target;
    const linkedPath =
      target === undefined ? undefined : resolveTarget({ indexDir, target });

    // A link to nothing on disk, in any case, lists no record: its line is
    // dropped as gone.
    if (
      linkedPath !== undefined &&
      (recordPaths.has(linkedPath) || doesExist(linkedPath))
    ) {
      keys.add(linkedPath.toLowerCase());
    }
  }

  return keys;
}

/**
 * Read the body into pieces: lines kept as written, runs of record lines,
 * and the tag index rewritten.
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

  /** The index's path from the repo root. @example "docs/decisions/index.md" */
  indexPath: string;
  /** The line break the index uses, so a line added matches. @example `"\n"` */
  lineBreak: string;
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

  /**
   * The records this index lists.
   *
   * @example `[{ path: "docs/decisions/a.md", title: "A", … }]`
   */
  scoped: readonly IndexRecord[];
}): BodyPiece[] {
  const { body, masked, region } = params;
  const byPath = new Map(params.records.map((record) => [record.path, record]));
  const pieces: BodyPiece[] = [];
  const queue = splitLines(body);
  let offset = 0;

  for (let line = queue.shift(); line !== undefined; line = queue.shift()) {
    const lineStart = offset;

    offset += line.content.length + line.ending.length;

    if (lineStart === region?.start) {
      const regionText = body.slice(region.start, region.end);
      const regionLines = splitLines(regionText);

      // This line opens the tag index; the rest of it is next in the queue.
      queue.splice(0, regionLines.length - 1);
      offset = region.end;
      pieces.push({
        kind: "raw",
        text: writeTagIndex({
          ...params,
          // The end marker's line break, or none when it ends the file.
          ending: /\r?\n$/u.exec(regionText)?.[0] ?? "",
          regionLines,
        }),
      });
      continue;
    }

    // Fenced code is written as is, so no heading in it takes a new list.
    // The fences were found once over every line, a child's included.
    const masking = masked.slice(lineStart, lineStart + line.content.length);

    if (masking !== line.content) {
      pieces.push({ kind: "raw", text: `${line.content}${line.ending}` });
      continue;
    }

    const item = readItem({ ...params, byPath, line });

    if (item === undefined) {
      pieces.push({ kind: "line", line });
      continue;
    }

    const children = takeChildren({ indent: item.indent, queue });

    for (const child of children) {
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

  // A run whose every line was dropped writes nothing, and keeps no ending.
  return pieces.filter((piece) => piece.kind !== "run" || piece.items.length);
}

/**
 * Whether this index is the nearest `index.md` to a linked path, the one that
 * would list a record there: the path is in its folder or one below, with no
 * `index.md` in a folder between.
 */
function isNearestIndex(params: {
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

  /** The linked path from the repo root. @example "docs/decisions/a.md" */
  linkedPath: string;
}): boolean {
  const { doesExist, indexDir, linkedPath } = params;

  if (indexDir !== "." && !linkedPath.startsWith(`${indexDir}/`)) {
    return false;
  }

  for (
    let folder = path.posix.dirname(linkedPath);
    folder !== indexDir;
    folder = path.posix.dirname(folder)
  ) {
    if (doesExist(path.posix.join(folder, INDEX_FILE))) {
      return false;
    }
  }

  return true;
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
  const { byPath, doesExist, indexDir, line } = params;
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

  // A record's name ends in `.md` exactly, so a gone `.MD` was never one.
  const isGone =
    record === undefined &&
    linkedPath.endsWith(".md") &&
    !doesExist(linkedPath) &&
    isNearestIndex({ doesExist, indexDir, linkedPath });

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
 * Resolve a link target to a path from the repo root, or `undefined` for one
 * that names no file in the repo: a URL, an absolute path, a bare fragment,
 * or one that climbs out of it.
 */
function resolveTarget(params: {
  /**
   * The index's folder from the repo root, `.` for the root.
   *
   * @example "docs/decisions"
   */
  indexDir: string;

  /**
   * The link target as written, which may be in angle brackets.
   *
   * @example "a.md"
   */
  target: string;
}): string | undefined {
  const { indexDir } = params;
  const target = params.target.replace(/^<(?<inner>.*)>$/u, "$<inner>");
  const filePart = target.replace(/[#?].*$/u, "");

  if (filePart === "" || filePart.startsWith("/") || hasScheme(filePart)) {
    return undefined;
  }

  let decoded: string;

  try {
    decoded = decodeURIComponent(filePart);
  } catch {
    decoded = filePart;
  }

  const resolved = path.posix.normalize(path.posix.join(indexDir, decoded));

  return resolved === ".." || resolved.startsWith("../") ? undefined : resolved;
}

/**
 * Take the lines indented under a record line off the queue: they belong to
 * it, and move with it when the run is sorted.
 */
function takeChildren(params: {
  /** The indent of the record line whose children are taken. @example "" */
  indent: string;

  /**
   * The body's remaining lines, which the children are taken from the front of.
   *
   * @example `[{ content: "  - A note.", ending: "\n" }]`
   */
  queue: BodyLine[];
}): BodyLine[] {
  const { indent, queue } = params;
  const children: BodyLine[] = [];

  for (let next = queue[0]; next !== undefined; next = queue[0]) {
    const { content } = next;

    if (
      content.trim() === "" ||
      content.length - content.trimStart().length <= indent.length
    ) {
      break;
    }

    children.push(next);
    queue.shift();
  }

  return children;
}
