import { describe, expect, test } from "vitest";

import { A, B, makeRecord, sync } from "#test/index-sync";

import {
  doesNamePath,
  joinItemLines,
  readSeparator,
  takeItemLines,
  toBareTarget,
} from "./index-item.ts";
import { splitMaskedLines } from "./markdown.ts";

describe("doesNamePath", () => {
  test.each([
    {
      description: "its own spelling, wherever the disk finds it",
      isFound: false,
      isNamed: true,
      linkedPath: "docs/café.md",
    },
    {
      description: "another Unicode form the disk finds as the file",
      isFound: true,
      isNamed: true,
      linkedPath: "docs/café.md",
    },
    {
      description: "another Unicode form the disk doesn't find as the file",
      isFound: false,
      isNamed: false,
      linkedPath: "docs/café.md",
    },
    {
      description: "another case, even where the disk finds it",
      isFound: true,
      isNamed: false,
      linkedPath: "docs/Café.md",
    },
  ])("reads $description: $isNamed", ({ isFound, isNamed, linkedPath }) => {
    // Given/When/Then - another form names the file only where the disk
    // finds it, and another case never, since §6 paths are case-sensitive
    expect(
      doesNamePath({
        doesFind: () => isFound,
        filePath: "docs/café.md",
        linkedPath,
      })
    ).toBe(isNamed);
  });
});

describe("syncIndex", () => {
  describe("wrapped lines", () => {
    const LONG = makeRecord({
      description:
        "A description long enough that Prettier wraps it onto a second line.",
      path: "docs/decisions/a.md",
      title: "A long title",
    });
    const WRAPPED =
      "- [A long title](a.md) - A description long enough that Prettier wraps\n  it onto a second line.\n";

    test("keeps a wrapped line that says what its record does", () => {
      // When - syncing a line wrapped as Prettier wraps it
      const synced = sync(WRAPPED, { records: [LONG] });

      // Then - unchanged
      expect(synced).toBe(WRAPPED);
    });

    test("rewrites a stale wrapped line on one line, wrap and all", () => {
      // Given - a wrapped line whose record has a new description
      const record = { ...LONG, description: "Shorter now." };

      // When - syncing it
      const synced = sync(`${WRAPPED}- [B](b.md)\n`, { records: [record, B] });

      // Then - one line, with no leftover wrapped line
      expect(synced).toBe(
        "- [A long title](a.md) - Shorter now.\n- [B](b.md) - The second.\n"
      );
    });

    test("reads a separator the line wraps right after", () => {
      // Given - a line wrapped after its dash, then a new title
      const text = "- [Old](a.md) —\n  The first.\n";

      // When - syncing it, and syncing it as it already reads
      const synced = sync(text, { records: [A] });
      const kept = sync("- [A](a.md) —\n  The first.\n", { records: [A] });

      // Then - the line's own separator, and the current line kept
      expect(synced).toBe("- [A](a.md) — The first.\n");
      expect(kept).toBe("- [A](a.md) —\n  The first.\n");
    });

    test("reads a wrap with a hard break or a deeper indent as current", () => {
      // Given - trailing spaces at the wrap, and a wrap indented four spaces
      const text =
        "- [A long title](a.md) - A description long enough that Prettier wraps  \n    it onto a second line.\n";

      // When/Then - unchanged
      expect(sync(text, { records: [LONG] })).toBe(text);
    });

    test("rewrites a stale wrapped line in a CRLF index", () => {
      // Given - the issue's leftover, written with CRLF
      const text =
        "- [A](a.md) - The first. And more.\r\n  And more.\r\n- [B](b.md)\r\n";

      // When - syncing it
      const synced = sync(text, { records: [A, B] });

      // Then - one line each, still CRLF
      expect(synced).toBe(
        "- [A](a.md) - The first.\r\n- [B](b.md) - The second.\r\n"
      );
    });

    test("drops a wrap an older okf index left under a line it rewrote", () => {
      // Given - the whole description on the first line, its old wrap under it
      const text = `- [A long title](a.md) - ${LONG.description ?? ""}\n  it onto a second line.\n`;

      // When - syncing it
      const synced = sync(text, { records: [LONG] });

      // Then - the first line alone, the leftover gone
      expect(synced).toBe(
        `- [A long title](a.md) - ${LONG.description ?? ""}\n`
      );
    });

    test.each([
      { description: "a nested bullet", line: "  - A note." },
      { description: "a nested bullet at the line's end", line: "  -" },
      { description: "a numbered item", line: "  1) A note." },
      { description: "a heading", line: "  ## Notes" },
      { description: "a block quote", line: "  > A quote." },
      { description: "an HTML comment", line: "  <!-- A comment. -->" },
      { description: "fenced code", line: "  ```\n  code\n  ```" },
    ])("ends a wrap at $description, kept as written", ({ line }) => {
      // Given - a stale wrapped line with a block under it
      const text = `- [Old](a.md) - Old\n  wrapped.\n${line}\n`;

      // When - syncing it
      const synced = sync(text, { records: [A] });

      // Then - the line rewritten, the block kept
      expect(synced).toBe(`- [A](a.md) - The first.\n${line}\n`);
    });

    test.each([
      { description: "emphasis", line: "  *wrapped* here." },
      { description: "a minus sign", line: "  -5 degrees." },
      { description: "a decimal", line: "  1.5 times." },
      { description: "inline HTML", line: "  <b>bold</b> here." },
      { description: "an autolink", line: "  <https://example.com> here." },
      { description: "a pipe", line: "  | a pipe here." },
    ])("wraps onto a line that opens with $description", ({ line }) => {
      // Given - a stale line wrapped onto a line no block opens
      const text = `- [Old](a.md) - Old\n${line}\n`;

      // When/Then - the whole item rewritten on one line
      expect(sync(text, { records: [A] })).toBe("- [A](a.md) - The first.\n");
    });

    test("drops a gone record's wrapped line, but keeps one with a note", () => {
      // Given - two gone records' wrapped lines, the second with a note
      const text =
        "- [A](a.md)\n- [Gone](gone.md) - Wrapped\n  over two lines.\n- [Kept](kept.md) - Wrapped\n  over two lines.\n  - A note.\n";

      // When - syncing it
      const synced = sync(text, { records: [A] });

      // Then - the first dropped whole, the second kept as written
      expect(synced).toBe(
        "- [A](a.md) - The first.\n- [Kept](kept.md) - Wrapped\n  over two lines.\n  - A note.\n"
      );
    });
  });
});

