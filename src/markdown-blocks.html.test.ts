import { describe, expect, test } from "vitest";

import { readBlockLines } from "./markdown-blocks.ts";

describe("readBlockLines, over HTML blocks", () => {
  test.each([
    {
      body: "<div>\na\n\nb\n",
      description: "a tag's, up to a blank line",
      starts: [0, 0, undefined, undefined],
    },
    {
      body: "<!-- a --> b\nc\n",
      description: "a comment's that closes on its own line",
      starts: [0, undefined],
    },
    {
      body: "<!--\n\n-->\na\n",
      description: "a comment's, past a blank line, up to its close",
      starts: [0, 0, 0, undefined],
    },
    {
      body: "- <!--\n\n  a\n  -->\n",
      description: "a list item's comment, past a blank line",
      starts: [0, 0, 0, 0],
    },
    {
      body: "<pre>\n\na\n</pre>\n[a]: a.md\n",
      description: "raw text's, past a blank line, up to its closing tag",
      starts: [0, 0, 0, 0, undefined],
    },
    {
      body: "Text\n<?a\n\n```\n?>\nb\n",
      description: "an instruction's, past a fence line, up to its ?>",
      starts: [undefined, 5, 5, 5, 5, undefined],
    },
    {
      body: "> <!X\n> a\n> b > c\n> d\n",
      description: "a quoted declaration's, its quote's > ending nothing",
      starts: [0, 0, 0, undefined],
    },
    {
      body: "> <!--\na\n",
      description: "a quoted comment's, up to its quote's end",
      starts: [0, undefined],
    },
    {
      body: "> <!--\n<div>\n",
      description: "a quoted comment's, then another's after its quote",
      starts: [0, 7],
    },
    {
      body: "Text\n<div>\na\n",
      description: "a block's tag that interrupts a paragraph (§4.6)",
      starts: [undefined, 5, 5],
    },
    {
      body: "Text\n<span>\na\n",
      description: "no line of one tag inside a paragraph",
      starts: [undefined, undefined, undefined],
    },
    {
      body: "| a |\n| - |\n| b |\n<span>\na\n",
      description: "a line of one tag after a table's rows",
      starts: [undefined, undefined, undefined, 18, 18],
    },
    {
      body: "| a | b |\n| - |\n<span>\n",
      description: "no line of one tag after rows that aren't a table's",
      starts: [undefined, undefined, undefined],
    },
    {
      body: "> | a |\n| - |\n<span>\n",
      description: "no line of one tag after a lazy line like a table's",
      starts: [undefined, undefined, undefined],
    },
    {
      body: "[a]: a.md\n<span>\na\n",
      description: "no line of one tag right after a definition (§4.7)",
      starts: [undefined, undefined, undefined],
    },
    {
      body: "> [a]: a.md\n> <span>\n",
      description: "no line of one tag right after a quoted definition",
      starts: [undefined, undefined],
    },
    {
      body: "[a]: a.md\n<div>\n",
      description: "a block's tag right after a definition",
      starts: [undefined, 10],
    },
    {
      body: "| a |\n| - |\n\nText\n<span>\n",
      description: "no line of one tag in a paragraph after a table",
      starts: [undefined, undefined, undefined, undefined, undefined],
    },
  ])("finds the HTML block of $description", ({ body, starts }) => {
    // When - reading the HTML block each line sits in
    const read = readBlockLines(body).map(({ htmlStart }) => htmlStart);

    // Then - where it starts, the same for each of its lines
    expect(read).toStrictEqual(starts);
  });
});
