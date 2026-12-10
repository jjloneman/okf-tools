/*
 * How `okf index` writes an index back: each run of record lines sorted and
 * rewritten from its records' frontmatter, each missing record added, and
 * the tag index listed afresh.
 */
import path from "node:path";

import type { BodyPiece, RecordItem } from "./index-read.ts";
import type { IndexRecord } from "./index-sync.ts";
import type { MaskedLine } from "./markdown.ts";

import { DEFAULT_STYLE, joinItemLines, takeItemLines } from "./index-item.ts";

/** A tag the tag index lists, as written there. */
type WrittenTag = {
  /**
   * The lines it's written on, the lines it wraps onto included.
   *
   * @example ["- `cli` — Commands that run", "  in a terminal."]
   */
  lines: readonly string[];

  /**
   * The tag's meaning, when one is written beside it.
   *
   * @example "Commands that run in a terminal."
   */
  meaning: string | undefined;

  /**
   * Its lines joined as the one line they'd be unwrapped.
   *
   * @example "- `cli` — Commands that run in a terminal."
   */
  text: string;
};

/** An ATX heading, which a first list of records is added under. */
const HEADING_LINE = /^ {0,3}#{1,6}(?:[\t ]|$)/u;

/** The line that closes the tag index. */
export const TAG_INDEX_END = "<!-- tag-index:end -->";

/** The line that opens the tag index. */
export const TAG_INDEX_START = "<!-- tag-index:start -->";

/** What a tag with no records lists, so the tag stays in the vocabulary. */
const NO_RECORDS = "_No records yet._";

