/*
 * Where a body's blocks start, read line by line as CommonMark 0.31.2 reads
 * them, for the two kinds of line a formatter can't move freely.
 *
 * - Indented code (§4.4): a line four or more columns past its container,
 *   such as a list item's content, that doesn't continue a paragraph.
 *
 * - A link reference definition (§4.7), which can't interrupt a paragraph,
 *   so a line that only looks like one inside a paragraph is text.
 *
 * - List items (§5.2) and footnote definitions are followed only as far as
 *   their content's column; blockquotes, tables and HTML blocks are read as
 *   their own lines, never holding code.
 */
import { readHtmlBlockStart } from "./markdown-lines.ts";
import { maskFences, splitLines } from "./markdown.ts";

/** What one line of a body is, as CommonMark starts its blocks. */
export type BlockLine = {
  /**
   * The columns of its container's indentation, when it's indented code, so
   * `dropColumns` can keep what's past them; `undefined` on any other line.
   *
   * @example 2
   */
  codeIndent: number | undefined;

  /** Where it starts in the body. @example 120 */
  start: number;

  /** Whether a link reference definition starts on it. @example false */
  startsDefinition: boolean;
};

/** A list item's opening, as `readListItem` splits it. */
type ListItem = {
  /** Its marker, a bullet or a number with its `.` or `)`. @example "1." */
  marker: string;

  /** The spaces and tabs after the marker. @example " " */
  space: string;

  /** The rest of the line, its text. @example "First" */
  text: string;
};

/**
 * What a definition's title may hold between its delimiters: an escaped
 * character, or a line break that doesn't leave a blank line (§4.7).
 */
const TITLE_PART = String.raw`\\[^\r\n]|\r?\n(?![\t ]*$)`;

/**
 * A link reference definition, its target on the label's line or the next,
 * with at most a title after it, on the target's line or the next, which is
 * kept as text; a footnote's `[^label]:` isn't one.
 */
const DEFINITION_SOURCE = [
  String.raw`^ {0,3}\[(?!\^)(?:\\.|[^\n\\\]])+\]:`,
  String.raw`[\t ]*(?:\r?\n)?[\t ]*(?:<[^<>\n]*>|[^\s<]\S*)`,
  String.raw`(?:(?:[\t ]+|[\t ]*\r?\n[\t ]*)(?<title>`,
  String.raw`"(?:${TITLE_PART}|[^"\\\r\n])*"`,
  String.raw`|'(?:${TITLE_PART}|[^'\\\r\n])*'`,
  String.raw`|\((?:${TITLE_PART}|[^()\\\r\n])*\)`,
  String.raw`))?[\t ]*$`,
].join("");

/** Each link reference definition in a text, wherever it sits. */
const DEFINITION = new RegExp(DEFINITION_SOURCE, "gmu");

/** A link reference definition starting at `lastIndex`. */
const DEFINITION_AT = new RegExp(DEFINITION_SOURCE, "muy");

/** A list item's text that is a whole link reference definition. */
const DEFINITION_TEXT = new RegExp(DEFINITION_SOURCE, "u");

/** The columns a tab advances to the next stop of, as CommonMark reads it. */
const TAB_STOP = 4;

/** The columns past its container a line must be indented to be code. */
const CODE_INDENT = 4;

/** The most spaces after a list marker before the content is code. */
const MAX_MARKER_SPACES = 4;

/** Where a line's indentation, its leading spaces and tabs, ends. */
const INDENT_END = /[^\t ]|$/u;

/** An ATX heading, after which a new block starts. */
const ATX_HEADING = /^#{1,6}(?:[\t ]|$)/u;

/** A thematic break: three or more `-`, `*` or `_`, spaced or not. */
const THEMATIC_BREAK = /^(?<mark>[*_-])(?:[\t ]*\k<mark>){2,}[\t ]*$/u;

/** A setext heading's underline, after a paragraph line. */
const SETEXT_RULE = /^(?:=+|-+)[\t ]*$/u;

/** A list item's marker, a bullet or a number, and the whitespace after it. */
const LIST_MARKER = /^(?:[*+-]|\d{1,9}[).])[\t ]*/u;

/** A list marker that can interrupt a paragraph: a bullet, or 1 (§5.3). */
const INTERRUPTING_MARKER = /^(?:[*+-]|1[).])$/u;

/** A footnote definition's label, which opens a container like an item. */
const FOOTNOTE = /^\[\^[^\s\]]+\]:/u;

/** A blockquote's markers, with the space after each. */
const QUOTE_MARKERS = /^(?:>[\t ]?)+/u;

/**
 * Drop a line's first columns of indentation, tabs read to their stops, so
 * code keeps only what's past its container, the rest as written.
 *
 * - A tab that spans the container's last column leaves spaces for the
 *   columns past it.
 *
 * @example `dropColumns({ columns: 2, content: "\t  x" })` // "    x"
 */
