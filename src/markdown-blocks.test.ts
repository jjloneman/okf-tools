import { describe, expect, test } from "vitest";

import {
  findDefinitions,
  readBlockLines,
  readCodeText,
} from "./markdown-blocks.ts";

/** The label of each kind of code line, as `label` writes it. */
const CODE_LABELS = {
  fenced: "fenced",
  html: "html",
  indented: "code",
  opening: "fence",
};

/**
 * Read each line of a body as a short label: `code <start>` for indented
 * code, `fence <start>` for a fence's opening line and `fenced <start>` for
 * the rest of it, with `+<padding>` for a split tab's columns, `definition`
 * where one starts, and `-` for any other line.
 */
function label(body: string): string[] {
  return readBlockLines(body).map(({ code, definitionLength }) => {
    if (code !== undefined) {
      const padding = code.padding === 0 ? "" : `+${String(code.padding)}`;

      return `${CODE_LABELS[code.kind]} ${String(code.start)}${padding}`;
    }

    return definitionLength === undefined ? "-" : "definition";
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
      labels: ["code 2", "code 2", "code 2"],
    },
    {
      body: "-     code\n      more\n",
      description: "an item that opens with code, and its next code line",
      labels: ["code 2", "code 2"],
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
      description: "indented code inside a blockquote (§5.1)",
      labels: ["code 2"],
    },
    {
      body: "> a\n>     more\n",
      description: "a quoted paragraph's indented line, which continues it",
      labels: ["-", "-"],
    },
    {
      body: "> a\n\n>     code\n",
      description: "quoted code after a blank line, in a new quote",
      labels: ["-", "-", "code 2"],
    },
    {
      body: "> a\nlazy\n>\n>     code\n",
      description: "a lazy line, then code past an empty quote line",
      labels: ["-", "-", "-", "code 2"],
    },
    {
      body: ">\t\tcode\n",
      description: "code past a quote marker and a tab, split at its edge",
      labels: ["code 2+2"],
    },
    {
      body: "> > a\n>\n> >     code\n",
      description: "code in a nested quote",
      labels: ["-", "-", "code 4"],
    },
    {
      body: "- > a\n  >\n  >     code\n",
      description: "code in a quote inside a list item",
      labels: ["-", "-", "code 4"],
    },
    {
      body: "> - a\n>\n>       code\n",
      description: "code in a list item inside a quote",
      labels: ["-", "-", "code 4"],
    },
    {
      body: "> a\n- b\n\n      code\n",
      description: "a list item that ends a quote's paragraph",
      labels: ["-", "-", "-", "code 2"],
    },
    {
      body: "-\n\n      code\n",
      description: "code after an empty item and a blank line (§5.2)",
      labels: ["-", "-", "code 0"],
    },
    {
      body: "Text\n-\n\n    code\n",
      description: "a setext underline, not an empty item",
      labels: ["-", "-", "-", "code 0"],
    },
    {
      body: "Text\n* * *\n    code\n",
      description: "a thematic break, not an item, then code",
      labels: ["-", "-", "code 0"],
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
      description: "fenced code, then indented code",
      labels: ["fence 0", "fenced 0", "fenced 0", "code 0"],
    },
    {
      body: "  ```\n    x\n y\n   ```\n",
      description: "a fence's lines past its own indentation (§4.5)",
      labels: ["fence 2", "fenced 2", "fenced 1", "fenced 3"],
    },
    {
      body: "Text\n```\nx\n    ```\n```\n",
      description: "a fence that interrupts a paragraph, closed at 3 columns",
      labels: ["-", "fence 0", "fenced 0", "fenced 0", "fenced 0"],
    },
    {
      body: "~~~\n~~\n~~~~\nafter\n",
      description: "a fence a shorter run doesn't close and a longer one does",
      labels: ["fence 0", "fenced 0", "fenced 0", "-"],
    },
    {
      body: "```\nnever closed\n",
      description: "a fence that runs to the end",
      labels: ["fence 0", "fenced 0"],
    },
    {
      body: "- a\n\n    ```\n    x\n\n    ```\n",
      description: "a fence four columns into a list item",
      labels: ["-", "-", "fence 4", "fenced 4", "fenced 0", "fenced 4"],
    },
    {
      body: "- a\n  ```\n  x\n```\n",
      description: "a fence its list item's end closes, and the next",
      labels: ["-", "fence 2", "fenced 2", "fence 0"],
    },
    {
      body: "> ```\n> x\n> ```\n> after\n",
      description: "a quoted fence",
      labels: ["fence 2", "fenced 2", "fenced 2", "-"],
    },
    {
      body: "> ```\nx\n",
      description: "a quoted fence its quote's end closes",
      labels: ["fence 2", "-"],
    },
    {
      body: "<div>\n```\n<b>\n```\n[a]: a.md\n",
      description: "a fence that ends an HTML block a tag opened",
      labels: ["-", "fence 0", "fenced 0", "fenced 0", "definition"],
    },
    {
      body: "<!--\n```\n-->\n[a]: a.md\n",
      description: "a fence line inside an HTML comment, which holds it",
      labels: ["-", "-", "-", "definition"],
    },
    {
      body: "> <div>\n    code\n",
      description: "code after a quoted HTML block, which its quote ends",
      labels: ["-", "code 0"],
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
      body: "> <!--\n[a]: a.md\n",
      description: "after a quoted HTML comment left open (§5.1)",
      labels: ["-", "definition"],
    },
    {
      body: "> <!--\n\n[a]: a.md\n",
      description: "after a quoted comment and a blank line",
      labels: ["-", "-", "definition"],
    },
    {
      body: "- <div>\n[a]: a.md\n",
      description: "after a list item's HTML block (§5.2)",
      labels: ["-", "definition"],
    },
    {
      body: "Text\n<div>\n\n[a]: a.md\n",
      description: "after an HTML block that interrupts a paragraph (§4.6)",
      labels: ["-", "-", "-", "definition"],
    },
    {
      body: "- x\n\n  [a]:\na.md\n[b]: b.md\n",
      description: "in a list item, its target on a lazy line",
      labels: ["-", "-", "definition", "-", "definition"],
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
      body: "<pre>\n\n[a]: a.md\n</pre>\n[b]: b.md\n",
      description: "not in raw text, and right after its closing tag",
      labels: ["html 0", "html 0", "html 0", "html 0", "definition"],
    },
    {
      body: "- <pre>\n\n  [a]: a.md\n[b]: b.md\n",
      description: "after raw text its list item's end closes",
      labels: ["html 2", "html 0", "html 2", "definition"],
    },
    {
      body: "[a]: a.md\n| - |\n[b]: b.md\n",
      description: "not in a table's heading, nor its rows",
      labels: ["-", "-", "-"],
    },
    {
      body: "[a]: a.md\n[b]:\nb.md 'T'\nText\n| - |\n",
      description: "not above a table's heading in its paragraph",
      labels: ["-", "-", "-", "-", "-"],
    },
    {
      body: "[a]: a.md\n'T\n| - |\nx'\n\n[b]: b.md\n",
      description: "not with a table's delimiter row in its title",
      labels: ["-", "-", "-", "-", "-", "definition"],
    },
    {
      body: "[a]:\n:-:\n",
      description: "not with a table's delimiter row as its target",
      labels: ["-", "-"],
    },
    {
      body: "[a]: a.md\n[^1]: Note\n| - |\n",
      description: "above a footnote whose text is a table's heading",
      labels: ["definition", "-", "-"],
    },
    {
      body: "[a]: a.md\n| - | - |\n",
      description: "above a delimiter row of more cells than it has",
      labels: ["definition", "-"],
    },
    {
      body: "[a]: a.md\nx | y\n| - |\n| - |\n",
      description: "above a delimiter row that isn't its paragraph's first",
      labels: ["definition", "-", "-", "-"],
    },
    {
      body: "Text\n[^1]: Note\n\n    [a]: a.md\n",
      description: "not in the second paragraph of a footnote after text",
      labels: ["-", "-", "-", "-"],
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
      body: "[a]: a.md\n[^1]: Note\n\n    [b]: b.md\n",
      description: "after one, not in a footnote's second paragraph",
      labels: ["definition", "-", "-", "-"],
    },
    {
      body: "[a]: a.md\n    [b]: b.md\n[c]: c.md\n",
      description: "after one, and one four columns in, which isn't code",
      labels: ["definition", "-", "definition"],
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

describe("readCodeText", () => {
  test.each([
    {
      body: "- a\n\n        x\n",
      description: "spaces past a list item's content",
      text: "      x",
    },
    {
      body: "- a\n\n\t  x\n",
      description: "a tab split by the item's edge",
      text: "    x",
    },
    { body: "\tx\n", description: "a tab at the top level", text: "\tx" },
    {
      body: "1.  a\n\n\t\t x\n",
      description: "a tab that ends at the item's edge, the next kept",
      text: "\t x",
    },
    { body: "> ```\n>  x\n", description: "a quoted fence's line", text: " x" },
  ])("reads $description", ({ body, text }) => {
    // Given - a body's last line of code
    const lines = body.split("\n");
    const code = readBlockLines(body).at(-1)?.code;

    // When - reading its code
    const read =
      code === undefined
        ? undefined
        : readCodeText({ code, content: lines.at(-2) ?? "" });

    // Then - what's past its container, as the code holds it
    expect(read).toBe(text);
  });
});

describe("findDefinitions", () => {
  test.each([
    {
      body: "[a]: a.md 'A'\n",
      description: "one with a title, up to the title",
      expected: [{ length: 10, start: 0 }],
    },
    {
      body: "[a]: `x`\nnext\n",
      description: "one whose target holds backticks, on its line alone",
      expected: [{ length: 8, start: 0 }],
    },
    {
      body: "[a]:\n```\nx\n```\n",
      description: "none whose target would be a fence line",
      expected: [],
    },
    {
      body: "Text\n[a]: a.md\n",
      description: "none inside a paragraph",
      expected: [],
    },
  ])("finds $description", ({ body, expected }) => {
    // When/Then - each definition that starts a block
    expect(findDefinitions(readBlockLines(body))).toStrictEqual(expected);
  });
});
