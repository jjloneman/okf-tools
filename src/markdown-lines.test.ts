import { describe, expect, test } from "vitest";

import { readMarkdownLines } from "./markdown-lines.ts";

describe("readMarkdownLines", () => {
  test("reads each body line with its offset and line as written", () => {
    // Given - a record with CRLF line endings and inline code
    const text = "---\r\ntype: Decision\r\n---\r\nSee `#1`.\r\nDone.";

    // When - reading its lines
    const lines = readMarkdownLines(text);

    // Then - code blanked, each line at its own offset, without its break
    expect(lines).toStrictEqual([
      {
        inline: "See     .",
        isInHtmlBlock: false,
        line: 4,
        offset: 26,
        raw: "See `#1`.",
      },
      {
        inline: "Done.",
        isInHtmlBlock: false,
        line: 5,
        offset: 37,
        raw: "Done.",
      },
    ]);
    expect(text.slice(26, 35)).toBe("See `#1`.");
  });

  test("blanks out tags and comments, one running across lines", () => {
    // Given - inline HTML, and a comment that opens mid-line
    const text = "See <b>#1</b>. <!-- #2\n#3 --> #4\n";

    // When - reading its lines
    const inline = readMarkdownLines(text).map((line) => line.inline);

    // Then - only the text outside them is left
    expect(inline).toStrictEqual(["See    #1    .        ", "       #4"]);
  });

  test.each([
    {
      description: "a block a tag opens, up to a blank line",
      expected: [true, true, false, false],
      text: "<div>\nSee #1\n\nSee #2\n",
    },
    {
      description: "a block a comment opens, up to the line that closes it",
      expected: [true, true, false],
      text: "<!--\n#1 -->\nSee #2\n",
    },
    {
      description: "a tag inside a paragraph, which opens no block",
      expected: [false, false],
      text: "See\n<b>#1</b> too\n",
    },
  ])("marks the lines of $description", ({ expected, text }) => {
    // When - reading its lines
    const lines = readMarkdownLines(text);

    // Then - which lines are inside an HTML block
    expect(lines.map(({ isInHtmlBlock }) => isInHtmlBlock)).toStrictEqual(
      expected
    );
  });
});
