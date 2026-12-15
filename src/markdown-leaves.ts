/*
 * The block a line's text starts, past the containers it sits in, read as
 * CommonMark 0.31.2 reads one: a fence or a line inside one (§4.5),
 * indented code (§4.4), a link reference definition (§4.7), a heading or a
 * thematic break, an HTML block (§4.6), or a paragraph.
 *
 * - `readBlockLines` in `src/markdown-blocks.ts` walks the lines, and reads
 *   each one's leaf here.
 */

import {
  canStartItem,
  CODE_INDENT,
  type Container,
  isSetextRule,
  isThematicBreak,
  type LinePosition,
  matchContainers,
  readIndent,
  readListItem,
  skipColumns,
} from "./markdown-containers.ts";
import { splitLines } from "./markdown.ts";

/** Where a line of code starts, past its containers. */
export type CodeLine = {
  /**
   * Which code it is: a fence's opening line, a line inside a fence or
   * its closing line, or indented code.
   *
   * @example "indented"
   */
  kind: "fenced" | "indented" | "opening";

  /**
   * The columns of a tab split by the code's edge that belong to it.
   *
   * @example 0
   */
  padding: number;

  /** The offset in its line where the code starts. @example 2 */
  start: number;
};

/**
 * How an HTML block starts (§4.6): with a comment, which ends at its `-->`,
 * or with a block's tag or a whole line of one tag, which end at a blank
 * line; a whole line of one tag alone can't interrupt a paragraph.
 */
export type HtmlKind = "comment" | "line" | "tag";