export function dropColumns(params: {
  /** How many columns to drop. @example 2 */
  columns: number;

  /** The line. @example `"\t  x"` */
  content: string;
}): string {
  const { columns, content } = params;
  let column = 0;
  let index = 0;

  for (const character of content) {
    if (column >= columns || (character !== " " && character !== "\t")) {
      break;
    }

    column = advanceColumns({ from: column, whitespace: character });
    index += 1;
  }

  const padding = " ".repeat(Math.max(column - columns, 0));

  return `${padding}${content.slice(index)}`;
}

/**
 * Find each link reference definition that starts a block, as
 * `readBlockLines` reads them, apart from its title, which stays text.
 *
 * @example
 *   `findDefinitions({ lines, masked: "[a]: a.md 'A'\n" })[0]?.length` // 10
 */
export function findDefinitions(params: {
  /** The body's lines, as `readBlockLines` reads them. @example `[…]` */
  lines: readonly BlockLine[];

  /** The body with its code blanked out. @example `"[a]: a.md 'A'\n"` */
  masked: string;
}): {
  /** How long it is, up to its title. @example 10 */
  length: number;

  /** Where it starts. @example 0 */
  start: number;
}[] {
  const { lines, masked } = params;
  const matches = [...masked.matchAll(DEFINITION)];
  const found = findLines({
    lines,
    offsets: matches.map((match) => match.index),
  });

  return matches.flatMap((match, index) => {
    const [definition, title] = match;
    const line = found[index];
    const length =
      title === undefined ? definition.length : definition.lastIndexOf(title);

    return line?.start === match.index && line.startsDefinition
      ? [{ length, start: match.index }]
      : [];
  });
}

/**
 * Find the line each offset falls on, by its start, walking the lines once,
 * so the offsets must come in order.
 *
 * @example `findLines({ lines, offsets: [0, 2] })[1]?.start` // 2
 */
export function findLines(params: {
  /** The lines, in order. @example `readBlockLines("a\nb\n")` */
  lines: readonly BlockLine[];

  /** The offsets in the body, smallest first. @example `[0, 2]` */
  offsets: readonly number[];
}): (BlockLine | undefined)[] {
  const { lines, offsets } = params;
  let index = 0;

  return offsets.map((offset) => {
    while ((lines[index + 1]?.start ?? Infinity) <= offset) {
      index += 1;
    }

    return lines[index];
  });
}

/**
 * Read where a body's blocks start: which lines are indented code, and on
 * which a link reference definition starts.
 *
 * - Fenced code reads as blank lines, so a block can start after it.
 *
 * - A blank line between two lines of indented code belongs to it.
 *
 * @example `readBlockLines("Text\n\n    code\n")[2]?.codeIndent` // 0
 */
export function readBlockLines(body: string): BlockLine[] {
  const masked = maskFences(body);
  const read: BlockLine[] = [];
  const blanks = new Set<BlockLine>();
  const items: number[] = [];
  let html: "comment" | "tag" | undefined;
  let isParagraph = false;
  let offset = 0;
  let definitionEnd = -1;

  for (const { content, ending } of splitLines(masked)) {
    const start = offset;
    const line: BlockLine = {
      codeIndent: undefined,
      start,
      startsDefinition: false,
    };

    offset += content.length + ending.length;
    read.push(line);

    if (start < definitionEnd) {
      continue;
    }

    if (content.trim() === "") {
      blanks.add(line);
      html = html === "comment" ? html : undefined;
      isParagraph = false;
      continue;
    }

    if (html !== undefined) {
      html = html === "comment" && content.includes("-->") ? undefined : html;
      continue;
    }

    const columns = countColumns(content);
    const rest = content.slice(content.search(INDENT_END));

    // A paragraph's lazy continuation keeps every container open.
    if (isParagraph && !canInterrupt({ columns, items, rest })) {
      continue;
    }

    while ((items.at(-1) ?? 0) > columns) {
      items.pop();
    }

    const base = items.at(-1) ?? 0;

    if (columns - base >= CODE_INDENT && !isParagraph) {
      line.codeIndent = base;
      continue;
    }

    const item = readListItem(rest);
    const htmlStart = readHtmlBlockStart(content);
    const definitionLength = isParagraph
      ? undefined
      : matchDefinition({ masked, start });

    if (definitionLength !== undefined) {
      line.startsDefinition = true;
      definitionEnd = start + definitionLength;
      isParagraph = false;
    } else if (
      THEMATIC_BREAK.test(rest) ||
      ATX_HEADING.test(rest) ||
      (isParagraph && SETEXT_RULE.test(rest))
    ) {
      isParagraph = false;
    } else if (item !== undefined && (item.space !== "" || item.text === "")) {
      const opened = measureMarker({ column: columns, item });

      items.push(opened.column);
      line.codeIndent = opened.isCode ? columns : undefined;

      isParagraph =
        !opened.isCode &&
        item.text !== "" &&
        !ATX_HEADING.test(item.text) &&
        !DEFINITION_TEXT.test(item.text);
    } else if (FOOTNOTE.test(rest)) {
      items.push(columns + CODE_INDENT);
      isParagraph = true;
    } else if (rest.startsWith(">")) {
      const quoted = rest.replace(QUOTE_MARKERS, "");

      isParagraph = quoted.trim() !== "" && !ATX_HEADING.test(quoted);
    } else if (htmlStart === undefined) {
      isParagraph = true;
    } else {
      html =
        htmlStart === "comment" && content.includes("-->")
          ? undefined
          : htmlStart;

      isParagraph = false;
    }
  }

  joinBlankCode({ blanks, read });

  return read;
}

