import { describe, expect, test } from "vitest";

import {
  advanceColumns,
  canStartItem,
  type Container,
  isSetextRule,
  isThematicBreak,
  matchContainers,
  openContainers,
  readListItem,
  skipColumns,
} from "./markdown-containers.ts";

/** Where a line starts, before any container. */
const LINE_START = { base: 0, column: 0, index: 0 };

describe("advanceColumns", () => {
  test.each([
    { description: "spaces one column each", from: 1, to: 3, whitespace: "  " },
    { description: "a tab to its next stop", from: 1, to: 4, whitespace: "\t" },
    {
      description: "a tab on a stop by four",
      from: 4,
      to: 8,
      whitespace: "\t",
    },
  ])("counts $description", ({ from, to, whitespace }) => {
    // Given - whitespace from a column

    // When - advancing past it
    const column = advanceColumns({ from, whitespace });

    // Then - it ends on the column CommonMark reads
    expect(column).toBe(to);
  });
});

describe("canStartItem", () => {
  test.each([
    { description: "an item with text", isInterrupting: false, text: "- a" },
    { description: "an empty item", isInterrupting: false, text: "-" },
    {
      description: "an item from 1 in a paragraph",
      isInterrupting: true,
      text: "1. a",
    },
  ])("starts $description", ({ isInterrupting, text }) => {
    // Given - a list item's line
    const item = readListItem(text);

    // When - asking whether it starts
    const canStart =
      item !== undefined && canStartItem({ isInterrupting, item });

    // Then - it does
    expect(canStart).toBe(true);
  });

  test.each([
    {
      description: "a marker with no space",
      isInterrupting: false,
      text: "-a",
    },
    {
      description: "an empty item in a paragraph",
      isInterrupting: true,
      text: "-",
    },
    {
      description: "an item from 2 in a paragraph",
      isInterrupting: true,
      text: "2. a",
    },
  ])("doesn't start $description", ({ isInterrupting, text }) => {
    // Given - a line with a list marker
    const item = readListItem(text);

    // When - asking whether it starts an item
    const canStart =
      item !== undefined && canStartItem({ isInterrupting, item });

    // Then - it doesn't
    expect(canStart).toBe(false);
  });
});

describe("isSetextRule and isThematicBreak", () => {
  test.each([
    { description: "---", isBreak: true, isRule: true, text: "---" },
    { description: "===", isBreak: false, isRule: true, text: "===" },
    { description: "* * *", isBreak: true, isRule: false, text: "* * *" },
    { description: "a line of text", isBreak: false, isRule: false, text: "a" },
  ])("read $description", ({ isBreak, isRule, text }) => {
    // Given - a line's text

    // When - reading it both ways
    const read = { isBreak: isThematicBreak(text), isRule: isSetextRule(text) };

    // Then - each reads it as CommonMark does
    expect(read).toStrictEqual({ isBreak, isRule });
  });
});

describe("matchContainers", () => {
  test.each([
    { content: ">   a", description: "a quote and an item", matched: 2 },
    { content: "> - a", description: "a quote whose item ends", matched: 1 },
    { content: "  a", description: "an item without its quote", matched: 0 },
    {
      content: ">",
      description: "a blank quote line, and its item",
      matched: 2,
    },
  ])("continues $description", ({ content, matched }) => {
    // Given - a quote holding an item with text, at column 4
    const containers: Container[] = [
      { kind: "quote" },
      { column: 4, hasContent: true, kind: "item" },
    ];

    // When - matching a line against them
    const match = matchContainers({ containers, content });

    // Then - it continues as many as CommonMark reads
    expect(match.matched).toBe(matched);
  });

  test("ends an empty item at a blank line", () => {
    // Given - an item that holds nothing yet
    const containers: Container[] = [
      { column: 2, hasContent: false, kind: "item" },
    ];

    // When - matching a blank line
    const match = matchContainers({ containers, content: "" });

    // Then - it doesn't continue it
    expect(match.matched).toBe(0);
  });
});

describe("openContainers", () => {
  test.each([
    {
      content: "> - a",
      description: "a quote and an item",
      kinds: ["quote", "item"],
      start: 4,
    },
    {
      content: "-     code",
      description: "an item that opens with code",
      kinds: ["item"],
      start: 2,
    },
    { content: "---", description: "no item for a break", kinds: [], start: 0 },
    {
      content: "[^1]: note",
      description: "a footnote",
      kinds: ["item"],
      start: 0,
    },
  ])("opens $description", ({ content, kinds, start }) => {
    // Given - no containers open
    const containers: Container[] = [];

    // When - opening those the line starts
    const opened = openContainers({
      containers,
      content,
      isInParagraph: false,
      position: LINE_START,
    });

    // Then - each opens, and the text starts past them
    expect({
      kinds: containers.map(({ kind }) => kind),
      start: opened.position.index,
    }).toStrictEqual({ kinds, start });
  });

  test("opens no item for a setext underline under a paragraph", () => {
    // Given - a line of `-` under a paragraph
    const containers: Container[] = [];

    // When - opening the containers it starts
    openContainers({
      containers,
      content: "-",
      isInParagraph: true,
      position: LINE_START,
    });

    // Then - it opens none
    expect(containers).toStrictEqual([]);
  });
});

describe("readListItem", () => {
  test("reads a marker, its space and its text", () => {
    // Given - an ordered item

    // When - reading it
    const item = readListItem("1.  a");

    // Then - each part is read apart
    expect(item).toStrictEqual({ marker: "1.", space: "  ", text: "a" });
  });

  test("reads no item from text", () => {
    // Given - a line of text

    // When - reading it as an item
    const item = readListItem("a");

    // Then - there is none
    expect(item).toBeUndefined();
  });
});

describe("skipColumns", () => {
  test("keeps a tab's columns past the base", () => {
    // Given - a tab spanning the column to skip to

    // When - skipping to column 2
    const position = skipColumns({
      content: "\tx",
      position: LINE_START,
      to: 2,
    });

    // Then - the base is 2, and the tab's other columns stay
    expect(position).toStrictEqual({ base: 2, column: 4, index: 1 });
  });

  test("stops at text before the column", () => {
    // Given - text before the column to skip to

    // When - skipping to column 4
    const position = skipColumns({
      content: " x",
      position: LINE_START,
      to: 4,
    });

    // Then - it stops at the text
    expect(position).toStrictEqual({ base: 1, column: 1, index: 1 });
  });
});
