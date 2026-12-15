/*
 * Which of a record's body is code, as `readBlockLines` reads its blocks:
 * fenced and indented code in any container, an HTML block's text kept as
 * written, such as `<pre>`'s, and inline code spans, so a reader never takes
 * text quoted in code as the body's own.
 *
 * - Masking keeps every offset, so a position found in the masked text is
 *   the same position in the original.
 *
 * - A code line is blanked from where its code starts, so a container's
 *   markers before it, such as a quote's `>`, stay as written.
 */

import { type BlockLine, readBlockLines } from "./markdown-blocks.ts";
import { splitLines } from "./markdown.ts";

/** A run of backticks, which opens or closes an inline code span. */
const BACKTICKS = /`+/gu;

/**
 * Say of each line whether it's fenced code, its fence lines included, as
 * `maskFences` blanks it, a blank line inside a fence too.
 *
 * @example `listFencedLines(text)` // [false, true, true, true]
 */
export function listFencedLines(body: string): boolean[] {
  return readBlockLines(body).map(isFenced);
}

/**
 * List the 0-based line each fenced code block opens on, as
 * `listFencedLines` reads the fences.
 *
 * @example `listFenceStarts(text)` // [0, 4]
 */
export function listFenceStarts(body: string): number[] {
  return readBlockLines(body).flatMap(({ code }, index) =>
    code?.kind === "opening" ? [index] : []
  );
}

/**
 * Blank out fenced and indented code, an HTML block's text kept as written
 * and inline code spans, keeping every offset, so nothing quoted in code is
 * read as the body's own.
 *
 * - An inline span closes at the next run of as many backticks on the same
 *   line; one with no closing run is plain text, as CommonMark reads it.
 */
export function maskCode(body: string): string {
  return maskLines({ body, isMasked: (line) => line.code !== undefined });
}

/**
 * Blank out the lines of fenced code, keeping every offset, so nothing
 * quoted in it is read as the body's own.
 */
export function maskFences(body: string): string {
  return maskLines({ body, isMasked: isFenced, shouldMaskInline: false });
}

/** Whether a line is fenced code, its fence lines included. */
function isFenced(line: BlockLine): boolean {
  return line.code?.kind === "fenced" || line.code?.kind === "opening";
}

/** Blank out the inline code spans on one line, keeping every offset. */
function maskInlineCode(content: string): string {
  const runs = [...content.matchAll(BACKTICKS)];
  let masked = content;

  for (let open = 0; open < runs.length; open += 1) {
    const opening = runs[open];
    const closeAt = runs.findIndex(
      (run, index) => index > open && run[0].length === opening?.[0].length
    );
    const closing = runs[closeAt];

    if (opening !== undefined && closing !== undefined) {
      const end = closing.index + closing[0].length;

      masked = `${masked.slice(0, opening.index)}${" ".repeat(end - opening.index)}${masked.slice(end)}`;
      open = closeAt;
    }
  }

  return masked;
}

/**
 * Blank out each code line a test picks, from where its code starts, and
 * each other line's inline code unless told not to.
 */
function maskLines(params: {
  /** The body. @example `"    code\n"` */
  body: string;

  /** Whether a line's code is blanked. @example `(line) => true` */
  isMasked: (line: BlockLine) => boolean;

  /** Whether inline code spans are blanked too. @example true */
  shouldMaskInline?: boolean;
}): string {
  const { body, isMasked, shouldMaskInline = true } = params;
  const blocks = readBlockLines(body);

  return splitLines(body)
    .map(({ content, ending }, index) => {
      const block = blocks[index];

      // A blank line inside indented code takes the code's start, which
      // may lie past its own end.
      const start = Math.min(block?.code?.start ?? 0, content.length);

      if (block !== undefined && isMasked(block)) {
        return `${content.slice(0, start)}${" ".repeat(content.length - start)}${ending}`;
      }

      return `${shouldMaskInline ? maskInlineCode(content) : content}${ending}`;
    })
    .join("");
}
