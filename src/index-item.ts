/*
 * How `okf index` reads one record line of an index: a top-level list item
 * that opens with a link to a record, the lines a formatter wrapped it onto,
 * and the lines indented under it.
 *
 * - `takeItemLines` and `joinItemLines` read a tag index's tag line and its
 *   wrap too, for `index-write.ts`, so both kinds of line wrap alike.
 */

import type { RecordItem } from "./index-read.ts";
import type { IndexRecord } from "./index-sync.ts";

import { toPathKey } from "./git.ts";
import { resolveTarget } from "./index-links.ts";
import {
  type BodyLine,
  decodePath,
  encodePath,
  type MaskedLine,
  splitSuffix,
} from "./markdown.ts";
import { isRecordFileName } from "./repo-paths.ts";

/** The bundles' records, by path as spelled and by `toPathKey`. */
export type RecordLookup = {
  /**
   * Every record, by its path's `toPathKey`.
   *
   * @example `new Map([["docs/decisions/café.md", { … }]])`
   */
  byKey: ReadonlyMap<string, IndexRecord>;

  /**
   * Every record, by its path.
   *
   * @example `new Map([["docs/decisions/a.md", { … }]])`
   */
  byPath: ReadonlyMap<string, IndexRecord>;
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
const ITEM_LINE = new RegExp(
  String.raw`^(?<indent> {0,3})(?<bullet>[*+-]) ` +
    String.raw`\[(?<label>(?:\\.|[^\\\]])*)\]` +
    String.raw`\((?<target><[^<>\n]*>|[^\s()]+)\)(?<rest>.*)$`,
  "u"
);

/**
 * The path segments that name no file or folder of their own: an empty one,
 * as a leading `/` leaves, `.` and `..`.
 */
const NOT_NAMES: ReadonlySet<string> = new Set(["", ".", ".."]);

/** A separator at the start of what follows the link, such as ` - `. */
const SEPARATOR = /^[\t ]+[:–—-][\t ]+|^:[\t ]+/u;

/**
 * What a `#fragment` or `?query` can't hold outside `<…>` without ending or
 * breaking the link: whitespace, quotes, brackets and backslashes.
 */
const UNSAFE_SUFFIX = /[\s"()<>[\\\]`]/u;

/**
 * A line that opens a block of its own, so a wrapped record line never
 * continues onto it: a list item, a heading, a block quote, or an HTML
 * comment, each of which ends a paragraph in Markdown.
 *
 * - Prettier never wraps a line so it opens with a list marker, a heading's
 *   `#` or a `>`, so none of those is a wrap.
 *
 * - It does wrap before any other `<`, such as inline HTML or an autolink,
 *   and before a `|`, which can't end a paragraph, so those are wraps.
 */
const BLOCK_START =
  /^[\t ]*(?:(?:[*+-]|\d{1,9}[.)])(?:[\t ]|$)|#{1,6}(?:[\t ]|$)|>|<!--)/u;

/**
 * Whether a link's path names a file: spelled as the file's path, or by
 * `toPathKey` where the disk finds the link's own spelling as the file.
 *
 * - §6 says nothing of Unicode forms, so another form names the file only
 *   where the disk resolves it to that file, as macOS does; a disk that
 *   keeps both forms apart, as Linux does, has no such file, or another one.
 */
export function doesNamePath(params: {
  /**
   * Whether the disk finds a path from the repo root, spelled as given, as
   * the file: `okf index` asks only that it's on disk, and `okf mv` that
   * it's the moved record's own file.
   *
   * @example `(filePath) => existsSync(path.join(repoRoot, filePath))`
   */
  doesFind: (filePath: string) => boolean;

  /** The file's path from the repo root. @example "docs/café.md" */
  filePath: string;

  /** The path the link names, from the repo root. @example "docs/a.md" */
  linkedPath: string;
}): boolean {
  const { doesFind, filePath, linkedPath } = params;

  return (
    linkedPath === filePath ||
    (toPathKey(linkedPath) === toPathKey(filePath) && doesFind(linkedPath))
  );
}

/**
 * Join a record line and the lines it wraps onto as one line, each wrap a
 * single space, so a wrapped line reads as the line it would be unwrapped.
 */
export function joinItemLines(params: {
  /**
   * The lines it wraps onto.
   *
   * @example `[{ content: "  onto a second line.", ending: "\n" }]`
   */
  continuation: readonly BodyLine[];

  /** The record line. @example `{ content: "- [A](a.md) - Wraps", … }` */
  line: BodyLine;
}): string {
  return params.continuation.reduce(
    (text, { content }) => `${text.trimEnd()} ${content.trim()}`,
    params.line.content
  );
}

/**
 * Index the bundles' records by path as spelled and by `toPathKey`.
 *
 * @param records - The records, each with its path from the repo root.
 */
export function lookUpRecords(records: readonly IndexRecord[]): RecordLookup {
  return {
    byKey: new Map(records.map((record) => [toPathKey(record.path), record])),
    byPath: new Map(records.map((record) => [record.path, record])),
  };
}

/**
 * Read a line as a record line: a top-level list item opening with a link to
 * a record, or to a gone Markdown file this index would list.
 *
 * @returns the item, with no record for a gone one, or `undefined` for any
 * other line.
 */
export function readItem(params: {
  /**
   * The index's bundle from the repo root, which a link with a leading `/`
   * resolves from, or `undefined` outside any bundle.
   *
   * @example "docs/decisions"
   */
  bundleDir: string | undefined;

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

  /** The bundles' records. @example `lookUpRecords(records)` */
  lookup: RecordLookup;
}):
  | ({
      /**
       * The record the line links to, or `undefined` for one that's gone.
       *
       * @example `undefined`
       */
      record: IndexRecord | undefined;

      /**
       * What follows the link on the line.
       *
       * @example " - Every export returns a fallback."
       */
      rest: string;
    } & Omit<
      RecordItem,
      "children" | "continuation" | "read" | "record" | "separator"
    >)
  | undefined {
  const { bundleDir, doesExist, indexDir, isListedHere, line, lookup } = params;
  const groups = ITEM_LINE.exec(line.content)?.groups;

  if (groups === undefined) {
    return undefined;
  }

  // Every group is in the pattern, so a match has each one.
  const { bullet, indent, rest, target } = groups as ItemGroups;
  const linkedPath = resolveTarget({ bundleDir, indexDir, target });

  if (linkedPath === undefined) {
    return undefined;
  }

  const record = findRecord({ doesExist, linkedPath, lookup });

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

  // A link in another Unicode form takes the record's own spelling, so the
  // line reads alike on a disk that keeps both forms apart.
  return {
    bullet,
    indent,
    record,
    rest,
    target:
      record === undefined || record.path === linkedPath
        ? toBareTarget(target)
        : respellTarget({ recordPath: record.path, target }),
  };
}

/**
 * Read a record line's separator from the line as it would be unwrapped,
 * since a formatter may wrap it right after the separator, or the default.
 */
export function readSeparator(params: {
  /**
   * The lines it wraps onto.
   *
   * @example `[{ content: "  The first.", ending: "\n" }]`
   */
  continuation: readonly BodyLine[];

  /** The record line. @example `{ content: "- [A](a.md) —", … }` */
  line: BodyLine;

  /** What follows the link on the line. @example " —" */
  rest: string;
}): string {
  const { line, rest } = params;
  const text = joinItemLines(params);
  const unwrapped = text.slice(line.content.length - rest.length);

  return SEPARATOR.exec(unwrapped)?.[0] ?? DEFAULT_STYLE.separator;
}

/**
 * Take the lines indented under a record line, which belong to it and move
 * with it when the run is sorted: first the lines it wraps onto, then the
 * rest, from the first that opens a block of its own, such as fenced code.
 */
export function takeItemLines(params: {
  /** The indent of the record line whose lines are taken. @example "" */
  indent: string;

  /**
   * The body's lines.
   *
   * @example `[{ content: "  - A note.", ending: "\n", … }]`
   */
  lines: readonly MaskedLine[];

  /** The index of the line after the record line. @example 1 */
  start: number;
}): {
  /**
   * The lines under it after the lines it wraps onto.
   *
   * @example `[{ content: "  - A note.", ending: "\n", … }]`
   */
  children: MaskedLine[];

  /**
   * The lines it wraps onto.
   *
   * @example `[{ content: "  onto a second line.", ending: "\n", … }]`
   */
  continuation: MaskedLine[];
} {
  const indented = takeChildren(params);
  const wrapEnd = indented.findIndex(
    (child) => child.masked !== child.content || BLOCK_START.test(child.content)
  );
  const continuation = indented.slice(0, wrapEnd < 0 ? undefined : wrapEnd);

  return { children: indented.slice(continuation.length), continuation };
}

/**
 * Write a target in `<…>` bare, percent-encoded as `okf index` writes one
 * (§6), keeping its `#fragment` or `?query`, so a line written in `<…>`
 * reads as stale; a bare target, or one whose fragment holds a character a
 * bare target can't, such as a space or `)`, stays as written.
 *
 * @param target - The link target as written.
 */
export function toBareTarget(target: string): string {
  const { suffix, value } = splitSuffix(target.replace(/^<|>$/gu, ""));

  return !target.startsWith("<") || UNSAFE_SUFFIX.test(suffix)
    ? target
    : `${encodePath({ value: decodePath(value) })}${suffix}`;
}

/**
 * Find the record a link names: by its path as spelled, or else by
 * `toPathKey`, but only where the disk finds the link's own spelling, as
 * `doesNamePath` reads it.
 */
function findRecord(params: {
  /**
   * Whether a path from the repo root exists on disk.
   *
   * @example `(filePath) => existsSync(path.join(repoRoot, filePath))`
   */
  doesExist: (filePath: string) => boolean;

  /** The path the link names, from the repo root. @example "docs/a.md" */
  linkedPath: string;

  /** The bundles' records. @example `lookUpRecords(records)` */
  lookup: RecordLookup;
}): IndexRecord | undefined {
  const { doesExist, linkedPath, lookup } = params;
  const record =
    lookup.byPath.get(linkedPath) ?? lookup.byKey.get(toPathKey(linkedPath));

  return record !== undefined &&
    doesNamePath({ doesFind: doesExist, filePath: record.path, linkedPath })
    ? record
    : undefined;
}

/**
 * Write a target in its record's own spelling, as `toBareTarget` would
 * write it: each name after the last `.`, `..` or empty one takes the
 * record's name in its place, so a leading `/` or `./`, and a `#fragment`
 * or `?query`, stay as written.
 */
function respellTarget(params: {
  /** The record's path from the repo root. @example "docs/decisions/a.md" */
  recordPath: string;

  /** The link target as written. @example "a.md#top" */
  target: string;
}): string {
  const { recordPath, target } = params;
  const { suffix, value } = splitSuffix(target.replace(/^<|>$/gu, ""));
  const names = decodePath(value).split("/");
  const start = names.reduce(
    (after, name, index) => (NOT_NAMES.has(name) ? index + 1 : after),
    0
  );
  const recordNames = recordPath.split("/");
  const respelled = [
    ...names.slice(0, start),
    ...recordNames.slice(recordNames.length - (names.length - start)),
  ].join("/");

  return toBareTarget(
    `<${encodePath({ isAngled: true, value: respelled })}${suffix}>`
  );
}

/** Take every line indented under a record line. */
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
