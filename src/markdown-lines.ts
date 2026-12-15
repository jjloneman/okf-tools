/*
 * A record's body read line by line as Markdown sees it: code, HTML tags and
 * HTML comments blanked out, and whether each line is inside an HTML block,
 * whose text Markdown passes through unread.
 *
 * - Masking keeps every offset, so a position found in a masked line is the
 *   same position in the text as written.
 */

import { readBlockLines } from "./markdown-blocks.ts";
import { maskCode } from "./markdown-code.ts";
import { findBodyStart, splitLines } from "./markdown.ts";

/** A line of a record's body, with what Markdown reads of it. */
export type MarkdownLine = {
  /**
   * The line with code, HTML tags and HTML comments blanked out.
   *
   * @example "See    #12    ."
   */
  inline: string;

  /**
   * Whether it's blank once its code is blanked out, which ends a paragraph.
   *
   * @example false
   */
  isBlank: boolean;

  /**
   * Whether it's part of a link reference definition, as `readBlockLines`
   * reads one, its title's lines included.
   *
   * @example false
   */
  isInDefinition: boolean;

  /**
   * Whether it's inside an HTML block, as `readBlockLines` reads one.
   *
   * @example false
   */
  isInHtmlBlock: boolean;

  /**
   * Whether part of it is inside an HTML tag that runs past its line, which
   * it leaves as written, since it can't tell such a tag from text for sure.
   *
   * @example false
   */
  isInOpenTag: boolean;

  /** The 1-based line of the file it came from. @example 12 */
  line: number;

  /** The offset of its start in the file's text. @example 214 */
  offset: number;

  /** The line as written. @example "See <b>#12</b>." */
  raw: string;
};

/** What a line's HTML leaves open past it: a comment or a tag, or nothing. */
type InlineOpen = "comment" | "tag" | undefined;

/** An HTML tag, not an autolink, closed on its line. */
const HTML_TAG = /<\/?[a-z][\da-z-]*(?=[\s/>])[^<>]*>/giu;

/** An HTML tag left open at the end of its line, which may run on past it. */
const OPEN_TAG = /<\/?[a-z][\da-z-]*(?:\s[^<>]*)?$/iu;

/**
 * Read a body's lines, each with code, HTML tags and HTML comments blanked
 * out, and whether it's inside an HTML block, which Markdown doesn't read.
 *
 * - A comment or a tag left open ends with the block it's in: an HTML
 *   block's last line, or a paragraph's, at a blank line or where an HTML
 *   block interrupts it.
 *
 * - Masking keeps every offset, so each line's offset in the text is the
 *   sum of the lengths before it.
 */
export function readMarkdownLines(text: string): MarkdownLine[] {
  const bodyStart = findBodyStart(text);
  const firstLine = text.slice(0, bodyStart).split("\n").length;
  const body = text.slice(bodyStart);
  const blocks = readBlockLines(body);
  let open: InlineOpen;
  let offset = bodyStart;

  return splitLines(maskCode(body)).map(({ content, ending }, index) => {
    const start = offset;
    const isBlank = content.trim() === "";
    const htmlStart = blocks[index]?.htmlStart;
    const isInHtmlBlock = htmlStart !== undefined;

    offset += content.length + ending.length;

    if (
      htmlStart !== blocks[index - 1]?.htmlStart ||
      (isBlank && !isInHtmlBlock)
    ) {
      open = undefined;
    }

    const html = maskHtml({ content, open });

    open = html.open;

    return {
      inline: html.masked,
      isBlank,
      isInDefinition: blocks[index]?.isInDefinition === true,
      isInHtmlBlock,
      isInOpenTag: html.isInOpenTag,
      line: firstLine + index,
      offset: start,
      raw: text.slice(start, start + content.length),
    };
  });
}

/**
 * Blank out a line's HTML, its closed tags and its comments, keeping every
 * offset, and say what it leaves open past the line.
 */
function maskHtml(params: {
  /** The line. @example `"<!-- #12 -->"` */
  content: string;

  /** What an earlier line left open. @example undefined */
  open: InlineOpen;
}): {
  /** Whether part of it is inside a tag left open. @example false */
  isInOpenTag: boolean;

  /** The line with its HTML blanked out. @example "            " */
  masked: string;

  /** What it leaves open at its end. @example "comment" */
  open: InlineOpen;
} {
  const { content } = params;
  let { open } = params;
  let isInOpenTag = false;
  let masked = "";
  let index = 0;

  while (index < content.length) {
    if (open === "comment") {
      const close = content.indexOf("-->", index);
      const end = close === -1 ? content.length : close + "-->".length;

      masked += " ".repeat(end - index);
      open = close === -1 ? open : undefined;
      index = end;
    } else if (open === "tag") {
      const close = content.indexOf(">", index);
      const end = close === -1 ? content.length : close + 1;

      masked += content.slice(index, end);
      isInOpenTag = true;
      open = close === -1 ? open : undefined;
      index = end;
    } else {
      const comment = content.indexOf("<!--", index);
      const end = comment === -1 ? content.length : comment;
      const text = content
        .slice(index, end)
        .replaceAll(HTML_TAG, (tag) => " ".repeat(tag.length));

      const tagOpen: InlineOpen = OPEN_TAG.test(text) ? "tag" : undefined;

      masked += text;
      open = comment === -1 ? tagOpen : "comment";
      isInOpenTag ||= open === "tag";
      index = end;
    }
  }

  return { isInOpenTag, masked, open };
}
