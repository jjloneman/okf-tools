/*
 * Finding a record's frontmatter block between its `---` fences, and why an
 * almost-right block can't be read.
 *
 * - The frontmatter is sliced out by position, so line endings and a byte
 *   order mark are kept as written.
 */

import { BLANKS, CRLF, LF } from "./position.ts";

/** The byte order mark some Windows editors write before the first line. */
const BYTE_ORDER_MARK = "\uFEFF";

/** The YAML document end marker, which some tools close frontmatter with. */
const DOCUMENT_END = "...";

/** The line that opens and closes a frontmatter block. */
const FENCE = "---";

/** Any line break, lone carriage returns included, for finding fence lines. */
const LINE_BREAK = /\r\n|\n|\r/u;

/** Where a record's frontmatter sits in its text, and the frontmatter. */
export type FrontmatterBlock = {
  /**
   * Where the frontmatter ends: the start of the closing fence's line.
   *
   * @example 24
   */
  end: number;

  /**
   * The opening fence's line break, for a line added to empty frontmatter.
   *
   * @example `"\n"`
   */
  lineBreak: string;

  /**
   * Where the frontmatter starts: just past the opening fence's line break.
   *
   * @example 4
   */
  start: number;

  /**
   * The frontmatter without its fences, line breaks as written, ending with
   * the one before the closing fence unless it's empty.
   *
   * @example `"type: Decision\nstatus: draft\n"`
   */
  text: string;
};

/**
 * Explain a frontmatter block that is almost right, in text that
 * `splitFrontmatter` found no block in, so its record isn't taken for one
 * with no frontmatter and left out unseen.
 *
 * - It's one whose first non-blank line starts with `---`, indented or not:
 *   a blank line before the opening fence, blanks around a fence, a `...` or lone-CR
 *   close, or no close.
 *
 * - A file that opens with a Markdown rule counts too, since it can't be
 *   told from a fence with a typo.
 *
 * @returns why the block can't be read, or `undefined` when there's none at
 * all.
 */
export function findFenceProblem(text: string): string | undefined {
  const lines = (
    text.startsWith(BYTE_ORDER_MARK) ? text.slice(BYTE_ORDER_MARK.length) : text
  ).split(LINE_BREAK);
  const trimmed = lines.map((line) => trimBlanks(line));
  const openingIndex = trimmed.findIndex((line) => line !== "");
  const opening = lines[openingIndex] ?? "";

  if (!(trimmed[openingIndex] ?? "").startsWith(FENCE)) {
    return undefined;
  }

  if (openingIndex > 0) {
    return "the opening `---` must be the first line, with no blank line before it";
  }

  if (opening !== FENCE) {
    return `the opening fence must be \`---\` alone on its line, not ${JSON.stringify(opening)}`;
  }

  const closingIndex = trimmed.indexOf(FENCE, 1);
  const closing = lines[closingIndex];

  if (closing === undefined) {
    return trimmed.includes(DOCUMENT_END)
      ? "the frontmatter has no closing `---` line; a `...` line can't close it"
      : "the frontmatter has no closing `---` line";
  }

  // Both fences read clean once lone carriage returns count as line breaks,
  // so one ends a line between the opening fence and the closing one's end.
  return closing === FENCE
    ? "a line in the frontmatter or its fences ends in a lone carriage return; only LF and CRLF line breaks are read"
    : `the closing fence must be \`---\` alone on its line, not ${JSON.stringify(closing)}`;
}

/**
 * Find a record's frontmatter: the text between a `---` first line and the
 * next `---` line, by position, so the rest of the record is never rewritten.
 *
 * - The text keeps its line breaks as written, LF or CRLF, mixed or not, and
 *   ends with the one before the closing fence, unless it's empty.
 */
export function splitFrontmatter(text: string): FrontmatterBlock | undefined {
  const byteOrderMark = text.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK : "";
  const lineBreak = [LF, CRLF].find((candidate) =>
    text.startsWith(`${byteOrderMark}${FENCE}${candidate}`)
  );

  if (lineBreak === undefined) {
    return undefined;
  }

  const start = byteOrderMark.length + FENCE.length + lineBreak.length;
  let lineStart = start;

  for (const line of text.slice(start).split(LF)) {
    if (line === FENCE || line === `${FENCE}\r`) {
      // A byte order mark after the fence isn't indentation, so it stays out
      // of the frontmatter the parser reads.
      const contentStart = text.startsWith(BYTE_ORDER_MARK, start)
        ? start + BYTE_ORDER_MARK.length
        : start;

      return {
        end: lineStart,
        lineBreak,
        start: contentStart,
        text: text.slice(contentStart, lineStart),
      };
    }

    lineStart += line.length + LF.length;
  }

  return undefined;
}

/**
 * Strip the spaces and tabs that start or end a line, and nothing else.
 *
 * - It walks in from each end, in linear time, since a regex such as
 *   `[\t ]+$` backtracks in quadratic time on a long run of blanks inside a
 *   line, as CodeQL's `js/polynomial-redos` warns.
 *
 * - `trim` won't do, since it also strips other whitespace, such as a
 *   no-break space.
 */
function trimBlanks(line: string): string {
  let start = 0;
  let end = line.length;

  while (start < end && BLANKS.has(line.charAt(start))) {
    start += 1;
  }

  while (end > start && BLANKS.has(line.charAt(end - 1))) {
    end -= 1;
  }

  return line.slice(start, end);
}
