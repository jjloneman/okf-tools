/*
 * The events okf-tools' trust rules count, read over every event, history
 * included: each actor once, by its latest event that's current and not
 * ahead of the clock.
 */

import { describe, expect, test } from "vitest";

import { concept } from "#test/repo";

import { readCheckedFile } from "./check-file.ts";
import { readParsed } from "./spec-readers.ts";
import { readCurrentEvents } from "./trust-events.ts";

/** A `generated` before every current event below. */
const GENERATED = "generated: { by: a/1, at: 2026-10-05T00:00:00Z }";

/** Read a record's events as the trust rules count them. */
function readEvents(lines: readonly string[]): {
  /** The event's `at`. @example "2026-10-06T00:00:00Z" */
  at: string;

  /** The event's actor. @example "human:a" */
  by: string;
}[] {
  const parsed = readParsed(
    readCheckedFile({
      bundleDir: "kb",
      doesExist: () => true,
      filePath: "kb/a.md",
      text: concept([GENERATED, ...lines]),
    })
  );

  return (parsed === undefined ? [] : readCurrentEvents(parsed)).map(
    ({ at, by }) => ({ at, by })
  );
}

describe("readCurrentEvents", () => {
  test.each([
    {
      description: "an actor's latest of two current events",
      expected: [{ at: "2026-10-07T00:00:00Z", by: "human:a" }],
      lines: [
        "verified:",
        "  - { by: human:a, at: 2026-10-07T00:00:00Z }",
        "  - { by: human:a, at: 2026-10-06T00:00:00Z }",
      ],
    },
    {
      description:
        "an actor's current event when its latest is ahead of the clock",
      expected: [{ at: "2026-10-06T00:00:00Z", by: "human:a" }],
      lines: [
        "verified:",
        "  - { by: human:a, at: 2026-10-06T00:00:00Z }",
        "  - { by: human:a, at: 2999-01-01T00:00:00Z }",
      ],
    },
    {
      description: "no event when every one is history",
      expected: [],
      lines: [
        "verified:",
        "  - { by: human:a, at: 2026-10-01T00:00:00Z }",
        "  - { by: team:b, at: 2026-10-02T00:00:00Z }",
      ],
    },
    {
      description:
        "each actor once, in the order each first appears among those counted",
      expected: [
        { at: "2026-10-06T00:00:00Z", by: "human:a" },
        { at: "2026-10-08T00:00:00Z", by: "team:b" },
      ],
      lines: [
        "verified:",
        "  - { by: team:b, at: 2026-10-01T00:00:00Z }",
        "  - { by: human:a, at: 2026-10-06T00:00:00Z }",
        "  - { by: team:b, at: 2026-10-08T00:00:00Z }",
      ],
    },
  ])("reads $description", ({ expected, lines }) => {
    // When/Then - the events counted
    expect(readEvents(lines)).toStrictEqual(expected);
  });
});
