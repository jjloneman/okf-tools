import { describe, expect, test } from "vitest";

import {
  canInterrupt,
  isFenceStart,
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
  ])("lets $description interrupt a paragraph", ({ columns, isLazy, rest }) => {
    // Given - a line under a paragraph

    // When - asking whether it interrupts it
    const isInterrupting = canInterrupt({ columns, isLazy, rest });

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
  ])("doesn't let $description interrupt one", ({ columns, isLazy, rest }) => {
    // Given - a line under a paragraph

    // When - asking whether it interrupts it
    const isInterrupting = canInterrupt({ columns, isLazy, rest });

    // Then - it continues the paragraph
    expect(isInterrupting).toBe(false);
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
    { content: "<b>a</b>", description: "inline HTML", opens: undefined },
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
      content: "[a]: a.md 'A'",
      isInParagraph: false,
      position: LINE_START,
      start: 0,
    });

    // Then - its length stops before the title
    expect(leaf.definition).toStrictEqual({ end: 13, length: 10 });
  });
});
