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
        isBlank: false,
        isInDefinition: false,
        isInHtmlBlock: false,
        isInOpenTag: false,
        line: 4,
        offset: 26,
        raw: "See `#1`.",
      },
      {
        inline: "Done.",
        isBlank: false,
        isInDefinition: false,
        isInHtmlBlock: false,
        isInOpenTag: false,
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

  test("counts a byte order mark as the file's, not its first line's", () => {
    // Given - a body with a byte order mark and no frontmatter
    const text = "\uFEFFSee #12.";

    // When - reading its lines
    const [first] = readMarkdownLines(text);

    // Then - the line starts after the mark
    expect(first).toMatchObject({ line: 1, offset: 1, raw: "See #12." });
  });

  test("ends a comment inside a paragraph at a blank line", () => {
    // Given - a comment opened mid-line and never closed
    const text = "Write <!-- to open one.\n\nSee #12.\n";

    // When - reading its lines
    const inline = readMarkdownLines(text).map((line) => line.inline);

    // Then - the text after the blank line is read
    expect(inline).toStrictEqual(["Write                  ", "", "See #12."]);
  });

  test.each([
    {
      description: "text that only looks like a tag's start",
      expected: [true],
      text: "When count <limit we see #12.\n",
    },
    {
      description: "a tag over two lines, up to its >",
      expected: [true, true, false],
      text: '<img src="a.png"\n alt="#12"> done\nSee #13\n',
    },
    {
      description: "a tag over three lines, up to its >",
      expected: [true, true, true],
      text: '<img src="a.png"\n alt="#12"\n title="x">\n',
    },
    {
      description: "a tag left open, up to a blank line",
      expected: [true, false, false],
      text: "<img src=a.png\n\nSee #12\n",
    },
  ])("keeps $description as written, marked open", ({ expected, text }) => {
    // When - reading its lines
    const lines = readMarkdownLines(text);

    // Then - nothing blanked, and which lines a tag left open touches
    expect(lines.map(({ inline, raw }) => inline === raw)).toStrictEqual(
      expected.map(() => true)
    );

    expect(lines.map(({ isInOpenTag }) => isInOpenTag)).toStrictEqual(expected);
  });

  test.each([
    {
      description: "a list item's comment, at the item's end",
      expected: ["- ", "#5", "-->"],
      text: "- <!--\n#5\n-->\n",
    },
    {
      description: "a comment in a paragraph, where an HTML block starts",
      expected: ["Text", "", "#5"],
      text: "Text <!-- a\n<div>\n#5\n",
    },
  ])("ends $description", ({ expected, text }) => {
    // When - reading its lines
    const inline = readMarkdownLines(text).map((line) => line.inline.trimEnd());

    // Then - the text past the block is read
    expect(inline).toStrictEqual(expected.map((line) => line.trimEnd()));
  });

  test("reads a line of only inline HTML as not blank", () => {
    // Given - a paragraph with a line holding only a tag pair
    const text = "[see\n<span></span>\n#12 here](https://x.test)\n";

    // When - reading its lines
    const lines = readMarkdownLines(text);

    // Then - no line ends the paragraph
    expect(lines.map(({ isBlank }) => isBlank)).toStrictEqual([
      false,
      false,
      false,
    ]);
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
    {
      description: "a quoted block, up to its quote's end",
      expected: [true, true, false],
      text: "> <div>\n> #1\n#2\n",
    },
    {
      description: "a block a masked line of code doesn't end",
      expected: [true, true, true],
      text: "<div>\n`code`\n#1\n",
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
