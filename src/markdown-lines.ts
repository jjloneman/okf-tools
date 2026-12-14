/*
 * A record's body read line by line as Markdown sees it: code, HTML tags and
 * HTML comments blanked out, and whether each line is inside an HTML block,
 * whose text Markdown passes through unread.
 *
 * - Masking keeps every offset, so a position found in a masked line is the
 *   same position in the text as written.
 */
import { findBodyStart, maskCode, splitLines } from "./markdown.ts";

/** What a line's HTML leaves open past it: a comment or a tag, or nothing. */
export type HtmlOpen = "comment" | "tag" | undefined;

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

  /** Whether it's inside an HTML block. @example false */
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

/** An HTML tag, not an autolink, closed on its line. */
const HTML_TAG = /<\/?[a-z][\da-z-]*(?=[\s/>])[^<>]*>/giu;

/** An HTML tag left open at the end of its line, which may run on past it. */
const OPEN_TAG = /<\/?[a-z][\da-z-]*(?:\s[^<>]*)?$/iu;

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
 * Read a body's lines, each with code, HTML tags and HTML comments blanked
 * out, and whether it's inside an HTML block, which Markdown doesn't read.
 *
 * - A block a tag opens ends at a blank line, and one a comment opens ends
 *   at the line that closes it, as CommonMark reads them.
 *
 * - A comment or a tag inside a paragraph ends with it, at a blank line,
 *   since inline HTML can't run past one.
 *
 * - Masking keeps every offset, so each line's offset in the text is the
 *   sum of the lengths before it.
 */
export function readMarkdownLines(text: string): MarkdownLine[] {
  const bodyStart = findBodyStart(text);
  const firstLine = text.slice(0, bodyStart).split("\n").length;
  let block: "blank" | "comment" | undefined;
  let open: HtmlOpen;
  let offset = bodyStart;

  return splitLines(maskCode(text.slice(bodyStart))).map(
    ({ content, ending }, index) => {
      const start = offset;
      const isBlank = content.trim() === "";

      offset += content.length + ending.length;

      if (isBlank) {
        block = block === "comment" ? block : undefined;
        open = block === "comment" ? open : undefined;
      }

      if (block === undefined && open === undefined) {
        if (HTML_COMMENT_START.test(content)) {
          block = "comment";
        } else if (HTML_BLOCK_START.test(content)) {
          block = "blank";
        }
      }

      const isInHtmlBlock = block !== undefined;
      const html = maskHtml({ content, open });

      open = html.open;

      if (block === "comment" && open !== "comment") {
        block = undefined;
      }

      return {
        inline: html.masked,
        isBlank,
        isInHtmlBlock,
        isInOpenTag: html.isInOpenTag,
        line: firstLine + index,
        offset: start,
        raw: text.slice(start, start + content.length),
      };
    }
  );
}

/**
 * Blank out a line's HTML, its closed tags and its comments, keeping every
 * offset, and say what it leaves open past the line.
 */
function maskHtml(params: {
  /** The line. @example `"<!-- #12 -->"` */
  content: string;

  /** What an earlier line left open. @example undefined */
  open: HtmlOpen;
}): {
  /** Whether part of it is inside a tag left open. @example false */
  isInOpenTag: boolean;

  /** The line with its HTML blanked out. @example "            " */
  masked: string;

  /** What it leaves open at its end. @example "comment" */
  open: HtmlOpen;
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

      const tagOpen: HtmlOpen = OPEN_TAG.test(text) ? "tag" : undefined;

      masked += text;
      open = comment === -1 ? tagOpen : "comment";
      isInOpenTag ||= open === "tag";
      index = end;
    }
  }

  return { isInOpenTag, masked, open };
}
