/*
 * Where a body refers to its footnotes and where it defines them, by
 * offset, so an edit to one can be told from an edit to the claim beside it.
 *
 * - A definition is `[^label]:` opening a block: first in the body, after a
 *   blank line, or right after another definition. One anywhere else is read
 *   as a reference, and so stays part of the prose.
 *
 * - It runs to the next blank line or definition. One a later indented
 *   paragraph continues isn't `isWhole`, since taking it out would leave that
 *   paragraph behind.
 *
 * - Nothing quoted in code is read as either.
 */

import { readBlockLines } from "./markdown-blocks.ts";
import { maskCode } from "./markdown-code.ts";
import { splitLines } from "./markdown.ts";

/** A footnote's definition in a body. */
export type FootnoteDefinition = {
  /** Where it ends in the body, its last line break apart. @example 42 */
  end: number;

  /** Whether no later paragraph continues it. @example true */
  isWhole: boolean;

  /** Its label, without the `[^` and `]`. @example "a" */
  label: string;

  /** Where it starts in the body. @example 20 */
  start: number;

  /** Where its text starts, past its `[^label]:`. @example 25 */
  textStart: number;
};

/** A footnote reference outside any definition. */
export type FootnoteReference = {
  /** Its label, without the `[^` and `]`. @example "a" */
  label: string;

  /** Where the label starts in the body, past the `[^`. @example 12 */
  start: number;
};

/** What opens a footnote's definition, as `readFootnotes` reads one. */
const DEFINITION = /^ {0,3}\[\^(?<label>[^\s\]]+)\]:/u;

/** A footnote reference whose `[` isn't escaped, its label apart. */
const REFERENCE = /(?<=(?<!\\)\[\^)[^\s\]]+(?=\])/gu;

/** Read where a body refers to its footnotes and where it defines them. */
export function readFootnoteBlocks(body: string): {
  /** Its definitions, in order. @example `[{ label: "a", … }]` */
  definitions: FootnoteDefinition[];

  /** Its references, in order. @example `[{ label: "a", start: 12 }]` */
  references: FootnoteReference[];
} {
  const masked = maskCode(body);
  const blocks = readBlockLines(body);
  const definitions: FootnoteDefinition[] = [];
  const references: FootnoteReference[] = [];
  let canOpen = true;
  let isOpen = false;
  let offset = 0;

  for (const [index, { content, ending }] of splitLines(body).entries()) {
    const start = offset;
    const end = start + content.length;
    const prose = masked.slice(start, end);
    const opening = DEFINITION.exec(prose);
    const label = opening?.groups?.label;
    const last = definitions.at(-1);

    offset = end + ending.length;

    if (content.trim() === "") {
      canOpen = true;
      isOpen = false;
    } else if (
      opening !== null &&
      label !== undefined &&
      canOpen &&
      blocks[index]?.htmlStart === undefined
    ) {
      definitions.push({
        end,
        isWhole: true,
        label,
        start,
        textStart: start + opening[0].length,
      });

      isOpen = true;
    } else if (isOpen && last !== undefined) {
      last.end = end;
    } else {
      if (last !== undefined && canOpen && /^[\t ]/u.test(content)) {
        last.isWhole = false;
      }

      canOpen = false;

      references.push(
        ...[...prose.matchAll(REFERENCE)].map((match) => ({
          label: match[0],
          start: start + match.index,
        }))
      );
    }
  }

  return { definitions, references };
}
