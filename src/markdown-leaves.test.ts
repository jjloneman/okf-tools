import { describe, expect, test } from "vitest";

import {
  canInterrupt,
  endsHtmlBlock,
  isFenceStart,
  isTableStart,
  readFenceLine,
  readHtmlBlockStart,
  readLeaf,
} from "./markdown-leaves.ts";

/** Where a line starts, before any container. */
const LINE_START = { base: 0, column: 0, index: 0 };

describe("canInterrupt", () => {
  test.each([
    { columns: 0, description: "a heading", isLazy: false, rest: "# A" },
    { columns: 0, description: "a fence", isLazy: false, rest: "~~~" },
    { columns: 0, description: "a quote", isLazy: false, rest: "> a" },
    { columns: 0, description: "an item from 1", isLazy: false, rest: "1. a" },
    {
      columns: 0,
      description: "an item past its container",
      isLazy: true,
      rest: "2. a",
    },
    {
      columns: 0,
      description: "an HTML comment",
      isLazy: false,
      rest: "<!-- a",
    },
    { columns: 0, description: "a block's tag", isLazy: false, rest: "<div>" },
    {
      columns: 0,
      description: "a block's closing tag",
      isLazy: false,
      rest: "</div>",
    },
    {
      columns: 0,
      description: "a tag CommonMark 0.31.2 lists",
      isLazy: false,
      rest: "<iframe src=x>",
    },
    {
      columns: 0,
      description: "an opening tag of raw text",
      isLazy: true,
      rest: "<pre>",
    },
  ])("lets $description interrupt a paragraph", ({ columns, isLazy, rest }) => {
    // Given - a line under a paragraph

    // When - asking whether it interrupts it
    const isInterrupting = canInterrupt({
      columns,
      isInTable: false,
      isLazy,
      rest,
    });

    // Then - it does
    expect(isInterrupting).toBe(true);
  });

  test.each([
    {
      columns: 4,
      description: "a heading as code",
      isLazy: false,
      rest: "# A",
    },
    { columns: 0, description: "an item from 2", isLazy: false, rest: "2. a" },
    { columns: 0, description: "a line of text", isLazy: false, rest: "a" },
    {
      columns: 0,
      description: "a whole line of one tag",
      isLazy: false,
      rest: "<span>",
    },
    {
      columns: 0,
      description: "a raw text block's closing tag",
      isLazy: false,
      rest: "</pre>",
    },
    {
      columns: 4,
      description: "a block's tag as code",
      isLazy: false,
      rest: "<div>",
    },
  ])("doesn't let $description interrupt one", ({ columns, isLazy, rest }) => {
    // Given - a line under a paragraph

    // When - asking whether it interrupts it
    const isInterrupting = canInterrupt({
      columns,
      isInTable: false,
      isLazy,
      rest,
    });

    // Then - it continues the paragraph
    expect(isInterrupting).toBe(false);
  });

  test("lets a whole line of one tag end a table's rows", () => {
    // Given - a line under a GFM table's rows

    // When - asking whether it interrupts them
    const isInterrupting = canInterrupt({
      columns: 0,
      isInTable: true,
      isLazy: false,
      rest: "<span>",
    });

    // Then - it does, as it doesn't a paragraph
    expect(isInterrupting).toBe(true);
  });
});

describe("endsHtmlBlock", () => {
  test.each([
    {
      content: "--> after",
      description: "a comment's -->",
      ends: true,
      kind: "comment" as const,
    },
    {
      content: "more",
      description: "a comment's other lines",
      ends: false,
      kind: "comment" as const,
    },
    {
      content: "</div> -->",
      description: "a tag's lines, which only a blank one ends",
      ends: false,
      kind: "tag" as const,
    },
  ])("reads $description", ({ content, ends, kind }) => {
    // When/Then - whether the block ends on the line
    expect(endsHtmlBlock({ content, kind })).toBe(ends);
  });
});

describe("isTableStart", () => {
  test.each([
    { delimiter: "| - |", header: "| a |", isStart: true },
    { delimiter: ":-: | --:", header: "a | b", isStart: true },
    { delimiter: "| - |", header: String.raw`| a \\| b |`, isStart: true },
    { delimiter: "| - |", header: "| a | b |", isStart: false },
    { delimiter: "| b |", header: "| a |", isStart: false },
  ])("reads $header over $delimiter", ({ delimiter, header, isStart }) => {
    // When/Then - a table only under as many cells of dashes
    expect(isTableStart({ delimiter, header })).toBe(isStart);
  });
});

describe("isFenceStart", () => {
  test.each([
    { columns: 3, description: "three columns in", isStart: true },
    { columns: 4, description: "four columns in, as code", isStart: false },
  ])("reads a fence $description", ({ columns, isStart }) => {
    // Given - a fence's text, some columns past its container

    // When - asking whether it opens a fence
    const isFence = isFenceStart({ columns, rest: "```" });

    // Then - it does only short of code
    expect(isFence).toBe(isStart);
  });
});

