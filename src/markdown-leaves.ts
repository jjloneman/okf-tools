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
  isSetextRule,
  isThematicBreak,
  type LinePosition,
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

/** What a line's HTML leaves open past it: a comment or a tag, or nothing. */
export type HtmlOpen = "comment" | "tag" | undefined;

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

/** A line that would open a fence at the body's top level. */
const FENCE_LINE = /^ {0,3}(?:`{3,}|~{3,})/u;

/** An ATX heading, after which a new block starts. */
const ATX_HEADING = /^#{1,6}(?:[\t ]|$)/u;

/** CommonMark's HTML block tag names, as regex alternatives. */
const HTML_BLOCK_TAGS = [
  String.raw`address|article|aside|blockquote|body|center|details|dd|dialog`,
  String.raw`div|dl|dt|figcaption|figure|footer|form|h[1-6]|header|hr|html`,
  String.raw`li|main|nav|ol|p|pre|script|section|style|summary|table|tbody`,
  String.raw`td|textarea|tfoot|th|thead|tr|ul`,
].join("|");

/**
 * A line that opens an HTML block, inside which Markdown isn't read: one of
 * CommonMark's block tags, or a whole line of one tag.
 */
const HTML_BLOCK_START = new RegExp(
  String.raw`^ {0,3}(?:` +
    [
      String.raw`<\/?(?:${HTML_BLOCK_TAGS})(?=[\s/>]|$)`,
      String.raw`<\/?[a-z][\da-z-]*(?:\s[^<>]*)?\/?>\s*$`,
    ].join("|") +
    String.raw`)`,
  "iu"
);

/** A line that opens an HTML comment block, which ends at its `-->`. */
const HTML_COMMENT_START = /^ {0,3}<!--/u;

/**
 * Whether a line starts a block that can interrupt a paragraph, so it isn't
 * the paragraph's continuation, lazy or not.
 *
 * - None can four or more columns past its container, where it would be
 *   code, which can't interrupt one either (§4.4).
 *
 * - A list item can when the paragraph's container doesn't continue on the
 *   line, and otherwise only as `canStartItem` says (§5.3).
 */
export function canInterrupt(params: {
  /** The line's indentation past its container, in columns. @example 0 */
  columns: number;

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
  const { columns, isLazy, rest } = params;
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
      readHtmlBlockStart(rest) === "comment")
  );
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
 * Say which HTML block a line opens, as CommonMark reads one: a comment,
 * which ends at its `-->`, a tag's, which ends at a blank line, or none.
 */
export function readHtmlBlockStart(content: string): HtmlOpen {
  if (HTML_COMMENT_START.test(content)) {
    return "comment";
  }

  return HTML_BLOCK_START.test(content) ? "tag" : undefined;
}

/**
 * Read the block a line's text starts, past every container it sits in:
 * a fence, indented code, a link reference definition, a heading or a
 * break, an HTML block, or a paragraph.
 */
export function readLeaf(params: {
  /** The body as written. @example `"[a]: a.md\n"` */
  body: string;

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

  /** The HTML block it opens. @example undefined */
  html: HtmlOpen;

  /** Whether a paragraph is open after it. @example true */
  isParagraph: boolean;
} {
  const { body, content, isInParagraph, position, start } = params;
  const indent = readIndent({ content, position });
  const rest = content.slice(indent.index);
  const columns = indent.column - position.base;
  const none = {
    code: undefined,
    definition: undefined,
    fence: undefined,
    html: undefined,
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

  const definition = matchDefinition({
    body,
    lineEnd: start + content.length,
    start,
  });
  const html = readHtmlBlockStart(rest);

  return {
    ...none,
    definition,
    html: html === "comment" && rest.includes("-->") ? undefined : html,
    isParagraph:
      definition === undefined &&
      html === undefined &&
      !DEFINITION_TEXT.test(rest) &&
      !isThematicBreak(rest) &&
      !ATX_HEADING.test(rest) &&
      !(isInParagraph && isSetextRule(rest)),
  };
}

/**
 * Match a link reference definition starting at a line, in the body as
 * written, but on its own line when its target or title would run onto a
 * fence line, which the next lines' code can't lend it.
 *
 * @returns how long it is, whole and up to its title, or `undefined` when
 *   none starts there.
 */
function matchDefinition(params: {
  /** The body as written. @example `"[a]: a.md\n"` */
  body: string;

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
  const { body, lineEnd, start } = params;
  const exec = (text: string): null | RegExpExecArray => {
    DEFINITION_AT.lastIndex = start;

    return DEFINITION_AT.exec(text);
  };
  let match = exec(body);

  if (match !== null && start + match[0].length > lineEnd) {
    const spanned = splitLines(body.slice(lineEnd, start + match[0].length));

    if (spanned.some(({ content }) => FENCE_LINE.test(content))) {
      match = exec(body.slice(0, lineEnd));
    }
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
