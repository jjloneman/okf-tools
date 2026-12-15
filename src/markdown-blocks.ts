/*
 * Where a body's blocks start, read line by line as CommonMark 0.31.2 reads
 * them, for the kinds of line a formatter can't move freely.
 *
 * - Code: fenced (§4.5) or indented (§4.4), in any container, a list item
 *   or a blockquote, as `src/markdown-containers.ts` follows them.
 *
 * - A link reference definition (§4.7), which can't interrupt a paragraph,
 *   so a line that only looks like one inside a paragraph is text; one is
 *   read only at a line's start, not after a `>` or a list marker.
 *
 * - An HTML block (§4.6), whose text Markdown passes through unread. One
 *   whose text a page shows as written, such as `<pre>`'s, or hides, such
 *   as `<?`'s, is read as code; a fence line still ends one a tag opened.
 *
 * - A GFM table's rows, read as a paragraph that a whole line of one tag
 *   can interrupt, and that no line continues lazily. GitHub reads every
 *   line above its heading as text, so none of them starts a definition.
 *
 * - Each line's leaf block is read by `src/markdown-leaves.ts`.
 */

import {
  type Container,
  type LinePosition,
  matchContainers,
  openContainers,
  readIndent,
} from "./markdown-containers.ts";
import {
  endsAtBlankLine,
  endsHtmlBlock,
  type HtmlKind,
  isVerbatimHtml,
} from "./markdown-html.ts";
import {
  canInterrupt,
  type CodeLine,
  isFenceStart,
  isTableDelimiter,
  isTableStart,
  type OpenFence,
  readDefinition,
  readFenceLine,
  readLeaf,
} from "./markdown-leaves.ts";
import { splitLines } from "./markdown.ts";

/** What one line of a body is, as CommonMark starts its blocks. */
export type BlockLine = {
  /**
   * Where its code starts, when it's code, fenced, indented or an HTML
   * block's kept as written, and `undefined` on any other line.
   *
   * @example `{ kind: "indented", padding: 0, start: 2 }`
   */
  code: CodeLine | undefined;

  /**
   * How long the link reference definition that starts on it is, up to
   * its title, which stays text; `undefined` when none starts on it.
   *
   * @example 10
   */
  definitionLength: number | undefined;

  /**
   * Where the HTML block it's inside starts in the body, the same for each
   * of the block's lines; `undefined` outside one.
   *
   * @example 96
   */
  htmlStart: number | undefined;

  /**
   * Whether it's part of a link reference definition, its target's and its
   * title's lines included.
   *
   * @example false
   */
  isInDefinition: boolean;

  /** Where it starts in the body. @example 120 */
  start: number;
};

/** An HTML block still open. */
type OpenHtml = {
  /** How it started, which says what ends it. @example "comment" */
  kind: HtmlKind;

  /** Where its first line starts in the body. @example 96 */
  start: number;
};

/**
 * Find each link reference definition that starts a block, as
 * `readBlockLines` reads them, apart from its title, which stays text.
 *
 * @example
 *   `findDefinitions(readBlockLines("[a]: a.md 'A'\n"))[0]?.length` // 10
 */
export function findDefinitions(lines: readonly BlockLine[]): {
  /** How long it is, up to its title. @example 10 */
  length: number;

  /** Where it starts. @example 0 */
  start: number;
}[] {
  return lines.flatMap(({ definitionLength, start }) =>
    definitionLength === undefined ? [] : [{ length: definitionLength, start }]
  );
}

/**
 * Read where a body's blocks start: which lines are code, fenced or
 * indented, which sit in an HTML block, and on which a link reference
 * definition starts.
 *
 * - A fence closes at a closing line in its container, or when the
 *   container ends, and runs to the body's end otherwise.
 *
 * - An HTML block ends as `HtmlKind` says, or when its container ends,
 *   since no line continues one lazily (§5.1).
 *
 * - A definition leaves its paragraph open, so only a line that could
 *   interrupt one starts another block after it (§4.7).
 *
 * - A table's delimiter row takes back each definition its paragraph
 *   started, the one its heading would be included, as GitHub does. Only
 *   the paragraph's first such row can, even when its cells don't match.
 *
 * - A blank line between two lines of indented code belongs to it.
 *
 * @example `readBlockLines("Text\n\n    code\n")[2]?.code?.kind` // "indented"
 */
