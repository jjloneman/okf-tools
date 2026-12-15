/*
 * The positions in a record's frontmatter that the edits share: where a line
 * starts and ends, how it's indented and broken, and where a run of
 * characters starts.
 */

import type { TextParams } from "./shared.ts";

/** The spaces and tabs a line's blanks are made of. */
export const BLANKS: ReadonlySet<string> = new Set(["\t", " "]);

/** A Windows line break, which records may use for some lines or all. */
export const CRLF = "\r\n";

/** A Unix line break, which also ends each line of a CRLF record. */
export const LF = "\n";

/**
 * YAML's whitespace and line breaks, which `readContentEnd` skips back over.
 */
const YAML_WHITESPACE: ReadonlySet<string> = new Set(["\t", "\n", "\r", " "]);

/** What a helper that reads a position in the frontmatter needs. */
type PositionParams = {
  /**
   * The position, as an index into the text.
   *
   * @example 14
   */
  index: number;
} & TextParams;

/**
 * Find where the line holding `index` ends, before its `\n` or `\r\n`, so
 * an insert there keeps the line's own line break after it.
 *
 * - An index just past a line break belongs to the line that break ends,
 *   since a node's range often ends there.
 *
 * - Frontmatter that isn't empty always ends with a line break, the one before
 *   the closing fence, so a line end is always found.
 */
export function findLineEnd(params: PositionParams): number {
  const { index, text } = params;
  const lineFeed = text.indexOf("\n", index - 1);

  return text[lineFeed - 1] === "\r" ? lineFeed - 1 : lineFeed;
}

/**
 * Find where the run of some characters that ends at a position starts, or
 * the position itself when the character before it isn't one.
 *
 * - It walks back in linear time, since a regex of the run anchored at the
 *   end backtracks in quadratic time on a long run inside a text, as
 *   CodeQL's `js/polynomial-redos` warns.
 */
export function findRunStart(params: {
  /** The characters the run is made of. @example BLANKS */
  characters: ReadonlySet<string>;

  /** Where the run ends. @example 4 */
  index: number;

  /** The text the run is in. @example "a  b" */
  text: string;
}): number {
  const { characters, text } = params;
  let { index } = params;

  while (index > 0 && characters.has(text.charAt(index - 1))) {
    index -= 1;
  }

  return index;
}

/**
 * Find where the content before a position ends, skipping back over YAML's
 * whitespace and line breaks only.
 *
 * - JavaScript's `trimEnd` also skips characters YAML reads as content, such
 *   as a no-break space ending a plain scalar.
 */
export function readContentEnd(params: PositionParams): number {
  const { index, text } = params;

  return findRunStart({ characters: YAML_WHITESPACE, index, text });
}

/** Find how far a position's line is indented, as spaces. */
export function readIndent(params: PositionParams): string {
  const { index, text } = params;
  const beforeNode = text.slice(readLineStart(params), index);

  // The parser starts a mapping after its first key's anchor or tag, which
  // the new line's indent must not count.
  const properties = /(?:[!&]\S*[\t ]+)+$/u.exec(beforeNode)?.[0] ?? "";

  return " ".repeat(readColumn(params) - properties.length);
}

/** Read the line break that starts at a line end `findLineEnd` found. */
export function readLineBreak(params: PositionParams): string {
  const { index, text } = params;

  return text.startsWith(CRLF, index) ? CRLF : LF;
}

/** Find where the line holding a position starts. */
export function readLineStart(params: PositionParams): number {
  const { index, text } = params;

  return text.lastIndexOf("\n", index - 1) + 1;
}

/** Find how far a position sits from the start of its line. */
function readColumn(params: PositionParams): number {
  return params.index - readLineStart(params);
}