describe("readFenceLine", () => {
  test.each([
    {
      content: "  ````",
      description: "a longer closing line",
      isClosing: true,
      start: 2,
    },
    {
      content: "  ~~~",
      description: "a line of the other mark",
      isClosing: false,
      start: 2,
    },
    {
      content: "    x",
      description: "a line past the fence's own indentation",
      isClosing: false,
      start: 2,
    },
  ])("reads $description", ({ content, isClosing, start }) => {
    // Given - a backtick fence indented two columns

    // When - reading a line inside it
    const read = readFenceLine({
      content,
      fence: { indent: 2, mark: "```" },
      position: LINE_START,
    });

    // Then - it closes only on its mark, and its code starts past the fence
    expect({ isClosing: read.isClosing, start: read.code.start }).toStrictEqual(
      { isClosing, start }
    );
  });
});

describe("readHtmlBlockStart", () => {
  test.each([
    { content: "<!-- a", description: "a comment", opens: "comment" },
    { content: "<div>", description: "a block tag", opens: "tag" },
    { content: "<track/>", description: "a closed block tag", opens: "tag" },
    { content: "<STYLE", description: "an unfinished raw tag", opens: "tag" },
    { content: "<span>", description: "a line of one tag", opens: "line" },
    { content: "</pre>", description: "a raw text's end", opens: "line" },
    { content: "<b>a</b>", description: "inline HTML", opens: undefined },
    { content: "<divide", description: "a longer name", opens: undefined },
    { content: "<?php", description: "an instruction", opens: undefined },
  ])("reads $description", ({ content, opens }) => {
    // Given - a line of HTML

    // When - reading the block it opens
    const read = readHtmlBlockStart(content);

    // Then - it opens what CommonMark reads
    expect(read).toBe(opens);
  });
});

describe("readLeaf", () => {
  test.each([
    { content: "    code", description: "indented code", kind: "indented" },
    { content: "~~~", description: "a fence", kind: "opening" },
    { content: "text", description: "a paragraph", kind: undefined },
  ])("reads $description", ({ content, kind }) => {
    // Given - a line at the body's top level

    // When - reading the block it starts
    const leaf = readLeaf({
      body: `${content}\n`,
      containers: [],
      content,
      isInParagraph: false,
      position: LINE_START,
      start: 0,
    });

    // Then - it's the block CommonMark reads
    expect(leaf.code?.kind).toBe(kind);
  });

  test("reads a definition, up to its title", () => {
    // Given - a definition with a title

    // When - reading the block it starts
    const leaf = readLeaf({
      body: "[a]: a.md 'A'\n",
      containers: [],
      content: "[a]: a.md 'A'",
      isInParagraph: false,
      position: LINE_START,
      start: 0,
    });

    // Then - its length stops before the title
    expect(leaf.definition).toStrictEqual({ end: 13, length: 10 });
  });

  test.each([
    "> b.md",
    "***",
    "---",
    "===",
    "#",
    "```",
    "<div>",
    "<!--x-->",
    "- b.md",
    "",
  ])("reads no definition whose target would be %j", (next) => {
    // Given - a label, over a line that ends its paragraph

    // When - reading the block it starts
    const leaf = readLeaf({
      body: `[a]:\n${next}\n`,
      containers: [],
      content: "[a]:",
      isInParagraph: false,
      position: LINE_START,
      start: 0,
    });

    // Then - the label is a paragraph's text
    expect(leaf.definition).toBeUndefined();
    expect(leaf.isParagraph).toBe(true);
  });

  test.each(["b.md", "1.", "<b>", "    b.md", "<b c.md>"])(
    "reads a definition whose target is %j on the next line",
    (next) => {
      // Given - a label, over its target
      const body = `[a]:\n${next}`;

      // When - reading the block it starts
      const leaf = readLeaf({
        body,
        containers: [],
        content: "[a]:",
        isInParagraph: false,
        position: LINE_START,
        start: 0,
      });

      // Then - it holds both lines
      expect(leaf.definition).toStrictEqual({
        end: body.length,
        length: body.length,
      });
    }
  );

  test.each([
    {
      body: "[a]: b.md 'title\n- item'\n",
      description: "none when its line holds an unclosed title",
      expected: undefined,
    },
    {
      body: "[a]:\nb.md\n'title\n- item'\n",
      description: "one without a title a list item cuts short",
      expected: { end: 9, length: 9 },
    },
    {
      body: "[a]: b.md\n'title\nmore'\n",
      description: "one whose title runs over two lines",
      expected: { end: 22, length: 10 },
    },
  ])("reads $description", ({ body, expected }) => {
    // When - reading the block its first line starts
    const leaf = readLeaf({
      body,
      containers: [],
      content: body.split("\n")[0] ?? "",
      isInParagraph: false,
      position: LINE_START,
      start: 0,
    });

    // Then - the definition CommonMark reads
    expect(leaf.definition).toStrictEqual(expected);
  });
});
