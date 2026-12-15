import { describe, expect, test } from "vitest";

import {
  endsAtBlankLine,
  endsHtmlBlock,
  type HtmlKind,
  isVerbatimHtml,
  readHtmlBlockStart,
} from "./markdown-html.ts";

/** Every kind of HTML block. */
const KINDS: readonly HtmlKind[] = [
  "cdata",
  "comment",
  "declaration",
  "instruction",
  "line",
  "raw",
  "tag",
];

describe("readHtmlBlockStart", () => {
  test.each([
    { content: "<!-- a", description: "a comment", opens: "comment" },
    { content: "<div>", description: "a block tag", opens: "tag" },
    { content: "<track/>", description: "a closed block tag", opens: "tag" },
    { content: "<STYLE", description: "an unfinished raw tag", opens: "raw" },
    { content: "<pre class=a>", description: "a raw tag", opens: "raw" },
    { content: "<prefix>", description: "a longer tag", opens: "line" },
    { content: "<span>", description: "a line of one tag", opens: "line" },
    { content: "</pre>", description: "a raw text's end", opens: "line" },
    { content: "<b>a</b>", description: "inline HTML", opens: undefined },
    { content: "<divide", description: "a longer name", opens: undefined },
    { content: "<?php", description: "an instruction", opens: "instruction" },
    { content: "<!X", description: "a declaration", opens: "declaration" },
    {
      content: "<!doctype html>",
      description: "a lowercase declaration (§4.6)",
      opens: "declaration",
    },
    { content: "<![CDATA[ a", description: "a CDATA section", opens: "cdata" },
    { content: "<![cdata[", description: "lowercase cdata", opens: undefined },
    { content: "<!1>", description: "a digit after <!", opens: undefined },
  ])("reads $description", ({ content, opens }) => {
    // Given - a line of HTML

    // When - reading the block it opens
    const read = readHtmlBlockStart(content);

    // Then - it opens what CommonMark reads
    expect(read).toBe(opens);
  });
});

describe("endsHtmlBlock", () => {
  test.each([
    { ends: true, kind: "comment" as const, rest: "--> after" },
    { ends: false, kind: "comment" as const, rest: "more" },
    { ends: true, kind: "raw" as const, rest: "x</PRE> after" },
    { ends: true, kind: "raw" as const, rest: "</script>" },
    { ends: false, kind: "raw" as const, rest: "</div>" },
    { ends: true, kind: "instruction" as const, rest: "a ?>" },
    { ends: false, kind: "instruction" as const, rest: "a >" },
    { ends: true, kind: "declaration" as const, rest: "a > b" },
    { ends: true, kind: "cdata" as const, rest: "]]>" },
    { ends: false, kind: "cdata" as const, rest: "] ]>" },
    { ends: false, kind: "tag" as const, rest: "</div> -->" },
    { ends: false, kind: "line" as const, rest: "</span>" },
  ])("says $ends for a $kind block at $rest", ({ ends, kind, rest }) => {
    // When/Then - whether the block ends on the line
    expect(endsHtmlBlock({ kind, rest })).toBe(ends);
  });
});

describe("endsAtBlankLine", () => {
  test("says which kinds a blank line ends", () => {
    // When/Then - a tag's alone, a raw one's apart (§4.6)
    expect(KINDS.filter(endsAtBlankLine)).toStrictEqual(["line", "tag"]);
  });
});

describe("isVerbatimHtml", () => {
  test("says which kinds keep their text as written", () => {
    // When/Then - not a comment's, nor a tag's that Markdown can follow
    expect(KINDS.filter(isVerbatimHtml)).toStrictEqual([
      "cdata",
      "declaration",
      "instruction",
      "raw",
    ]);
  });
});