describe("takeItemLines", () => {
  test("takes a wrap, then the lines under it, up to a blank line", () => {
    // Given - an item wrapped once, with a note, a blank line, and prose
    const lines = splitMaskedLines({
      body: "- [A](a.md) - The\n  first.\n  - A note.\n\n  After.\n",
      masked: "- [A](a.md) - The\n  first.\n  - A note.\n\n  After.\n",
    });

    // When - taking the lines under the item
    const taken = takeItemLines({ indent: "", lines, start: 1 });

    // Then - the wrap, then the note, and nothing past the blank line
    expect(taken.continuation.map(({ content }) => content)).toStrictEqual([
      "  first.",
    ]);

    expect(taken.children.map(({ content }) => content)).toStrictEqual([
      "  - A note.",
    ]);
  });
});

describe("joinItemLines", () => {
  test("joins each wrap with one space, trimming both sides of it", () => {
    // Given - a line with trailing spaces, wrapped onto an indented line
    const line = { content: "- [A](a.md) - The  ", ending: "\n" };
    const continuation = [{ content: "    first. ", ending: "\n" }];

    // When/Then - one line, as it would be unwrapped
    expect(joinItemLines({ continuation, line })).toBe(
      "- [A](a.md) - The first."
    );
  });
});

describe("readSeparator", () => {
  test.each([
    {
      continuation: [],
      description: "a line's own dash",
      expected: " - ",
      rest: " - The first.",
    },
    {
      continuation: [" The first."],
      description: "an em dash before a wrap",
      expected: " — ",
      rest: " —",
    },
    {
      continuation: [],
      description: "no separator, as the default",
      expected: " - ",
      rest: "",
    },
  ])("reads $description", ({ continuation, expected, rest }) => {
    // Given - a record line ending in what follows its link
    const line = { content: `- [A](a.md)${rest}`, ending: "\n" };

    // When/Then - the separator, read as if unwrapped
    expect(
      readSeparator({
        continuation: continuation.map((content) => ({
          content,
          ending: "\n",
        })),
        line,
        rest,
      })
    ).toBe(expected);
  });
});

describe("toBareTarget", () => {
  test.each([
    { expected: "a%20b.md", target: "<a b.md>" },
    { expected: "a%20b.md#top", target: "<a b.md#top>" },
    { expected: "a%20b.md", target: "<a%20b.md>" },
    { expected: "a.md", target: "<a.md>" },
    { expected: "<a.md#my part>", target: "<a.md#my part>" },
    { expected: "<a.md#see)>", target: "<a.md#see)>" },
    { expected: "<a.md#x<y>", target: "<a.md#x<y>" },
    { expected: "a.md", target: "a.md" },
  ])("writes $target as $expected", ({ expected, target }) => {
    // Given/When/Then - bare and encoded, unless a fragment needs the <…>,
    // as one with a space or a `)` does
    expect(toBareTarget(target)).toBe(expected);
  });
});