/** How a tag-index line opens, which `TAG_LINE` requires too. */
const TAG_START = /^[*+-] `/u;

/** A tag-index line: the tag in backticks, then its meaning. */
const TAG_LINE =
  /^[*+-] `(?<tag>[^`]+)`(?:[\t ]+[–—-][\t ]+(?<meaning>.*\S))?[\t ]*$/u;

/**
 * Add each scoped record no line links to: to the first run, or as a new run
 * under the first heading, or at the end of the body with none.
 *
 * - Any list line linking to it counts, nested, numbered, or spelled in
 *   another case as a case-insensitive disk takes it, so no record is listed
 *   twice.
 */
export function addMissingRecords(params: {
  /** The index's path from the repo root. @example "docs/decisions/index.md" */
  indexPath: string;

  /** The line break the index uses, so a line added matches. @example `"\n"` */
  lineBreak: string;

  /**
   * The paths a list line already links to, folded to lower case.
   *
   * @example `new Set(["docs/decisions/a.md"])`
   */
  linked: ReadonlySet<string>;

  /**
   * The body's pieces, which the missing records are added to.
   *
   * @example `[]`
   */
  pieces: BodyPiece[];

  /**
   * The records this index lists.
   *
   * @example `[{ path: "docs/decisions/a.md", title: "A", … }]`
   */
  scoped: readonly IndexRecord[];
}): void {
  const { indexPath, lineBreak, linked, pieces, scoped } = params;
  const runs = pieces.filter((piece) => piece.kind === "run");
  const missing = scoped.filter(
    (record) => !linked.has(record.path.toLowerCase())
  );

  if (missing.length === 0) {
    return;
  }

  const style = runs[0]?.items[0] ?? DEFAULT_STYLE;
  const items = missing.map((record) => ({
    bullet: style.bullet,
    children: [],
    continuation: [],
    indent: style.indent,
    read: undefined,
    record,
    separator: style.separator,
    target: toTarget({ indexPath, recordPath: record.path }),
  }));

  const [firstRun] = runs;

  if (firstRun !== undefined) {
    firstRun.items.push(...items);

    return;
  }

  const run: BodyPiece = { ending: lineBreak, items, kind: "run" };
  const blank: BodyPiece = {
    kind: "line",
    line: { content: "", ending: lineBreak },
  };
  const heading = pieces.findIndex(
    (piece) => piece.kind === "line" && HEADING_LINE.test(piece.line.content)
  );

  if (heading !== -1) {
    const next = pieces[heading + 1];
    const isNextBlank = next?.kind === "line" && next.line.content === "";
    const isLast = next === undefined;

    pieces.splice(
      heading + 1,
      0,
      blank,
      run,
      ...(isNextBlank || isLast ? [] : [blank])
    );

    endWithLineBreak({ lineBreak, piece: pieces[heading] });

    return;
  }

  const last = pieces.at(-1);

  if (last !== undefined) {
    endWithLineBreak({ lineBreak, piece: last });

    if (!(last.kind === "line" && last.line.content === "")) {
      pieces.push(blank);
    }
  }

  pieces.push(run);
}

/** Order two records by title, ignoring case, then by path. */
export function compareRecords(left: IndexRecord, right: IndexRecord): number {
  const leftLabel = readLabel(left).toLowerCase();
  const rightLabel = readLabel(right).toLowerCase();

  if (leftLabel !== rightLabel) {
    return leftLabel < rightLabel ? -1 : 1;
  }

  if (left.path === right.path) {
    return 0;
  }

  return left.path < right.path ? -1 : 1;
}

/**
 * Whether a record line, joined with the lines it wraps onto, already says
 * what `okf index` would write, so it's kept as written, wrap and all, and a
 * formatter's wrapping, such as Prettier's, never reads as stale.
 *
 * - The line alone never counts when it wraps onto more, so a wrap an older
 *   `okf index` left under a line it rewrote is stale, and goes.
 */
export function isItemCurrent(
  item: {
    /**
     * The line as written, and where it starts in the body.
     *
     * @example `{ line: { content: "- [A](a.md)", … }, offset: 9 }`
     */
    read: NonNullable<RecordItem["read"]>;
  } & RecordItem
): boolean {
  const { continuation, read } = item;

  return (
    writeItemLine(item) === joinItemLines({ continuation, line: read.line })
  );
}

/** Write a record's line from its frontmatter, in the line's own style. */
export function writeItemLine(item: RecordItem): string {
  const { bullet, indent, record, separator, target } = item;
  const description = record.description?.replaceAll(/\s+/gu, " ").trim();
  const link = `${indent}${bullet} [${escapeLabel(readLabel(record))}](${target})`;

  return description === undefined || description === ""
    ? link
    : `${link}${separator}${description}`;
}

/**
 * Write the body back: each run sorted and rewritten, the tag index listed
 * afresh, and every other piece as it was.
 */
export function writePieces(params: {
  /** The index's path from the repo root. @example "docs/decisions/index.md" */
  indexPath: string;

  /** The line break the index uses, so a line added matches. @example `"\n"` */
  lineBreak: string;

  /** The body's pieces, in order. @example `[]` */
  pieces: readonly BodyPiece[];

  /**
   * The records this index lists, which the tag index links to.
   *
   * @example `[{ path: "docs/decisions/a.md", title: "A", … }]`
   */
  scoped: readonly IndexRecord[];
}): string {
  const { lineBreak, pieces } = params;

  return pieces
    .map((piece) => {
      if (piece.kind === "line") {
        return `${piece.line.content}${piece.line.ending}`;
      }

      if (piece.kind === "raw") {
        return piece.text;
      }

      if (piece.kind === "tag-index") {
        const { ending, regionLines } = piece;

        return writeTagIndex({ ...params, ending, regionLines });
      }

      const lines = sortRecords({
        items: piece.items,
        toRecord: (item) => item.record,
      }).flatMap((item) => [
        ...writeItemLines(item),
        ...item.children.map((child) => child.content),
      ]);

      return `${lines.join(lineBreak)}${piece.ending}`;
    })
    .join("");
}

/**
 * Write the tag index: each tag, sorted, with the meaning already written
 * beside it, then a link to each scoped record that carries it.
 *
 * - A tag the index already lists stays, with a placeholder line, once no
 *   record carries it, so the vocabulary never loses a tag silently.
 *
 * - A tag's line already written as it would be, unwrapped, stays as
 *   written, with the lines it wraps onto, so a formatter's wrap is kept;
 *   any other is written on one line, for the formatter to wrap again.
 */
export function writeTagIndex(params: {
  /**
   * The line ending after the tag index's last line, as written.
   *
   * @example `"\n"`
   */
  ending: string;

  /** The index's path from the repo root. @example "docs/decisions/index.md" */
  indexPath: string;

  /** The line break the index uses, so a line added matches. @example `"\n"` */
  lineBreak: string;

  /**
   * The lines of the tag index as written, which hold each tag's meaning,
   * each beside the same line with its fenced code blanked out.
   *
   * @example `[{ content: "<!-- tag-index:start -->", ending: "\n", … }]`
   */
  regionLines: readonly MaskedLine[];

  /**
   * The records this index lists.
   *
   * @example `[{ path: "docs/decisions/a.md", title: "A", … }]`
   */
  scoped: readonly IndexRecord[];
}): string {
  const { ending, indexPath, lineBreak, regionLines, scoped } = params;
  const written = readTags(regionLines);
  const tags = new Set([
    ...written.keys(),
    ...scoped.flatMap((record) => record.tags),
  ]);

  const lines = [...tags]
    .sort((left, right) => (left < right ? -1 : 1))
    .flatMap((tag) => {
      const asWritten = written.get(tag);
      const { meaning } = asWritten ?? { meaning: undefined };
      const line = `- \`${tag}\`${meaning === undefined ? "" : ` — ${meaning}`}`;
      const records = sortRecords({
        items: scoped.filter((record) => record.tags.includes(tag)),
        toRecord: (record) => record,
      });

      return [
        ...(asWritten?.text === line ? asWritten.lines : [line]),
        ...(records.length === 0
          ? [`  - ${NO_RECORDS}`]
          : records.map(
              (record) =>
                `  - [${escapeLabel(readLabel(record))}](${toTarget({ indexPath, recordPath: record.path })})`
            )),
      ];
    });

  const inner = lines.length === 0 ? [] : ["", ...lines, ""];

  return `${[TAG_INDEX_START, ...inner, TAG_INDEX_END].join(lineBreak)}${ending}`;
}

/** Give a line that ends the file a line break, so a line can follow it. */
function endWithLineBreak(params: {
  /** The line break the index uses, so a line added matches. @example `"\n"` */
  lineBreak: string;

  /**
   * The piece the new records follow, when there is one.
   *
   * @example `{ kind: "line", line: { content: "# A", ending: "" } }`
   */
  piece: BodyPiece | undefined;
}): void {
  const { lineBreak, piece } = params;

  /*
   * Only a line's ending is added here: a run, had there been one, took the
   * new records instead, and other text, the tag index included, is kept as
   * written.
   */
  if (piece?.kind === "line" && piece.line.ending === "") {
    piece.line.ending = lineBreak;
  }
}

/** Escape link text, so `[`, `]`, and `\` in a title can't end the link. */
function escapeLabel(title: string): string {
  return title.replaceAll(/[[\\\]]/gu, String.raw`\$&`);
}

/** The text a record is listed and sorted by: its title, or its file name. */
function readLabel(record: IndexRecord): string {
  // A title written over lines, such as a block scalar, must stay one line.
  return (record.title ?? path.posix.basename(record.path, ".md"))
    .replaceAll(/\s+/gu, " ")
    .trim();
}

/**
 * Read each tag the tag index lists, with its meaning, from its line and the
 * lines it wraps onto; a later line for the same tag wins.
 *
 * - A line that reads as a tag only alone, such as a tag with no meaning
 *   above a note indented under it, is read alone, so its tag is kept.
 */
function readTags(regionLines: readonly MaskedLine[]): Map<string, WrittenTag> {
  const tags = new Map<string, WrittenTag>();

  for (const [index, line] of regionLines.entries()) {
    // A line indented under a tag, such as a record's link, can't open a
    // tag line, so its own lines are never walked, which keeps this linear.
    if (!TAG_START.test(line.content)) {
      continue;
    }

    const { continuation } = takeItemLines({
      indent: "",
      lines: regionLines,
      start: index + 1,
    });
    const joined = joinItemLines({ continuation, line });
    const joinedGroups = TAG_LINE.exec(joined)?.groups;
    const isJoined = joinedGroups !== undefined;
    const groups = joinedGroups ?? TAG_LINE.exec(line.content)?.groups;

    if (groups !== undefined) {
      // The tag is always captured; the meaning only when it's written.
      const { meaning, tag } = groups as {
        /**
         * The tag's meaning, when one is written beside it.
         *
         * @example "The API."
         */
        meaning: string | undefined;

        /** The tag. @example "api" */
        tag: string;
      };
      const taken = isJoined ? [line, ...continuation] : [line];

      tags.set(tag, {
        lines: taken.map(({ content }) => content),
        meaning,
        text: isJoined ? joined : line.content,
      });
    }
  }

  return tags;
}

/** Sort records by title, ignoring case, then by path. */
function sortRecords<T>(params: {
  /** The items to sort. @example `[]` */
  items: readonly T[];

  /** Reads the record an item stands for. @example `(item) => item.record` */
  toRecord: (item: T) => IndexRecord;
}): T[] {
  const { items, toRecord } = params;

  return [...items].sort((left, right) =>
    compareRecords(toRecord(left), toRecord(right))
  );
}

/**
 * Write a link target for a record, relative to the index, in angle brackets
 * when it holds a space or a bracket a bare target can't.
 */
function toTarget(params: {
  /** The index's path from the repo root. @example "docs/index.md" */
  indexPath: string;

  /** The record's path from the repo root. @example "docs/a.md" */
  recordPath: string;
}): string {
  const { indexPath, recordPath } = params;

  // A target is read back percent-decoded and cut at `#` or `?`, so those
  // three are encoded for it to resolve to the record again.
  const target = path.posix
    .relative(path.posix.dirname(indexPath), recordPath)
    .replaceAll("%", "%25")
    .replaceAll("#", "%23")
    .replaceAll("?", "%3F");

  return /[\s()<>]/u.test(target) ? `<${target}>` : target;
}

/**
 * Write a record's lines: as written when they're current, the lines it
 * wraps onto included, or else rewritten on one line, leaving the wrapping
 * to the formatter.
 */
function writeItemLines(item: RecordItem): string[] {
  const { continuation, read } = item;

  return read !== undefined && isItemCurrent({ ...item, read })
    ? [read.line, ...continuation].map((line) => line.content)
    : [writeItemLine(item)];
}
