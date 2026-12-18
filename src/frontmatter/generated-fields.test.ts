/*
 * A new `generated` laid out as `okf.style` asks, by `okf touch` over a
 * missing, null or empty one, and by `okf new`; an existing one keeps its
 * layout.
 */

import { describe, expect, test } from "vitest";

import { NEW_STAMP, record, STAMP_AT, STAMP_BY } from "#test/records";

import { scaffoldRecord } from "./scaffold.ts";
import { touchRecord } from "./touch.ts";

/** A producer too long for `generated` to fit on one line of 80 columns. */
const LONG_BY = `claude-code/${"9".repeat(60)}`;

/** `generated` as a block mapping, by `STAMP_BY` at `STAMP_AT`. */
const BLOCK_LINES = [
  "generated:",
  `  by: "${STAMP_BY}"`,
  `  at: "${STAMP_AT}"`,
] as const;

describe("touchRecord's new generated", () => {
  test.each([
    {
      after: ["type: Decision", ...BLOCK_LINES],
      before: ["type: Decision", "generated: ~"],
      description: "a null generated, under block",
      style: "block",
    },
    {
      after: ["type: Decision", ...BLOCK_LINES, "status: draft"],
      before: ["type: Decision", "generated:", "status: draft"],
      description: "an empty generated, under block",
      style: "block",
    },
    {
      after: ["type: Decision", "status: draft", ...BLOCK_LINES, "title: A"],
      before: ["type: Decision", "status: draft", "title: A"],
      description: "no generated, under block",
      style: "block",
    },
    {
      after: [
        "  type: Decision",
        "  generated:",
        ...BLOCK_LINES.slice(1).map((line) => `  ${line}`),
      ],
      before: ["  type: Decision"],
      description: "no generated at an indent, under block",
      style: "block",
    },
    {
      after: ["type: Decision", `generated: ${NEW_STAMP}`],
      before: ["type: Decision", "generated: ~"],
      description: "a null generated, under match",
      style: "match",
    },
    {
      after: ["type: Decision", `generated: ${NEW_STAMP}`],
      before: ["type: Decision"],
      description: "no generated, under inline",
      style: "inline",
    },
    {
      after: ["type: Decision", `generated: ${NEW_STAMP}`],
      before: [
        "type: Decision",
        "generated: { by: a/1, at: 2026-10-01T15:00:00Z }",
      ],
      description: "an inline generated, kept inline under block",
      style: "block",
    },
  ] as const)("writes $description", ({ after, before, style }) => {
    // Given - a record in that layout
    const text = record(before);

    // When - re-stamping it in that style
    const result = touchRecord({
      at: STAMP_AT,
      by: STAMP_BY,
      reason: undefined,
      shouldDraft: false,
      style,
      text,
    });

    // Then - generated laid out as the style asks, or as it was
    expect(result).toStrictEqual({ isOk: true, text: record(after) });
  });

  test.each([
    {
      after: [
        "type: Decision",
        "generated:",
        `  by: "${LONG_BY}"`,
        `  at: "${STAMP_AT}"`,
      ],
      before: ["type: Decision"],
      description: "a block mapping past 80 columns, under match",
      style: undefined,
    },
    {
      after: [
        "type: Decision",
        `generated: { by: "${LONG_BY}", at: "${STAMP_AT}" }`,
      ],
      before: ["type: Decision", "generated: ~"],
      description: "one line however wide, under inline",
      style: "inline",
    },
    {
      after: [
        "type: Decision",
        "generated:",
        `  by: "${LONG_BY}"`,
        `  at: "${STAMP_AT}"`,
        "title: A",
      ],
      before: ["type: Decision", "generated: ''", "title: A"],
      description: "a block mapping over an empty one, under match",
      style: "match",
    },
  ] as const)("writes $description", ({ after, before, style }) => {
    // Given - a record with no generated to keep

    // When - re-stamping it by a long producer
    const result = touchRecord({
      at: STAMP_AT,
      by: LONG_BY,
      reason: undefined,
      shouldDraft: false,
      style,
      text: record(before),
    });

    // Then - laid out by its width, as the style asks
    expect(result).toStrictEqual({ isOk: true, text: record(after) });
  });

  test("measures a new generated with its key", () => {
    // Given - a producer whose entry fits alone, but not after `generated: `
    const by = `claude-code/${"9".repeat(23)}`;

    // When - re-stamping a record with no generated under match
    const result = touchRecord({
      at: STAMP_AT,
      by,
      reason: undefined,
      shouldDraft: false,
      style: "match",
      text: record(["type: Decision"]),
    });

    // Then - a block mapping, since one line would pass 80 columns
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        "type: Decision",
        "generated:",
        `  by: "${by}"`,
        `  at: "${STAMP_AT}"`,
      ]),
    });
  });
});

describe("scaffoldRecord's generated", () => {
  test.each([
    {
      description: "a block mapping, under block",
      expected: BLOCK_LINES,
      style: "block",
    },
    {
      description: "one line, under match",
      expected: [`generated: ${NEW_STAMP}`],
      style: "match",
    },
  ] as const)("writes $description", ({ expected, style }) => {
    // Given - a new record's fields

    // When - scaffolding it in that style
    const text = scaffoldRecord({
      at: STAMP_AT,
      by: STAMP_BY,
      description: undefined,
      style,
      tags: [],
      title: undefined,
      type: "Decision",
    });

    // Then - generated laid out as the style asks
    expect(text).toBe(
      ["---", "type: Decision", "status: draft", ...expected, "---", ""].join(
        "\n"
      )
    );
  });
});
