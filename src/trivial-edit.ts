/*
 * Whether two versions of a record's body differ only by a trivial edit,
 * which OKF v0.3 §5.2 says doesn't change `generated.at`: formatting,
 * whitespace, or link repair.
 *
 * - Each body is normalized, then the two are compared exactly, so a
 *   change to any word, code, heading level or footnote still counts.
 *
 * - Link repair drops each inline link target `listTargets` finds, the
 *   ones `okf mv` and `okf migrate` rewrite, each link reference
 *   definition that starts a block, its title apart, and the brackets
 *   around link text, so linking text already there, as `okf format` links
 *   an issue, is trivial too.
 *
 * - Formatting is the Markdown markup a formatter rewrites: emphasis
 *   delimiters, escapes, bullet markers, setext headings, thematic breaks,
 *   table rules and the spaces around a table's pipes.
 *
 * - Whitespace is every run of it in prose, line breaks included; fenced
 *   and indented code, and an HTML block's text kept as written, such as
 *   `<pre>`'s, keep their lines and their indentation, since there it can
 *   change what they mean.
 *
 * - A whole record's frontmatter must mean the same, by the YAML 1.2 core
 *   schema and as text, so a value quoted where it wasn't, as `okf format`
 *   quotes it, is formatting too, and so are the order of its keys and its
 *   YAML comments, which change no value.
 */

import { splitFrontmatter } from "./frontmatter/fence.ts";
import { isSameMeaning } from "./frontmatter/meaning.ts";
import {
  type BlockLine,
  findDefinitions,
  readBlockLines,
  readCodeText,
} from "./markdown-blocks.ts";
import { maskCode } from "./markdown-code.ts";
import { findBodyStart, splitLines } from "./markdown.ts";
import { listTargets } from "./migrate-paths.ts";

/** Stands for one character of inline code while prose is normalized. */
const CODE_MARK = "\uE000";

/** A blockquote's markers, at the start of a line. */
const QUOTE_MARKERS = /^[\t ]*(?:>[\t ]?)+/gmu;

/** What an inline link leaves once its target is dropped: `](` and `)`. */
const EMPTY_DESTINATION = /\]\([\t ]*\)/gu;

/**
 * A full or collapsed reference's label, after the link text's `]`; a
 * footnote reference after another isn't one.
 */
const REFERENCE_LABEL = /(?<=\])\[(?!\^)(?:\\.|[^\n\\\]])*\]/gu;