/**
 * Count the column whitespace ends at, from the column it starts at, tabs
 * read to their stops.
 */
function advanceColumns(params: {
  /** The column it starts at. @example 1 */
  from: number;

  /** The spaces and tabs. @example `"\t"` */
  whitespace: string;
}): number {
  let column = params.from;

  for (const character of params.whitespace) {
    column =
      character === "\t" ? column + TAB_STOP - (column % TAB_STOP) : column + 1;
  }

  return column;
}

/**
 * Whether a line starts a block that can interrupt a paragraph, so it isn't
 * the paragraph's lazy continuation.
 *
 * - None can four or more columns past its container, where it would be
 *   code, which can't interrupt one either (§4.4).
 *
 * - A list item can when it sits left of the innermost item's content,
 *   outside the paragraph's container, and otherwise only when it isn't
 *   empty, and an ordered one only from 1 (§5.3).
 */
function canInterrupt(params: {
  /** The line's indentation, in columns. @example 0 */
  columns: number;

  /** Each open container's content column, innermost last. @example [2] */
  items: readonly number[];

  /** The line, its indentation apart. @example "2. Second" */
  rest: string;
}): boolean {
  const { columns, items, rest } = params;
  const base = Math.max(0, ...items.filter((column) => column <= columns));
  const item = readListItem(rest);
  const isOutside = columns < (items.at(-1) ?? 0);
  const isItem =
    item !== undefined &&
    (item.space !== "" || item.text === "") &&
    (isOutside || (item.text !== "" && INTERRUPTING_MARKER.test(item.marker)));

  return (
    columns - base < CODE_INDENT &&
    (isItem ||
      ATX_HEADING.test(rest) ||
      THEMATIC_BREAK.test(rest) ||
      SETEXT_RULE.test(rest) ||
      rest.startsWith(">") ||
      readHtmlBlockStart(rest) === "comment")
  );
}

/** Count a line's indentation in columns, tabs read to their stops. */
function countColumns(content: string): number {
  return advanceColumns({
    from: 0,
    whitespace: content.slice(0, content.search(INDENT_END)),
  });
}

/**
 * Mark each blank line between two lines of indented code as code too, with
 * the indent of the code before it.
 */
function joinBlankCode(params: {
  /** The lines that are blank. @example `new Set([read[1]])` */
  blanks: ReadonlySet<BlockLine>;

  /** Every line, in order. @example `[{ codeIndent: 0, … }, …]` */
  read: readonly BlockLine[];
}): void {
  const { blanks, read } = params;
  let lastIndent: number | undefined;
  let pending: BlockLine[] = [];

  for (const line of read) {
    if (line.codeIndent !== undefined) {
      for (const blank of pending) {
        blank.codeIndent = lastIndent;
      }

      lastIndent = line.codeIndent;
      pending = [];
    } else if (lastIndent !== undefined && blanks.has(line)) {
      pending.push(line);
    } else {
      lastIndent = undefined;
      pending = [];
    }
  }
}

/**
 * Match a link reference definition starting at a line.
 *
 * @returns how long it is, or `undefined` when none starts there.
 */
function matchDefinition(params: {
  /** The body, its fenced code blanked out. @example `"[a]: a.md\n"` */
  masked: string;

  /** Where the line starts. @example 0 */
  start: number;
}): number | undefined {
  DEFINITION_AT.lastIndex = params.start;

  return DEFINITION_AT.exec(params.masked)?.[0].length;
}

/**
 * Find a list item's content column: past its marker and one to four
 * columns of space, or one when more follow, which start code (§5.2).
 */
function measureMarker(params: {
  /** The column its marker starts at. @example 0 */
  column: number;

  /** The item, as `readListItem` splits it. @example `{ marker: "-", … }` */
  item: ListItem;
}): {
  /** Its content column. @example 2 */
  column: number;

  /** Whether its first line's text is indented code. @example false */
  isCode: boolean;
} {
  const { column, item } = params;
  const markerEnd = column + item.marker.length;
  const spaceEnd = advanceColumns({ from: markerEnd, whitespace: item.space });
  const isCode = item.text !== "" && spaceEnd - markerEnd > MAX_MARKER_SPACES;

  return {
    column: item.text === "" || isCode ? markerEnd + 1 : spaceEnd,
    isCode,
  };
}

/** Read a list item's marker, the whitespace after it, and its text. */
function readListItem(rest: string): ListItem | undefined {
  const head = LIST_MARKER.exec(rest)?.[0];

  if (head === undefined) {
    return undefined;
  }

  const marker = head.trimEnd();

  return {
    marker,
    space: head.slice(marker.length),
    text: rest.slice(head.length),
  };
}
