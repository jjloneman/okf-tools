import { describe, expect, test } from "vitest";
import { parseDocument } from "yaml";

import {
  EVENT_LAYOUTS,
  isBlockEvent,
  readDisplayWidth,
  readEventLayout,
  writeBlockFields,
  writeListItem,
  writeOneLine,
} from "./event-layout.ts";

/** A fabricated sign-off's fields, as YAML text. */
const FIELDS = [
  ["by", '"human:a"'],
  ["at", '"2026-10-02T00:00:00Z"'],
] as const;

/** Parse a YAML value, keeping its nodes. */
function parseNode(text: string): unknown {
  return parseDocument(text).contents;
}

describe("readDisplayWidth", () => {
  test.each([
    { description: "printable ASCII", expected: 5, text: "human" },
    { description: "nothing", expected: 0, text: "" },
    { description: "a wide East Asian character", expected: 3, text: "漢a" },
    { description: "a fullwidth letter", expected: 2, text: "Ａ" },
    { description: "an emoji", expected: 3, text: "a😀" },
    { description: "a narrow emoji", expected: 1, text: "©" },
    { description: "a combining mark", expected: 1, text: "é" },
    { description: "a variation selector", expected: 1, text: "a️" },
    { description: "a control", expected: 1, text: "a\u0007" },
    { description: "a C1 control", expected: 1, text: "a\u0085" },
    { description: "an accented letter", expected: 4, text: "café" },
  ])("counts $description as Prettier does", ({ expected, text }) => {
    // Given - text with $description

    // When - measuring it
    const width = readDisplayWidth(text);

    // Then - the columns Prettier counts
    expect(width).toBe(expected);
  });
});

describe("readEventLayout", () => {
  test.each([
    {
      description: "inline, over block events",
      events: [parseNode("by: a\nat: b")],
      expected: EVENT_LAYOUTS.line,
      generated: undefined,
      style: "inline",
    },
    {
      description: "block, over flow events",
      events: [parseNode("{ by: a }")],
      expected: EVENT_LAYOUTS.block,
      generated: undefined,
      style: "block",
    },
    {
      description: "match, with a block event among flow ones",
      events: [parseNode("{ by: a }"), parseNode("by: a\nat: b")],
      expected: EVENT_LAYOUTS.block,
      generated: parseNode("{ by: a }"),
      style: "match",
    },
    {
      description: "match, with flow events and a block generated",
      events: [parseNode("{ by: a }")],
      expected: EVENT_LAYOUTS.fit,
      generated: parseNode("by: a\nat: b"),
      style: "match",
    },
    {
      description: "match, with no events and a block generated",
      events: [],
      expected: EVENT_LAYOUTS.block,
      generated: parseNode("by: a\nat: b"),
      style: "match",
    },
    {
      description: "match, with no events and a flow generated",
      events: [],
      expected: EVENT_LAYOUTS.fit,
      generated: parseNode("{ by: a }"),
      style: "match",
    },
    {
      description: "match, with no events and no generated",
      events: [],
      expected: EVENT_LAYOUTS.fit,
      generated: undefined,
      style: "match",
    },
    {
      description: "match, with an event that isn't a mapping",
      events: [parseNode("a")],
      expected: EVENT_LAYOUTS.fit,
      generated: undefined,
      style: "match",
    },
  ] as const)(
    "reads $description",
    ({ events, expected, generated, style }) => {
      // Given - $description

      // When - reading the layout
      const layout = readEventLayout({ events, generated, style });

      // Then - the layout the style asks for
      expect(layout).toBe(expected);
    }
  );
});

describe("isBlockEvent", () => {
  test.each([
    {
      description: "no fields, under block",
      event: { fields: [], layout: EVENT_LAYOUTS.block },
      expected: false,
      prefix: "  - ",
    },
    {
      description: "a line, however wide",
      event: {
        fields: [["by", `"${"a".repeat(100)}"`]],
        layout: EVENT_LAYOUTS.line,
      },
      expected: false,
      prefix: "  - ",
    },
    {
      description: "a block, however narrow",
      event: { fields: FIELDS, layout: EVENT_LAYOUTS.block },
      expected: true,
      prefix: "  - ",
    },
    {
      description: "a fit of exactly 80 columns",
      event: { fields: [["by", "a".repeat(68)]], layout: EVENT_LAYOUTS.fit },
      expected: false,
      prefix: "  - ",
    },
    {
      description: "a fit of 81 columns",
      event: { fields: [["by", "a".repeat(69)]], layout: EVENT_LAYOUTS.fit },
      expected: true,
      prefix: "  - ",
    },
    {
      description: "a fit of 81 columns by a wide character",
      event: {
        fields: [["by", `${"a".repeat(67)}漢`]],
        layout: EVENT_LAYOUTS.fit,
      },
      expected: true,
      prefix: "  - ",
    },
  ] as const)("lays out $description", ({ event, expected, prefix }) => {
    // Given - $description

    // When - deciding its layout
    const isBlock = isBlockEvent({ event, prefix });

    // Then - a block mapping only past 80 columns, or when asked
    expect(isBlock).toBe(expected);
  });
});

describe("writeListItem", () => {
  test.each([
    {
      description: "one line",
      event: { fields: FIELDS, layout: EVENT_LAYOUTS.fit },
      expected: '\n  - { by: "human:a", at: "2026-10-02T00:00:00Z" }',
    },
    {
      description: "a block mapping",
      event: { fields: FIELDS, layout: EVENT_LAYOUTS.block },
      expected: '\n  - by: "human:a"\n    at: "2026-10-02T00:00:00Z"',
    },
    {
      description: "no fields",
      event: { fields: [], layout: EVENT_LAYOUTS.block },
      expected: "\n  - {}",
    },
  ] as const)("writes $description", ({ event, expected }) => {
    // Given - an event laid out as $description

    // When - writing it as a list item
    const item = writeListItem({ event, indent: "  ", lineBreak: "\n" });

    // Then - the item's lines
    expect(item).toBe(expected);
  });
});

describe("writeBlockFields", () => {
  test("writes each field on a line of its own", () => {
    // Given - two fields, with CRLF line breaks

    // When - writing them
    const text = writeBlockFields({
      fields: FIELDS,
      indent: "  ",
      lineBreak: "\r\n",
    });

    // Then - one line each, at the indent
    expect(text).toBe('\r\n  by: "human:a"\r\n  at: "2026-10-02T00:00:00Z"');
  });
});

describe("writeOneLine", () => {
  test.each([
    { description: "no fields", expected: "{}", fields: [] },
    {
      description: "two fields",
      expected: '{ by: "human:a", at: "2026-10-02T00:00:00Z" }',
      fields: FIELDS,
    },
  ])("writes $description", ({ expected, fields }) => {
    // Given - $description

    // When - writing them on one line
    const text = writeOneLine(fields);

    // Then - one flow mapping
    expect(text).toBe(expected);
  });
});