export function readBlockLines(body: string): BlockLine[] {
  const read: BlockLine[] = [];
  const blanks = new Set<BlockLine>();
  const containers: Container[] = [];
  let fence: OpenFence | undefined;
  let hasDelimiter = false;
  let html: OpenHtml | undefined;
  let isAfterDefinition = false;
  let isInTable = false;
  let isParagraph = false;
  let offset = 0;
  let previous = "";
  let definitionEnd = -1;
  let definitionLines: BlockLine[] = [];

  for (const { content, ending } of splitLines(body)) {
    const start = offset;
    const line: BlockLine = {
      code: undefined,
      definitionLength: undefined,
      htmlStart: undefined,
      isInDefinition: false,
      start,
    };

    offset += content.length + ending.length;
    read.push(line);

    const { matched, position } = matchContainers({ containers, content });
    const isLazy = matched < containers.length;

    if (fence !== undefined) {
      if (!isLazy) {
        const inside = readFenceLine({ content, fence, position });

        line.code = inside.code;
        fence = inside.isClosing ? undefined : fence;
        continue;
      }

      fence = undefined;
    }

    const indent = readIndent({ content, position });
    const rest = content.slice(indent.index);
    const columns = indent.column - position.base;

    html = isLazy ? undefined : html;

    if (rest === "") {
      containers.length = matched;
      blanks.add(line);
      definitionLines = [];

      html =
        html === undefined || endsAtBlankLine(html.kind) ? undefined : html;

      line.htmlStart = html?.start;
      line.code = readHtmlCode({ html, position });
      isAfterDefinition = false;
      isParagraph = false;
      continue;
    }

    // A fence line ends an HTML block that a blank line would, but any
    // other holds every line up to its own end, a fence line included.
    if (
      html !== undefined &&
      !(endsAtBlankLine(html.kind) && isFenceStart({ columns, rest }))
    ) {
      line.htmlStart = html.start;
      line.code = readHtmlCode({ html, position });
      html = endsHtmlBlock({ kind: html.kind, rest }) ? undefined : html;
      continue;
    }

    html = undefined;

    const isContinuing =
      (isParagraph || isAfterDefinition) &&
      !(isInTable && isLazy) &&
      !canInterrupt({ columns, isInTable, isLazy, rest });

    if (isContinuing) {
      const isFirstDelimiter: boolean =
        !hasDelimiter && !isLazy && isTableDelimiter(rest);

      hasDelimiter ||= isFirstDelimiter;

      if (
        isFirstDelimiter &&
        isTableStart({ delimiter: rest, header: previous })
      ) {
        for (const taken of definitionLines) {
          taken.definitionLength = undefined;
          taken.isInDefinition = false;
        }

        definitionEnd = -1;
        isAfterDefinition = false;
        isInTable = true;
        isParagraph = true;
      } else if (start < definitionEnd) {
        line.isInDefinition = true;
        definitionLines.push(line);
      } else if (isAfterDefinition) {
        const next = readDefinition({ body, containers, content, rest, start });

        markDefinition({ definition: next.definition, line });
        definitionEnd = start + (next.definition?.end ?? 0);
        definitionLines.push(line);
        isAfterDefinition = next.isAfterDefinition;
        isParagraph = !isAfterDefinition;
      }

      previous = rest;
      markContent(containers);
      continue;
    }

    const isInParagraph = isParagraph && !isLazy;

    definitionLines = [line];
    hasDelimiter = false;
    isInTable = false;

    containers.length = matched;
    markContent(containers);

    const opened = openContainers({
      containers,
      content,
      isInParagraph,
      position,
    });

    previous = content.slice(opened.position.index);

    if (opened.isFootnote) {
      isAfterDefinition = false;
      isParagraph = true;
      continue;
    }

    const leaf = readLeaf({
      body,
      containers,
      content,
      isInParagraph: isInParagraph && opened.position === position,
      position: opened.position,
      start,
    });

    line.code = leaf.code;
    markDefinition({ definition: leaf.definition, line });
    definitionEnd = start + (leaf.definition?.end ?? 0);
    fence = leaf.fence;
    isAfterDefinition = leaf.isAfterDefinition;
    isParagraph = leaf.isParagraph;

    if (leaf.html !== undefined) {
      html = { kind: leaf.html, start };
      line.htmlStart = start;
      line.code = readHtmlCode({ html, position: opened.position });

      html = endsHtmlBlock({ kind: html.kind, rest: previous })
        ? undefined
        : html;
    }
  }

  joinBlankCode({ blanks, read });

  return read;
}

/**
 * Read a line's code past its containers, a tab split by their edge read
 * as the spaces it leaves.
 *
 * @example `readCodeText({ code, content: "      x" })` // "    x"
 */
export function readCodeText(params: {
  /** Where its code starts. @example `{ kind: "indented", … }` */
  code: CodeLine;

  /** The line. @example "      x" */
  content: string;
}): string {
  const { code, content } = params;

  return `${" ".repeat(code.padding)}${content.slice(code.start)}`;
}

/**
 * Mark each blank line between two lines of indented code as code too, as
 * the code before it starts.
 */
function joinBlankCode(params: {
  /** The lines that are blank. @example `new Set([read[1]])` */
  blanks: ReadonlySet<BlockLine>;

  /** Every line, in order. @example `[{ code: { … }, … }, …]` */
  read: readonly BlockLine[];
}): void {
  const { blanks, read } = params;
  let last: CodeLine | undefined;
  let pending: BlockLine[] = [];

  for (const line of read) {
    if (line.code?.kind === "indented") {
      for (const blank of pending) {
        blank.code = last;
      }

      last = line.code;
      pending = [];
    } else if (last !== undefined && blanks.has(line)) {
      pending.push(line);
    } else {
      last = undefined;
      pending = [];
    }
  }
}

/** Mark each list item a line continues as holding something. */
function markContent(containers: readonly Container[]): void {
  for (const container of containers) {
    if (container.kind === "item") {
      container.hasContent = true;
    }
  }
}

/** Mark a line that starts a definition as its first. */
function markDefinition(params: {
  /** The definition, if one starts on it. @example `{ end: 9, length: 9 }` */
  definition: ReturnType<typeof readDefinition>["definition"];

  /** The line. @example `read[0]` */
  line: BlockLine;
}): void {
  const { definition, line } = params;

  line.definitionLength = definition?.length;
  line.isInDefinition = definition !== undefined;
}

/**
 * Read where a line's code starts in an HTML block that keeps its text as
 * written, or `undefined` in any other block or outside one.
 */
function readHtmlCode(params: {
  /** The block it's in. @example `{ kind: "raw", start: 0 }` */
  html: OpenHtml | undefined;

  /** Where its text starts, past its containers. @example `{ … }` */
  position: LinePosition;
}): CodeLine | undefined {
  const { html, position } = params;

  return html !== undefined && isVerbatimHtml(html.kind)
    ? {
        kind: "html",
        padding: position.column - position.base,
        start: position.index,
      }
    : undefined;
}
