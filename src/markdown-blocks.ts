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
 * - Tables and HTML blocks are read as their own lines, never holding
 *   code, though a fence line still ends an HTML block a tag opened.
 *
 * - Each line's leaf block is read by `src/markdown-leaves.ts`.
 */
import {
  type Container,
  matchContainers,
  openContainers,
  readIndent,
} from "./markdown-containers.ts";
import {
  canInterrupt,
  type CodeLine,
  type HtmlOpen,
  isFenceStart,
  type OpenFence,
  readFenceLine,
  readLeaf,
} from "./markdown-leaves.ts";
import { splitLines } from "./markdown.ts";

/** What one line of a body is, as CommonMark starts its blocks. */
export type BlockLine = {
  /**
   * Where its code starts, when it's code, fenced or indented, and
   * `undefined` on any other line.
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

  /** Where it starts in the body. @example 120 */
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
 * Read where a body's blocks start: which lines are code, fenced or
 * indented, and on which a link reference definition starts.
 *
 * - A fence closes at a closing line in its container, or when the
 *   container ends, and runs to the body's end otherwise.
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
  let html: HtmlOpen;
  let isParagraph = false;
  let offset = 0;
  let definitionEnd = -1;

  for (const { content, ending } of splitLines(body)) {
    const start = offset;
    const line: BlockLine = {
      code: undefined,
      definitionLength: undefined,
      start,
    };

    offset += content.length + ending.length;
    read.push(line);

    if (start < definitionEnd) {
      continue;
    }

    const { matched, position } = matchContainers({ containers, content });

    if (fence !== undefined) {
      if (matched === containers.length) {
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

    if (rest === "") {
      containers.length = matched;
      blanks.add(line);
      html = html === "comment" ? html : undefined;
      isParagraph = false;
      continue;
    }

    // A fence line ends an HTML tag's block, as a blank line does, but a
    // comment holds every line up to its `-->`, a fence line included.
    if (
      html !== undefined &&
      (html === "comment" || !isFenceStart({ columns, rest }))
    ) {
      html = html === "comment" && content.includes("-->") ? undefined : html;
      continue;
    }

    html = undefined;

    const isLazy = matched < containers.length;

    if (isParagraph && !canInterrupt({ columns, isLazy, rest })) {
      markContent(containers);
      continue;
    }

    const isInParagraph = isParagraph && !isLazy;

    containers.length = matched;
    markContent(containers);

    const opened = openContainers({
      containers,
      content,
      isInParagraph,
      position,
    });

    if (opened.isFootnote) {
      isParagraph = true;
      continue;
    }

    const leaf = readLeaf({
      body,
      content,
      isInParagraph: isInParagraph && opened.position === position,
      position: opened.position,
      start,
    });

    line.code = leaf.code;
    line.definitionLength = leaf.definition?.length;
    definitionEnd = start + (leaf.definition?.end ?? 0);
    fence = leaf.fence;
    html = leaf.html ?? html;
    isParagraph = leaf.isParagraph;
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
