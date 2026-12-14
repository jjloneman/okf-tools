import { describe, expect, test } from "vitest";

import { dropColumns, findLines, readBlockLines } from "./markdown-blocks.ts";

/**
 * Read each line of a body as a short label: `code <indent>` for indented
 * code, `definition` where one starts, and `-` for any other line.
 */
function label(body: string): string[] {
  return readBlockLines(body).map(({ codeIndent, startsDefinition }) => {
    if (codeIndent !== undefined) {
      return `code ${String(codeIndent)}`;
    }

    return startsDefinition ? "definition" : "-";
  });
}

describe("readBlockLines", () => {
  test.each([
    {
      body: "Text\n\n    code\n",
      description: "indented code after a blank line (§4.4)",
      labels: ["-", "-", "code 0"],
    },
    {
      body: "Text\n    more\n",
      description: "an indented line continuing a paragraph",
      labels: ["-", "-"],
    },
    {
      body: "\tcode\n",
      description: "a tab-indented line",
      labels: ["code 0"],
    },
    {
      body: "    a\n\n    b\n\nText\n",
      description: "a blank line between two code lines, not after them",
      labels: ["code 0", "code 0", "code 0", "-", "-"],
    },
    {
      body: "    code\nlazy\n",
      description: "a line after code, which ends it",
      labels: ["code 0", "-"],
    },
    {
      body: "- a\n  - b\n    more b\n",
      description: "a nested item's continuation line (§5.2)",
      labels: ["-", "-", "-"],
    },
    {
      body: "- a\n\n    b\n",
      description: "an item's paragraph after a blank line",
      labels: ["-", "-", "-"],
    },
    {
      body: "- a\n\n      code\n",
      description: "code inside a bullet item",
      labels: ["-", "-", "code 2"],
    },
    {
      body: "1. a\n\n       code\n",
      description: "code inside an ordered item",
      labels: ["-", "-", "code 3"],
    },
    {
      body: "-\n      code\n",
      description: "code after an empty item",
      labels: ["-", "code 2"],
    },
    {
      body: "-      a\n\n      code\n",
      description: "an item whose marker has five spaces after it",
      labels: ["code 0", "code 0", "code 2"],
    },
    {
      body: "-     code\n      more\n",
      description: "an item that opens with code, and its next code line",
      labels: ["code 0", "code 2"],
    },
    {
      body: "-\tfoo\n\n    bar\n",
      description: "an item's paragraph past a tab after its marker",
      labels: ["-", "-", "-"],
    },
    {
      body: "1. First\n   - sub\n2. Second\n\n       code\n",
      description: "code under an ordered sibling after a nested item",
      labels: ["-", "-", "-", "-", "code 3"],
    },
    {
      body: "- a\n  b\n-foo\n\n      code\n",
      description:
        "a marker with no space after it, which continues a paragraph",
      labels: ["-", "-", "-", "-", "code 2"],
    },
    {
      body: "Intro:\n    - first\n\n      more\n",
      description: "an item four columns in, which continues a paragraph",
      labels: ["-", "-", "-", "code 0"],
    },
    {
      body: "- a\n\nText\n\n    code\n",
      description: "code after a list has ended",
      labels: ["-", "-", "-", "-", "code 0"],
    },
    {
      body: "Text\n2. b\n    more\n",
      description: "an ordered item from 2, which can't interrupt a paragraph",
      labels: ["-", "-", "-"],
    },
    {
      body: "- # Heading\n\n      code\n",
      description: "an item holding a heading",
      labels: ["-", "-", "code 2"],
    },
    {
      body: "[^1]: A note.\n\n    More of it.\n\n        code\n",
      description: "a footnote's paragraphs and code",
      labels: ["-", "-", "-", "-", "code 4"],
    },
    {
      body: ">     code\n",
      description: "a blockquote, read as text",
      labels: ["-"],
    },
    {
      body: "<div>\n\n    code\n",
      description: "code after an HTML block",
      labels: ["-", "-", "code 0"],
    },
    {
      body: "<div>\n    text\n",
      description: "a line inside an HTML block",
      labels: ["-", "-"],
    },
    {
      body: "```\n    x\n```\n    code\n",
      description: "fenced code, read as blank lines",
      labels: ["-", "-", "-", "code 0"],
    },
  ])("reads $description", ({ body, labels }) => {
    // Given - a body

    // When - reading its lines
    const read = label(body);

    // Then - each line reads as CommonMark starts its blocks
    expect(read).toStrictEqual(labels);
  });

  test.each([
    {
      body: "[a]: a.md\n",
      description: "on the first line",
      labels: ["definition"],
    },
    {
      body: "Text\n[a]: a.md\n",
      description: "not inside a paragraph (§4.7)",
      labels: ["-", "-"],
    },
    {
      body: "Text\n\n[a]: a.md\n[b]: b.md\n",
      description: "after a blank line, and after another",
      labels: ["-", "-", "definition", "definition"],
    },
    {
      body: "# H\n[a]: a.md\n",
      description: "after an ATX heading",
      labels: ["-", "definition"],
    },
    {
      body: "Text\n===\n[a]: a.md\n",
      description: "after a setext heading",
      labels: ["-", "-", "definition"],
    },
    {
      body: "***\n[a]: a.md\n",
      description: "after a thematic break",
      labels: ["-", "definition"],
    },
    {
      body: "<!-- c -->\n[a]: a.md\n",
      description: "after a one-line HTML comment",
      labels: ["-", "definition"],
    },
    {
      body: "<!--\nc\n-->\n[a]: a.md\n",
      description: "after an HTML comment over several lines",
      labels: ["-", "-", "-", "definition"],
    },
    {
      body: "<!--\n\n[a]: a.md\n-->\n[b]: b.md\n",
      description: "not inside an HTML comment, past a blank line",
      labels: ["-", "-", "-", "-", "definition"],
    },
    {
      body: '[a]: a.md\n  "T"\n[b]: b.md\n',
      description: "after one titled on its next line",
      labels: ["definition", "-", "definition"],
    },
    {
      body: "[a]:\n  a.md\n[b]: b.md\n",
      description: "after one whose target is on its next line",
      labels: ["definition", "-", "definition"],
    },
    {
      body: ">\n[a]: a.md\n",
      description: "after an empty quote line",
      labels: ["-", "definition"],
    },
    {
      body: "> # H\n[a]: a.md\n",
      description: "after a quoted heading",
      labels: ["-", "definition"],
    },
    {
      body: "> quote\n[a]: a.md\n",
      description: "not after a quoted paragraph",
      labels: ["-", "-"],
    },
    {
      body: "-\n[a]: a.md\n",
      description: "after an empty list item",
      labels: ["-", "definition"],
    },
    {
      body: "[^1]: A note.\n[a]: a.md\n",
      description: "not after a footnote's text",
      labels: ["-", "-"],
    },
    {
      body: "[a]: a.md 'T' more\n",
      description: "not with text after its title",
      labels: ["-"],
    },
    {
      body: "    code\n[a]: a.md\n",
      description: "after indented code",
      labels: ["code 0", "definition"],
    },
    {
      body: "Text\n    # Not a heading\n[a]: a.md\n",
      description: "not after a heading four columns in, which is text",
      labels: ["-", "-", "-"],
    },
    {
      body: "- [a]: a.md\n  [b]: b.md\n",
      description: "after a list item that is one",
      labels: ["-", "definition"],
    },
    {
      body: String.raw`[a]: a.md "T \"q\"" ` + "\n[b]: b.md\n",
      description: "after one whose title escapes a quote",
      labels: ["definition", "definition"],
    },
    {
      body:
        String.raw`[a]: a.md 'it\'s'` + "\n" + String.raw`[b]: b.md (a \) b)`,
      description: "with an escape in a single-quoted or parenthesized title",
      labels: ["definition", "definition"],
    },
    {
      body: '[a]: a.md "one\ntwo"\n[b]: b.md\n',
      description: "after one whose title spans two lines",
      labels: ["definition", "-", "definition"],
    },
    {
      body: '[a]: a.md "one\n\ntwo"\n',
      description: "not with a blank line inside its title",
      labels: ["-", "-", "-"],
    },
  ])("starts a definition $description", ({ body, labels }) => {
    // Given - a body with a definition-shaped line

    // When - reading its lines
    const read = label(body);

    // Then - a definition starts only where a block can
    expect(read).toStrictEqual(labels);
  });

  test("gives each line's start, CRLF included", () => {
    // Given - a body with CRLF line endings
    const body = "a\r\n\r\n    b\r\n";

    // When - reading its lines
    const starts = readBlockLines(body).map(({ start }) => start);

    // Then - each start counts the whole line break
    expect(starts).toStrictEqual([0, 3, 5]);
  });

  test("reads an empty body as no lines", () => {
    // Given - no body

    // When - reading it
    const read = readBlockLines("");

    // Then - there are no lines
    expect(read).toStrictEqual([]);
  });
});

describe("dropColumns", () => {
  test.each([
    { columns: 2, content: "      x", description: "spaces", dropped: "    x" },
    { columns: 2, content: "\t  x", description: "a tab", dropped: "    x" },
    { columns: 0, content: "\tx", description: "nothing", dropped: "\tx" },
    {
      columns: 4,
      content: "\t\tx",
      description: "a tab, keeping the next as written",
      dropped: "\tx",
    },
    {
      columns: 4,
      content: "  x",
      description: "more than there is",
      dropped: "x",
    },
  ])("drops $description", ({ columns, content, dropped }) => {
    // Given - a line and the columns to drop

    // When - dropping them
    const result = dropColumns({ columns, content });

    // Then - what's past them is kept as written
    expect(result).toBe(dropped);
  });
});

describe("findLines", () => {
  test("finds the line each offset falls on, in one walk", () => {
    // Given - three lines and an offset at, inside and at the last one
    const lines = readBlockLines("a\nbc\nd\n");

    // When - finding the line each falls on
    const found = findLines({ lines, offsets: [0, 3, 5] });

    // Then - each is the line that starts at or before it
    expect(found.map((line) => line?.start)).toStrictEqual([0, 2, 5]);
  });
});
