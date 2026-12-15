/*
 * The containers a body's line sits in, read as CommonMark 0.31.2 reads
 * them: blockquotes (§5.1), list items (§5.2), and footnote definitions as
 * GitHub reads one, so a reader knows where each line's own text starts.
 *
 * - Columns count tabs to their stops (§2.2), and a tab split by a
 *   container's edge leaves its columns past the edge to the text.
 */

/** A container a line can sit in: a blockquote or a list item. */
export type Container = ItemContainer | QuoteContainer;

/** A list item, or a footnote definition, which holds lines like one. */
export type ItemContainer = {
  /** The column its content starts at. @example 2 */
  column: number;

  /**
   * Whether it holds anything yet, since an empty item ends at a blank
   * line (§5.2).
   *
   * @example true
   */
  hasContent: boolean;

  /** What it is. @example "item" */
  kind: "item";
};

/** Where a line's text is read from, past the containers it sits in. */
export type LinePosition = {
  /** The column the innermost container's content starts at. @example 2 */
  base: number;

  /**
   * The column at `index`, past `base` when a tab spans the container's
   * edge.
   *
   * @example 2
   */
  column: number;

  /** The offset in the line. @example 2 */
  index: number;
};

/** A list item's opening, as `readListItem` splits it. */
export type ListItem = {
  /** Its marker, a bullet or a number with its `.` or `)`. @example "1." */
  marker: string;

  /** The spaces and tabs after the marker. @example " " */
  space: string;

  /** The rest of the line, its text. @example "First" */
  text: string;
};

/** A blockquote, which a line continues with its `>`. */
export type QuoteContainer = {
  /** What it is. @example "quote" */
  kind: "quote";
};

/** The columns a tab advances to the next stop of, as CommonMark reads it. */
const TAB_STOP = 4;

/** The columns past its container a line must be indented to be code. */
export const CODE_INDENT = 4;

/** The most spaces after a list marker before the content is code. */
const MAX_MARKER_SPACES = 4;

/** Where a line's indentation, its leading spaces and tabs, ends. */
const INDENT_END = /[^\t ]|$/u;

/** A list item's marker, a bullet or a number, and the whitespace after it. */
const LIST_MARKER = /^(?:[*+-]|\d{1,9}[).])[\t ]*/u;

/** A list marker that can interrupt a paragraph: a bullet, or 1 (§5.3). */
const INTERRUPTING_MARKER = /^(?:[*+-]|1[).])$/u;

/** A footnote definition's label, which opens a container like an item. */
const FOOTNOTE = /^\[\^[^\s\]]+\]:/u;

/** A thematic break: three or more `-`, `*` or `_`, spaced or not. */
const THEMATIC_BREAK = /^(?<mark>[*_-])(?:[\t ]*\k<mark>){2,}[\t ]*$/u;

/** A setext heading's underline, after a paragraph line. */
const SETEXT_RULE = /^(?:=+|-+)[\t ]*$/u;

/**
 * Count the column whitespace ends at, from the column it starts at, tabs
 * read to their stops.
 *
 * @example `advanceColumns({ from: 1, whitespace: "\t" })` // 4
 */