/** A fence still open, with what closes it. */
export type OpenFence = {
  /** The columns its opening line sits past its container. @example 0 */
  indent: number;

  /** Its opening run of backticks or tildes. @example "~~~" */
  mark: string;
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

/** A link reference definition starting at `lastIndex`. */
const DEFINITION_AT = new RegExp(DEFINITION_SOURCE, "muy");

/** A line's text that is a whole link reference definition. */
const DEFINITION_TEXT = new RegExp(DEFINITION_SOURCE, "u");

/** A code fence: three or more backticks or tildes. */
const FENCE = /^(?<fence>`{3,}|~{3,})/u;

/** An ATX heading, after which a new block starts. */
const ATX_HEADING = /^#{1,6}(?:[\t ]|$)/u;

/** The tag names of CommonMark's sixth kind of HTML block (§4.6). */
const HTML_BLOCK_TAGS = [
  String.raw`address|article|aside|base|basefont|blockquote|body|caption`,
  String.raw`center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset`,
  String.raw`figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header`,
  String.raw`hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes`,
  String.raw`ol|optgroup|option|p|param|search|section|summary|table|tbody`,
  String.raw`td|tfoot|th|thead|title|tr|track|ul`,
].join("|");

/**
 * Text that opens an HTML block with a block's tag: an opening tag of
 * CommonMark's first kind, or an opening or closing one of its sixth.
 */
const HTML_TAG_START = new RegExp(
  String.raw`^<(?:(?:pre|script|style|textarea)(?=[\s>]|$)` +
    String.raw`|\/?(?:${HTML_BLOCK_TAGS})(?=\s|\/?>|$))`,
  "iu"
);

/** Text that is a whole line of one tag, CommonMark's seventh kind. */
const HTML_TAG_LINE = /^<\/?[a-z][\da-z-]*(?:\s[^<>]*)?\/?>\s*$/iu;

/** A GFM table's delimiter row, such as `| - | :-: |`. */
const TABLE_DELIMITER =
  /^\|?[\t ]*:?-+:?[\t ]*(?:\|[\t ]*:?-+:?[\t ]*)*\|?[\t ]*$/u;

/** A `|` between two of a table row's cells, not an escaped one. */
const TABLE_PIPE = /(?<!\\)\|/u;

/**
 * Whether a line starts a block that can interrupt a paragraph, so it isn't
 * the paragraph's continuation, lazy or not.
 *
 * - None can four or more columns past its container, where it would be
 *   code, which can't interrupt one either (§4.4).
 *
 * - A list item can when the paragraph's container doesn't continue on the
 *   line, and otherwise only as `canStartItem` says (§5.3).
 *
 * - An HTML block can, unless a whole line of one tag opens it (§4.6),
 *   which a GFM table's rows alone let in.
 */
export function canInterrupt(params: {
  /** The line's indentation past its container, in columns. @example 0 */
  columns: number;

  /**
   * Whether the lines above are a GFM table's, not a paragraph's.
   *
   * @example false
   */
  isInTable: boolean;

  /**
   * Whether the line leaves the paragraph's container, so it would be a
   * lazy continuation.
   *
   * @example false
   */
  isLazy: boolean;

  /** The line, its containers and indentation apart. @example "2. Second" */
  rest: string;
}): boolean {
  const { columns, isInTable, isLazy, rest } = params;
  const html = readHtmlBlockStart(rest);
  const item = readListItem(rest);
  const isItem =
    item !== undefined && canStartItem({ isInterrupting: !isLazy, item });

  return (
    columns < CODE_INDENT &&
    (isItem ||
      ATX_HEADING.test(rest) ||
      isThematicBreak(rest) ||
      isSetextRule(rest) ||
      FENCE.test(rest) ||
      rest.startsWith(">") ||
      (html !== undefined && (html !== "line" || isInTable)))
  );
}

/**
 * Whether a line ends the HTML block it starts or sits in, as a comment's
 * `-->` does; a tag's block ends at a blank line, not on a line of its own.
 */
export function endsHtmlBlock(params: {
  /** The line. @example `"--> after"` */
  content: string;

  /** How the block started. @example "comment" */
  kind: HtmlKind;
}): boolean {
  return params.kind === "comment" && params.content.includes("-->");
}

/**
 * Whether a line's text opens a fence, three or fewer columns past its
 * container.
 */
export function isFenceStart(params: {
  /** The text's indentation past its container. @example 0 */
  columns: number;

  /** The text, its indentation apart. @example "~~~js" */
  rest: string;
}): boolean {
  return params.columns < CODE_INDENT && FENCE.test(params.rest);
}

/**
 * Whether two lines of a paragraph start a GFM table: a header row, then a
 * delimiter row with as many cells.
 */
export function isTableStart(params: {
  /** The second line, past its containers. @example "| - |" */
  delimiter: string;

  /** The first line, past its containers. @example "| a |" */
  header: string;
}): boolean {
  const { delimiter, header } = params;

  return (
    TABLE_DELIMITER.test(delimiter) &&
    countCells(delimiter) === countCells(header)
  );
}

/**
 * Read the link reference definition a line of a paragraph's start holds,
 * and whether the paragraph may go on with another (§4.7).
 */
export function readDefinition(params: {
  /** The body as written. @example `"[a]: a.md\n"` */
  body: string;

  /** The containers the line sits in. @example `[]` */
  containers: readonly Container[];

  /** The line. @example "[a]: a.md" */
  content: string;

  /** The line, its containers and indentation apart. @example "[a]: a.md" */
  rest: string;

  /** Where the line starts in the body. @example 0 */
  start: number;
}): {
  /**
   * The definition it starts, as `matchDefinition` reads one.
   *
   * @example undefined
   */
  definition: ReturnType<typeof matchDefinition>;

  /**
   * Whether it's a definition, one after a `>`, a list marker or four
   * columns included, though `definition` leaves those out.
   *
   * @example true
   */
  isAfterDefinition: boolean;
} {
  const { body, containers, content, rest, start } = params;
  const definition = matchDefinition({
    body,
    containers,
    lineEnd: start + content.length,
    start,
  });

  return {
    definition,
    isAfterDefinition: definition !== undefined || DEFINITION_TEXT.test(rest),
  };
}

/**
 * Read one line of an open fence, past its containers: its closing line, or
 * a line inside it, which keeps what's past the fence's own indentation, as
 * CommonMark reads its content (§4.5).
 */
export function readFenceLine(params: {
  /** The line. @example "  ~~~" */
  content: string;

  /** The fence open before it. @example `{ indent: 0, mark: "~~~" }` */
  fence: OpenFence;

  /** Where its text starts, past its containers. @example `{ … }` */
  position: LinePosition;
}): {
  /** Where its code starts. @example `{ kind: "fenced", … }` */
  code: CodeLine;

  /** Whether it closes the fence. @example true */
  isClosing: boolean;
} {
  const { content, fence, position } = params;
  const indent = readIndent({ content, position });
  const mark = FENCE.exec(content.slice(indent.index))?.groups?.fence;
  const isClosing =
    indent.column - position.base < CODE_INDENT &&
    mark?.startsWith(fence.mark.charAt(0)) === true &&
    mark.length >= fence.mark.length &&
    content.slice(indent.index).trim() === mark;

  if (isClosing) {
    return {
      code: { kind: "fenced", padding: 0, start: indent.index },
      isClosing,
    };
  }

  const inside = skipColumns({
    content,
    position,
    to: position.base + fence.indent,
  });

  return {
    code: {
      kind: "fenced",
      padding: inside.column - inside.base,
      start: inside.index,
    },
    isClosing,
  };
}

/**
 * Say how a line's text, its indentation apart, starts an HTML block, or
 * `undefined` when it starts none; `<?`, `<!X` and `<![CDATA[` aren't read.
 */
export function readHtmlBlockStart(rest: string): HtmlKind | undefined {
  if (rest.startsWith("<!--")) {
    return "comment";
  }

  if (HTML_TAG_START.test(rest)) {
    return "tag";
  }

  return HTML_TAG_LINE.test(rest) ? "line" : undefined;
}

/**
 * Read the block a line's text starts, past every container it sits in:
 * a fence, indented code, a link reference definition, a heading or a
 * break, an HTML block, or a paragraph.
 */
export function readLeaf(params: {
  /** The body as written. @example `"[a]: a.md\n"` */
  body: string;

  /** The containers it sits in, outermost first. @example `[]` */
  containers: readonly Container[];

  /** The line. @example "[a]: a.md" */
  content: string;

  /**
   * Whether it sits under a paragraph line in its own container, so a
   * setext underline ends it.
   *
   * @example false
   */
  isInParagraph: boolean;

  /** Where its text starts, past every container. @example `{ … }` */
  position: LinePosition;

  /** Where the line starts in the body. @example 0 */
  start: number;
}): {
  /** Where its code starts, when it's code. @example undefined */
  code: CodeLine | undefined;

  /**
   * The definition it starts, as `matchDefinition` reads one.
   *
   * @example undefined
   */
  definition: ReturnType<typeof matchDefinition>;

  /** The fence it opens. @example undefined */
  fence: OpenFence | undefined;

  /** How the HTML block it starts does. @example undefined */
  html: HtmlKind | undefined;

  /**
   * Whether it's a definition, as `readDefinition` says.
   *
   * @example false
   */
  isAfterDefinition: boolean;

  /** Whether a paragraph is open after it. @example true */
  isParagraph: boolean;
} {
  const { body, containers, content, isInParagraph, position, start } = params;
  const indent = readIndent({ content, position });
  const rest = content.slice(indent.index);
  const columns = indent.column - position.base;
  const none = {
    code: undefined,
    definition: undefined,
    fence: undefined,
    html: undefined,
    isAfterDefinition: false,
  };

  if (rest === "") {
    return { ...none, isParagraph: false };
  }

  if (columns >= CODE_INDENT) {
    return {
      ...none,
      code: {
        kind: "indented",
        padding: position.column - position.base,
        start: position.index,
      },
      isParagraph: false,
    };
  }

  const mark = FENCE.exec(rest)?.groups?.fence;

  if (mark !== undefined) {
    return {
      ...none,
      code: { kind: "opening", padding: 0, start: indent.index },
      fence: { indent: columns, mark },
      isParagraph: false,
    };
  }

  const { definition, isAfterDefinition } = readDefinition({
    body,
    containers,
    content,
    rest,
    start,
  });
  const html = readHtmlBlockStart(rest);

  return {
    ...none,
    definition,
    html,
    isAfterDefinition,
    isParagraph:
      !isAfterDefinition &&
      html === undefined &&
      !isThematicBreak(rest) &&
      !ATX_HEADING.test(rest) &&
      !(isInParagraph && isSetextRule(rest)),
  };
}

/** Count a table row's cells, a `|` at either end apart. */
function countCells(row: string): number {
  const inner = row
    .trim()
    .replace(/^\|/u, "")
    .replace(/(?<!\\)\|$/u, "");

  return inner.split(TABLE_PIPE).length;
}

/**
 * Find where the lines a definition could take end: before the first line
 * after its own that interrupts its paragraph, such as a fence or a quote.
 */
function findParagraphEnd(params: {
  /** The body as written. @example `"[a]:\n> b\n"` */
  body: string;

  /** The containers the definition sits in. @example `[]` */
  containers: readonly Container[];

  /** Where the last line it could take ends. @example 8 */
  end: number;

  /** Where its own line ends, before its line break. @example 4 */
  lineEnd: number;
}): number {
  const { body, containers, end, lineEnd } = params;
  let kept = lineEnd;
  let offset = lineEnd;

  // The first piece is empty: the line break that ends its own line.
  for (const { content, ending } of splitLines(body.slice(lineEnd, end))) {
    const { matched, position } = matchContainers({ containers, content });
    const indent = readIndent({ content, position });
    const isInterrupted = canInterrupt({
      columns: indent.column - position.base,
      isInTable: false,
      isLazy: matched < containers.length,
      rest: content.slice(indent.index),
    });

    if (isInterrupted) {
      break;
    }

    kept = offset + content.length;
    offset = kept + ending.length;
  }

  return kept;
}

/**
 * Match a link reference definition starting at a line, in the body as
 * written, its target or title never on a line that interrupts its
 * paragraph, such as a fence, which belongs to the next block.
 *
 * @returns how long it is, whole and up to its title, or `undefined` when
 *   none starts there.
 */
function matchDefinition(params: {
  /** The body as written. @example `"[a]: a.md\n"` */
  body: string;

  /** The containers the line sits in. @example `[]` */
  containers: readonly Container[];

  /** Where the line ends, before its line break. @example 9 */
  lineEnd: number;

  /** Where the line starts. @example 0 */
  start: number;
}):
  | {
      /** Its length, title and all. @example 9 */
      end: number;

      /** Its length up to its title. @example 9 */
      length: number;
    }
  | undefined {
  const { body, containers, lineEnd, start } = params;
  const exec = (text: string): null | RegExpExecArray => {
    DEFINITION_AT.lastIndex = start;

    return DEFINITION_AT.exec(text);
  };
  let match = exec(body);

  const end = start + (match?.[0].length ?? 0);

  if (end > lineEnd) {
    const kept = findParagraphEnd({ body, containers, end, lineEnd });

    match = kept < end ? exec(body.slice(0, kept)) : match;
  }

  if (match === null) {
    return undefined;
  }

  const [definition, title] = match;

  return {
    end: definition.length,
    length:
      title === undefined ? definition.length : definition.lastIndexOf(title),
  };
}