/** A backslash escape of ASCII punctuation, or a hard line break. */
const ESCAPE = /\\(?<escaped>[!-/:-@[-`{-~]|(?=\n))/gu;

/** A footnote reference, kept whole, or a link text's bracket, dropped. */
const BRACKET = /\[\^[^\s\]]+\]|[[\]]/gu;

/** A setext heading: a line of text, then a line of `=` or `-`. */
const SETEXT_HEADING =
  /^(?<text>[\t ]*\S[^\n]*)\n {0,3}(?<rule>=+|-+)[\t ]*$/gmu;

/** A thematic break: three or more `-`, `*` or `_`, spaced or not. */
const THEMATIC_BREAK = /^ {0,3}(?<mark>[*_-])(?:[\t ]*\k<mark>){2,}[\t ]*$/gmu;

/** A table's delimiter row, such as `| :--- | ---: |`. */
const TABLE_RULE =
  /^[\t ]*\|?(?:[\t ]*:?-+:?[\t ]*\|)+(?:[\t ]*:?-+:?[\t ]*)?$/gmu;

/** A bullet list item's marker, at the start of its line. */
const BULLET = /^(?<indent>[\t ]*)[*+-](?=[\t ]|$)/gmu;

/** A run of emphasis delimiters. */
const DELIMITER_RUN = /[*_]+/gu;

/** A letter or a digit, which a delimiter inside a word sits between. */
const WORD_CHARACTER = /[\p{L}\p{N}]/u;

/** A run of whitespace, line breaks included. */
const WHITESPACE = /\s+/gu;

/** A table pipe and the space around it. */
const PIPE = / ?\| ?/gu;

/**
 * Whether two versions of a body differ only by formatting, whitespace or
 * link repair (OKF v0.3 §5.2), which keeps `generated.at`.
 */
export function isTrivialEdit(params: {
  /** The body after the edit. @example "See [a](new/a.md)." */
  after: string;

  /** The body before it. @example "See [a](a.md)." */
  before: string;
}): boolean {
  return normalizeBody(params.before) === normalizeBody(params.after);
}

/**
 * Whether two versions of a whole record differ only by a trivial edit: the
 * frontmatter, before the body, must be the same, or mean the same, and the
 * body differ only by a trivial edit.
 */
export function isTrivialRecordEdit(params: {
  /** The record after the edit. @example `"---\ntype: Decision\n---\nB\n"` */
  after: string;

  /** The record before it. @example `"---\ntype: Decision\n---\nA\n"` */
  before: string;
}): boolean {
  const { after, before } = params;
  const afterStart = findBodyStart(after);
  const beforeStart = findBodyStart(before);

  return (
    isSameHead({
      after: after.slice(0, afterStart),
      before: before.slice(0, beforeStart),
    }) &&
    isTrivialEdit({
      after: after.slice(afterStart),
      before: before.slice(beforeStart),
    })
  );
}

/**
 * Normalize a body for `isTrivialEdit`: prose with its markup, link
 * targets and whitespace dropped, and each line of code kept, its trailing
 * whitespace apart, each on a line of its own.
 *
 * - Code keeps only what's past its container, such as a list item's
 *   content or a quote's `>`, and a fence's lines only what's past its own
 *   indentation, so a list re-indented by a formatter still reads alike.
 */
export function normalizeBody(body: string): string {
  const text = body.replaceAll("\r\n", "\n");
  const masked = maskCode(text);
  const blocks = readBlockLines(text);
  const isDropped = findDropped({ blocks, masked, text });
  const pieces: string[] = [];
  let proseStart = 0;
  let offset = 0;

  // Prose between two code lines is often only a blank line, which leaves
  // nothing, while a code line is kept even when it's blank.
  const flushProse = (end: number): void => {
    const normalized = normalizeProse({
      isDropped: isDropped.slice(proseStart, end),
      masked: masked.slice(proseStart, end),
      prose: text.slice(proseStart, end),
    });

    if (normalized !== "") {
      pieces.push(normalized);
    }
  };

  for (const [index, line] of splitLines(text).entries()) {
    const start = offset;
    const code = blocks[index]?.code;

    offset += line.content.length + line.ending.length;

    if (code !== undefined) {
      // What sits before the code on its line, such as an ordered item's
      // number, is read as prose, as it is on a line of text.
      flushProse(start + Math.min(code.start, line.content.length));
      pieces.push(readCodeText({ code, content: line.content }).trimEnd());

      proseStart = offset;
    }
  }

  flushProse(offset);

  return pieces.join("\n");
}

/**
 * Drop a run of emphasis delimiters, unless it stands alone between spaces,
 * as a literal `*` does, or sits inside a word, as `snake_case`'s `_` does.
 */
function dropDelimiters(text: string): string {
  return text.replaceAll(
    DELIMITER_RUN,
    (run: string, offset: number, whole: string) => {
      const before = whole.charAt(offset - 1);
      const after = whole.charAt(offset + run.length);
      const isAlone = isBlank(before) && isBlank(after);
      const isInWord =
        WORD_CHARACTER.test(before) && WORD_CHARACTER.test(after);

      return isAlone || isInWord ? run : "";
    }
  );
}

/**
 * Say of each character of a body whether link repair drops it: each link
 * reference definition that starts a block, its title apart, each full or
 * collapsed reference's label, and each inline link's target.
 *
 * - A definition can't interrupt a paragraph, where a re-wrap can put a
 *   line such as `[#92]: no` that only looks like one, as `readBlockLines`
 *   reads it.
 */
function findDropped(params: {
  /** The body's lines, as `readBlockLines` reads them. @example `[…]` */
  blocks: readonly BlockLine[];

  /** The body with its code blanked out. @example `"See [a](a.md).\n"` */
  masked: string;

  /** The body as written. @example `"See [a](a.md).\n"` */
  text: string;
}): boolean[] {
  const { blocks, masked, text } = params;
  const isDropped = Array.from({ length: masked.length }, () => false);
  const drop = (start: number, length: number): void => {
    isDropped.fill(true, start, start + length);
  };

  for (const { length, start } of findDefinitions(blocks)) {
    drop(start, length);
  }

  // Dropped here, not with the markup below, so inline code in a label
  // goes with it rather than shifting the code after it.
  for (const match of masked.matchAll(REFERENCE_LABEL)) {
    drop(match.index, match[0].length);
  }

  // A reference's target goes with its whole definition, above.
  for (const { start, target } of listTargets({ body: text, masked })) {
    if (isInlineTarget({ masked, start })) {
      drop(start, target.length);
    }
  }

  return isDropped;
}

/** Whether a character is whitespace, or none, at either end of the text. */
function isBlank(character: string): boolean {
  return character.trim() === "";
}

/** Whether a link target follows `](`, as an inline link's does. */
function isInlineTarget(params: {
  /** The text with its code masked. @example "See [a](a.md)." */
  masked: string;

  /** Where the target starts. @example 8 */
  start: number;
}): boolean {
  const { masked, start } = params;
  let index = start;

  while (
    masked.charAt(index - 1) === " " ||
    masked.charAt(index - 1) === "\t"
  ) {
    index -= 1;
  }

  return index >= 2 && masked.slice(index - 2, index) === "](";
}

/**
 * Whether two records' heads, the text before the body, are the same, or
 * hold frontmatter that means the same, written apart.
 */
function isSameHead(params: {
  /** The head after the edit. @example `'---\ntitle: "A"\n---\n'` */
  after: string;

  /** The head before it. @example `"---\ntitle: A\n---\n"` */
  before: string;
}): boolean {
  const { after, before } = params;
  const afterBlock = splitFrontmatter(after);
  const beforeBlock = splitFrontmatter(before);

  return (
    after === before ||
    (afterBlock !== undefined &&
      beforeBlock !== undefined &&
      isSameMeaning({ left: afterBlock.text, right: beforeBlock.text }))
  );
}

/**
 * Normalize prose: drop what link repair dropped, then markup, then
 * collapse whitespace, keeping inline code's characters as written.
 */
function normalizeProse(params: {
  /** Which of its characters link repair drops. @example `[false, …]` */
  isDropped: readonly boolean[];

  /** The prose with its code blanked out. @example "Run    ." */
  masked: string;

  /** The prose as written. @example "Run `a`." */
  prose: string;
}): string {
  const { isDropped } = params;

  // Each line ends in a break, so a hard break's `\` on the last reads so.
  const ending = params.prose.endsWith("\n") ? "" : "\n";
  const masked = `${params.masked}${ending}`;
  const prose = `${params.prose}${ending}`;

  // Text that already holds the mark is compared as written.
  if (prose.includes(CODE_MARK)) {
    return prose;
  }

  let code = "";
  let view = "";

  // By UTF-16 offset, as the masks and the matches count.
  for (let index = 0; index < prose.length; index += 1) {
    const character = prose.charAt(index);

    if (isDropped[index] === true) {
      continue;
    }

    if (masked.charAt(index) === character) {
      view += character;
    } else {
      code += character;
      view += CODE_MARK;
    }
  }

  const normalized = dropDelimiters(
    view
      .replaceAll(ESCAPE, (_escape, escaped: string) => escaped)
      .replaceAll(QUOTE_MARKERS, "")
      .replaceAll(EMPTY_DESTINATION, "]")
      .replaceAll(BRACKET, (bracket: string) =>
        bracket.length > 1 ? bracket : ""
      )
      .replaceAll(
        SETEXT_HEADING,
        (_heading, text: string, rule: string) =>
          `${rule.startsWith("=") ? "#" : "##"} ${text.trim()}`
      )
      .replaceAll(THEMATIC_BREAK, "---")
      .replaceAll(TABLE_RULE, (rule: string) => rule.replaceAll(/-+/gu, "-"))
      .replaceAll(BULLET, (_marker, indent: string) => `${indent}-`)
  )
    .replaceAll(WHITESPACE, " ")
    .replaceAll(PIPE, "|")
    .trim();

  let next = 0;

  return normalized.replaceAll(CODE_MARK, () => {
    next += 1;

    return code.charAt(next - 1);
  });
}