export function advanceColumns(params: {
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
 * Whether a line is a list item that can start here: one with a space or
 * nothing after its marker, and, where it would interrupt a paragraph in
 * its own container, one with text, an ordered one only from 1 (§5.3).
 */
export function canStartItem(params: {
  /** Whether it would interrupt a paragraph. @example false */
  isInterrupting: boolean;

  /** The item, as `readListItem` reads it. @example `{ marker: "2.", … }` */
  item: ListItem;
}): boolean {
  const { isInterrupting, item } = params;

  return (
    (item.space !== "" || item.text === "") &&
    (!isInterrupting ||
      (item.text !== "" && INTERRUPTING_MARKER.test(item.marker)))
  );
}

/**
 * Whether a line's text opens a footnote definition, three or fewer columns
 * past its container.
 */
export function isFootnoteStart(params: {
  /** The text's indentation past its container. @example 0 */
  columns: number;

  /** The text, its indentation apart. @example "[^1]: Note" */
  rest: string;
}): boolean {
  return params.columns < CODE_INDENT && FOOTNOTE.test(params.rest);
}

/**
 * Whether a line's text is a setext underline.
 *
 * @example `isSetextRule("---")` // true
 */
export function isSetextRule(rest: string): boolean {
  return SETEXT_RULE.test(rest);
}

/**
 * Whether a line's text is a thematic break.
 *
 * @example `isThematicBreak("* * *")` // true
 */
export function isThematicBreak(rest: string): boolean {
  return THEMATIC_BREAK.test(rest);
}

/**
 * Match a line against the containers open before it, in order, as far as
 * it continues them: a quote by its `>`, an item by indentation up to its
 * content's column, or by a blank line once it holds something.
 *
 * @example
 *   `matchContainers({ containers, content: "> - a" }).matched` // 2
 */
export function matchContainers(params: {
  /** The containers open before the line, outermost first. @example `[]` */
  containers: readonly Container[];

  /** The line. @example `"> - a"` */
  content: string;
}): {
  /** How many of them it continues. @example 2 */
  matched: number;

  /** Where its text starts, past those. @example `{ base: 4, … }` */
  position: LinePosition;
} {
  const { containers, content } = params;
  let position: LinePosition = { base: 0, column: 0, index: 0 };
  let matched = 0;

  for (const container of containers) {
    const indent = readIndent({ content, position });
    const isBlank = indent.index === content.length;

    if (container.kind === "quote") {
      if (
        isBlank ||
        indent.column - position.base >= CODE_INDENT ||
        content.charAt(indent.index) !== ">"
      ) {
        break;
      }

      position = passQuoteMarker({ content, indent });
    } else if (isBlank) {
      if (!container.hasContent) {
        break;
      }
    } else if (indent.column < container.column) {
      break;
    } else {
      position = skipColumns({ content, position, to: container.column });
    }

    matched += 1;
  }

  return { matched, position };
}

/**
 * Open the containers a line starts, past those it continues: each `>` and
 * each list item's marker, and a footnote's label, which ends the walk.
 *
 * - A thematic break is never an item, and a setext underline under a
 *   paragraph isn't one either.
 *
 * - An item whose text sits five or more columns past its marker opens
 *   with code, one column past the marker (§5.2).
 *
 * @example `openContainers({ containers, content: "- a", … }).position`
 */
export function openContainers(params: {
  /** The open containers, which it adds to. @example `[]` */
  containers: Container[];

  /** The line. @example "- a" */
  content: string;

  /**
   * Whether the line would continue a paragraph in its own container, so
   * an item interrupts it only as `canStartItem` says.
   *
   * @example false
   */
  isInParagraph: boolean;

  /**
   * Where its text starts, past the containers it continues.
   *
   * @example `{ base: 0, column: 0, index: 0 }`
   */
  position: LinePosition;
}): {
  /**
   * Whether a footnote's label opened, whose text is a paragraph.
   *
   * @example false
   */
  isFootnote: boolean;

  /**
   * Where its text starts, past every container.
   *
   * @example `{ base: 2, column: 2, index: 2 }`
   */
  position: LinePosition;
} {
  const { containers, content } = params;
  let { isInParagraph, position } = params;

  for (;;) {
    const indent = readIndent({ content, position });
    const rest = content.slice(indent.index);

    if (indent.column - position.base >= CODE_INDENT || rest === "") {
      return { isFootnote: false, position };
    }

    const item = readListItem(rest);

    if (rest.startsWith(">")) {
      containers.push({ kind: "quote" });
      position = passQuoteMarker({ content, indent });
    } else if (
      item !== undefined &&
      !isThematicBreak(rest) &&
      !(isInParagraph && isSetextRule(rest)) &&
      canStartItem({ isInterrupting: isInParagraph, item })
    ) {
      position = openItem({ containers, content, indent, item });
    } else if (FOOTNOTE.test(rest)) {
      containers.push({
        column: indent.column + CODE_INDENT,
        hasContent: true,
        kind: "item",
      });

      return { isFootnote: true, position };
    } else {
      return { isFootnote: false, position };
    }

    isInParagraph = false;
  }
}

/**
 * Find where a line's indentation ends, from a position in it.
 *
 * @example `readIndent({ content: "  a", position })` // `{ column: 2, … }`
 */
export function readIndent(params: {
  /** The line. @example "  a" */
  content: string;

  /** Where to start. @example `{ base: 0, column: 0, index: 0 }` */
  position: LinePosition;
}): {
  /** The column it ends at. @example 2 */
  column: number;

  /** The offset it ends at. @example 2 */
  index: number;
} {
  const { content, position } = params;
  const end = content.slice(position.index).search(INDENT_END);

  return {
    column: advanceColumns({
      from: position.column,
      whitespace: content.slice(position.index, position.index + end),
    }),
    index: position.index + end,
  };
}

/** Read a list item's marker, the whitespace after it, and its text. */
export function readListItem(rest: string): ListItem | undefined {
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

/**
 * Move past a line's whitespace up to a column, the base of what follows,
 * keeping the columns of a tab that spans it past the base.
 *
 * @example `skipColumns({ content: "\tx", position, to: 2 }).column` // 4
 */
export function skipColumns(params: {
  /** The line. @example `"\tx"` */
  content: string;

  /** Where to start. @example `{ base: 0, column: 0, index: 0 }` */
  position: LinePosition;

  /** The column to move to. @example 2 */
  to: number;
}): LinePosition {
  const { content, to } = params;
  let { column, index } = params.position;

  while (column < to) {
    const character = content.charAt(index);

    if (character !== " " && character !== "\t") {
      break;
    }

    column = advanceColumns({ from: column, whitespace: character });
    index += 1;
  }

  return { base: Math.min(to, column), column, index };
}

/**
 * Open a list item at a line's position: past its marker and the space
 * after it, or one column past the marker when its text is code or it has
 * none (§5.2).
 */
function openItem(params: {
  /** The open containers, which it adds to. @example `[]` */
  containers: Container[];

  /** The line. @example "- a" */
  content: string;

  /** Where the marker starts. @example `{ column: 0, index: 0 }` */
  indent: {
    /** Its column. @example 0 */
    column: number;

    /** Its offset in the line. @example 0 */
    index: number;
  };

  /** The item, as `readListItem` reads it. @example `{ marker: "-", … }` */
  item: ListItem;
}): LinePosition {
  const { containers, content, indent, item } = params;
  const markerEnd = indent.column + item.marker.length;
  const spaceEnd = advanceColumns({ from: markerEnd, whitespace: item.space });
  const isCode = item.text !== "" && spaceEnd - markerEnd > MAX_MARKER_SPACES;
  const column = item.text === "" || isCode ? markerEnd + 1 : spaceEnd;

  containers.push({ column, hasContent: item.text !== "", kind: "item" });

  return skipColumns({
    content,
    position: {
      base: markerEnd,
      column: markerEnd,
      index: indent.index + item.marker.length,
    },
    to: column,
  });
}

/**
 * Move past a blockquote's `>` and the one column of space after it, which
 * belongs to the marker; a tab after it gives the rest of its columns to
 * the text.
 */
function passQuoteMarker(params: {
  /** The line. @example `"> a"` */
  content: string;

  /** Where the `>` sits. @example `{ column: 0, index: 0 }` */
  indent: {
    /** Its column. @example 0 */
    column: number;

    /** Its offset in the line. @example 0 */
    index: number;
  };
}): LinePosition {
  const { content, indent } = params;
  const after = content.charAt(indent.index + 1);
  const base = indent.column + 1;

  if (after === " ") {
    return { base: base + 1, column: base + 1, index: indent.index + 2 };
  }

  if (after === "\t") {
    return {
      base: base + 1,
      column: advanceColumns({ from: base, whitespace: "\t" }),
      index: indent.index + 2,
    };
  }

  return { base, column: base, index: indent.index + 1 };
}
