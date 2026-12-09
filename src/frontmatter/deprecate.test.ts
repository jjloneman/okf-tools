import { describe, expect, test } from "vitest";

import {
  NEW_STAMP,
  OLD_STAMP,
  record,
  STAMP_AT,
  STAMP_BY,
} from "#test/records";

import { deprecateRecord } from "./deprecate.ts";

/** The `verified` line of a record signed off before it's deprecated. */
const SIGNED = "verified: { by: human:a, at: 2026-10-02T13:30:00Z }";

describe("deprecateRecord", () => {
  test.each([
    {
      after: [
        "type: Decision",
        "status: deprecated",
        `generated: ${NEW_STAMP}`,
        SIGNED,
      ],
      before: [
        "type: Decision",
        "status: stable",
        `generated: ${OLD_STAMP}`,
        SIGNED,
      ],
      description: "a signed-off record, keeping its sign-off",
      supersededBy: undefined,
    },
    {
      after: [
        "type: Decision",
        "status: deprecated",
        "superseded_by: /b.md",
        `generated: ${NEW_STAMP}`,
      ],
      before: ["type: Decision", "status: draft", `generated: ${OLD_STAMP}`],
      description: "a draft with a replacement, after its status",
      supersededBy: "/b.md",
    },
    {
      after: [
        "type: Decision",
        `generated: ${NEW_STAMP}`,
        "status: deprecated",
        "superseded_by: /b.md",
      ],
      before: ["type: Decision"],
      description: "a record with no status or generated",
      supersededBy: "/b.md",
    },
    {
      after: [
        "status: deprecated",
        "superseded_by: /c.md",
        `generated: ${NEW_STAMP}`,
      ],
      before: [
        "status: deprecated",
        "superseded_by: /b.md",
        `generated: ${OLD_STAMP}`,
      ],
      description: "a deprecated record, renaming its replacement",
      supersededBy: "/c.md",
    },
  ])("deprecates $description", ({ after, before, supersededBy }) => {
    // Given - a record
    const text = record(before);

    // When - deprecating it
    const result = deprecateRecord({
      at: STAMP_AT,
      by: STAMP_BY,
      supersededBy,
      text,
    });

    // Then - deprecated and re-stamped, nothing else changed
    expect(result).toStrictEqual({ isOk: true, text: record(after) });
  });

  test("refuses what touchRecord refuses", () => {
    // Given - a record whose generated isn't a mapping
    const text = record(["status: stable", "generated: [a]"]);

    // When - deprecating it
    const result = deprecateRecord({
      at: STAMP_AT,
      by: STAMP_BY,
      supersededBy: undefined,
      text,
    });

    // Then - refused, saying why
    expect(result).toStrictEqual({
      isOk: false,
      kind: "unsupportedLayout",
      reason: "`generated` isn't a mapping; edit the record by hand",
    });
  });

  test("refuses what writeFields refuses", () => {
    // Given - a record whose status is a list
    const text = record(["status: [stable]", `generated: ${OLD_STAMP}`]);

    // When - deprecating it
    const result = deprecateRecord({
      at: STAMP_AT,
      by: STAMP_BY,
      supersededBy: undefined,
      text,
    });

    // Then - refused, saying why
    expect(result).toStrictEqual({
      isOk: false,
      kind: "unsupportedLayout",
      reason: "`status` isn't a single value; edit the record by hand",
    });
  });
});
