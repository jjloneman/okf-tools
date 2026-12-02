/*
 * A record's body read line by line as Markdown sees it: code, HTML tags and
 * HTML comments blanked out, and whether each line is inside an HTML block,
 * whose text Markdown passes through unread.
 *
 * - Masking keeps every offset, so a position found in a masked line is the
 *   same position in the text as written.
 */
import { findBodyStart, maskCode, splitLines } from "./markdown.ts";

/** A line of a record's body, with what Markdown reads of it. */
export type MarkdownLine = {
  /**
   * The line with code, HTML tags and HTML comments blanked out.
   *
   * @example "See    #12    ."
   */
  inline: string;

  /** Whether it's inside an HTML block. @example false */
  isInHtmlBlock: boolean;

  /** The 1-based line of the file it came from. @example 12 */
  line: number;

  /** The offset of its start in the file's text. @example 214 */
  offset: number;

  /** The line as written. @example "See <b>#12</b>." */
  raw: string;
};

/**
 * A line that opens an HTML block, inside which Markdown isn't read: one of
 * CommonMark's block tags, or a whole line of one tag.
 */
const HTML_BLOCK_START =
  /^ {0,3}(?:<\/?(?:address|article|aside|blockquote|body|center|details|dd|dialog|div|dl|dt|figcaption|figure|footer|form|h[1-6]|header|hr|html|li|main|nav|ol|p|pre|script|section|style|summary|table|tbody|td|textarea|tfoot|th|thead|tr|ul)(?=[\s/>]|$)|<\/?[a-z][\da-z-]*(?:\s[^<>]*)?\/?>\s*$)/iu;

/** A line that opens an HTML comment block, which ends at its `-->`. */
const HTML_COMMENT_START = /^ {0,3}<!--/u;

/** An HTML tag, not an autolink, which may run on past its line. */
const HTML_TAG = /<\/?[a-z][\da-z-]*(?=[\s/>]|$)[^<>]*>?/giu;

/**
 * Read a body's lines, each with code, HTML tags and HTML comments blanked
 * out, and whether it's inside an HTML block, which Markdown doesn't read.
 *
 * - A block a tag opens ends at a blank line, and one a comment opens ends
 *   at the line that closes it, as CommonMark reads them.
 *
 * - Masking keeps every offset, so each line's offset in the text is the
 *   sum of the lengths before it.
 */
export function readMarkdownLines(text: string): MarkdownLine[] {
  const bodyStart = findBodyStart(text);
  const firstLine = text.slice(0, bodyStart).split("\n").length;
  let block: "blank" | "comment" | undefined;
  let isInComment = false;
  let offset = bodyStart;

  return splitLines(maskCode(text.slice(bodyStart))).map(
    ({ content, ending }, index) => {
      const start = offset;

      offset += content.length + ending.length;

      if (block === "blank" && content.trim() === "") {
        block = undefined;
      }

      if (block === undefined && !isInComment) {
        if (HTML_COMMENT_START.test(content)) {
          block = "comment";
        } else if (HTML_BLOCK_START.test(content)) {
          block = "blank";
        }
      }

      const isInHtmlBlock = block !== undefined;
      const html = maskHtml({ content, isInComment });

      isInComment = html.isInComment;

      if (block === "comment" && !isInComment) {
        block = undefined;
      }

      return {
        inline: html.masked,
        isInHtmlBlock,
        line: firstLine + index,
        offset: start,
        raw: text.slice(start, start + content.length),
      };
    }
  );
}

/**
 * Blank out a line's HTML, its tags and its comments, keeping every offset,
 * and say whether a comment runs on past it.
 */
function maskHtml(params: {
  /** The line. @example `"<!-- #12 -->"` */
  content: string;

  /** Whether a comment from an earlier line is still open. @example false */
  isInComment: boolean;
}): {
  /** Whether a comment is still open at its end. @example false */
  isInComment: boolean;

  /** The line with its HTML blanked out. @example "            " */
  masked: string;
} {
  const { content } = params;
  let { isInComment } = params;
  let masked = "";
  let index = 0;

  while (index < content.length) {
    if (isInComment) {
      const close = content.indexOf("-->", index);
      const end = close === -1 ? content.length : close + "-->".length;

      masked += " ".repeat(end - index);
      isInComment = close === -1;
      index = end;
    } else {
      const open = content.indexOf("<!--", index);
      const end = open === -1 ? content.length : open;

      masked += content
        .slice(index, end)
        .replaceAll(HTML_TAG, (tag) => " ".repeat(tag.length));
      isInComment = open !== -1;
      index = end;
    }
  }

  return { isInComment, masked };
}
