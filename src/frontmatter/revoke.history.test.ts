/*
 * How a revocation treats the signer's history: it takes out only the events
 * that still count, current by OKF v0.3 (§5.3) or undatable, and keeps the
 * ones older than `generated.at`.
 */

import { describe, expect, test } from "vitest";

import { VERIFIED_BY } from "#test/records";

import { readOwnEvents, revokeRecord } from "./revoke.ts";
import { parseFrontmatter } from "./shared.ts";

/** The record's `generated` line, after the history and before the rest. */
const GENERATED = "generated: { by: a/1, at: 2026-10-05T00:00:00Z }";

/** Wrap frontmatter lines in fences, with a body after. */
function withFences(lines: readonly string[]): string {
  return `---\n${lines.join("\n")}\n---\n# Title\n`;
}

describe("revokeRecord", () => {
  test.each([
    {
      description: "the current event, keeping the one before the change",
      expected: [
        "status: draft",
        GENERATED,
        "verified:",
        `  - { by: ${VERIFIED_BY}, at: 2026-10-01T00:00:00Z }`,
      ],
      lines: [
        "status: stable",
        GENERATED,
        "verified:",
        `  - { by: ${VERIFIED_BY}, at: 2026-10-01T00:00:00Z }`,
        `  - { by: ${VERIFIED_BY}, at: 2026-10-06T00:00:00Z }`,
      ],
    },
    {
      description: "an event with no at, keeping the one before the change",
      expected: [
        "status: draft",
        GENERATED,
        `verified: [ { by: ${VERIFIED_BY}, at: 2026-10-01T00:00:00Z } ]`,
      ],
      lines: [
        "status: stable",
        GENERATED,
        `verified: [ { by: ${VERIFIED_BY}, at: 2026-10-01T00:00:00Z }, { by: ${VERIFIED_BY} } ]`,
      ],
    },
    {
      description: "an event at an unreadable time",
      expected: [
        "status: draft",
        GENERATED,
        `verified: [ { by: ${VERIFIED_BY}, at: 2026-10-01T00:00:00Z } ]`,
      ],
      lines: [
        "status: stable",
        GENERATED,
        `verified: [ { by: ${VERIFIED_BY}, at: 2026-10-01T00:00:00Z }, { by: ${VERIFIED_BY}, at: soon } ]`,
      ],
    },
    {
      description: "an event in a time §5 can't read, even one still to come",
      expected: [
        "status: draft",
        GENERATED,
        `verified: [ { by: ${VERIFIED_BY}, at: 2026-10-01T00:00:00Z } ]`,
      ],
      lines: [
        "status: stable",
        GENERATED,
        `verified: [ { by: ${VERIFIED_BY}, at: 2026-10-01T00:00:00Z }, { by: ${VERIFIED_BY}, at: 2099-01-01T00:00Z } ]`,
      ],
    },
    {
      description: "every event when generated.at can't be read",
      expected: ["status: draft", "generated: { by: a/1, at: later }"],
      lines: [
        "status: stable",
        "generated: { by: a/1, at: later }",
        "verified:",
        `  - { by: ${VERIFIED_BY}, at: 2026-10-01T00:00:00Z }`,
        `  - { by: ${VERIFIED_BY}, at: 2026-10-06T00:00:00Z }`,
      ],
    },
    {
      description:
        "the current event, stable while another's earlier event is history and a third's holds",
      expected: [
        "status: stable",
        GENERATED,
        "verified:",
        "  - { by: human:a, at: 2026-10-01T00:00:00Z }",
        "  - { by: team:b, at: 2026-10-07T00:00:00Z }",
      ],
      lines: [
        "status: stable",
        GENERATED,
        "verified:",
        "  - { by: human:a, at: 2026-10-01T00:00:00Z }",
        `  - { by: ${VERIFIED_BY}, at: 2026-10-06T00:00:00Z }`,
        "  - { by: team:b, at: 2026-10-07T00:00:00Z }",
      ],
    },
  ])("takes out $description", ({ expected, lines }) => {
    // When - revoking the signer's sign-off
    const result = revokeRecord({
      text: withFences(lines),
      verifiedBy: VERIFIED_BY,
    });

    // Then - only the events that still count gone
    expect(result).toStrictEqual({ isOk: true, text: withFences(expected) });
  });

  test("sets the status back while only another's history is left", () => {
    // Given - another signer's event from before the change
    const text = withFences([
      "status: stable",
      GENERATED,
      "verified:",
      "  - { by: human:a, at: 2026-10-01T00:00:00Z }",
      `  - { by: ${VERIFIED_BY}, at: 2026-10-06T00:00:00Z }`,
    ]);

    // When - revoking the signer's sign-off
    const result = revokeRecord({ text, verifiedBy: VERIFIED_BY });

    // Then - a draft, the other's history kept
    expect(result).toStrictEqual({
      isOk: true,
      text: withFences([
        "status: draft",
        GENERATED,
        "verified:",
        "  - { by: human:a, at: 2026-10-01T00:00:00Z }",
      ]),
    });
  });

  test("refuses a record holding only the signer's history", () => {
    // Given - the signer's only event, from before the change
    const text = withFences([
      "status: draft",
      GENERATED,
      `verified: { by: ${VERIFIED_BY}, at: 2026-10-01T00:00:00Z }`,
    ]);

    // When - revoking the signer's sign-off
    const result = revokeRecord({ text, verifiedBy: VERIFIED_BY });

    // Then - refused, saying the history stays
    expect(result).toStrictEqual({
      isOk: false,
      kind: "noSignOff",
      reason: `no current sign-off by ${VERIFIED_BY}; earlier ones stay as history`,
    });
  });
});

describe("readOwnEvents", () => {
  test.each([
    {
      description: "a current event",
      expected: true,
      verified: `{ by: ${VERIFIED_BY}, at: 2026-10-06T00:00:00Z }`,
    },
    {
      description: "only history",
      expected: false,
      verified: `{ by: ${VERIFIED_BY}, at: 2026-10-01T00:00:00Z }`,
    },
    {
      description: "an event with no at",
      expected: true,
      verified: `[ { by: ${VERIFIED_BY}, at: 2026-10-01T00:00:00Z }, { by: ${VERIFIED_BY} } ]`,
    },
    {
      description: "only another signer's current event",
      expected: false,
      verified: "{ by: human:a, at: 2026-10-06T00:00:00Z }",
    },
    {
      description: "a current event through an alias",
      expected: true,
      verified: `[ &own { by: ${VERIFIED_BY}, at: 2026-10-06T00:00:00Z }, *own ]`,
    },
    {
      description: "no verified field",
      expected: false,
      verified: undefined,
    },
  ])(
    "finds a revocable event: $expected, for $description",
    ({ expected, verified }) => {
      // Given - a record changed on 2026-10-05
      const doc = parseFrontmatter(
        [
          GENERATED,
          ...(verified === undefined ? [] : [`verified: ${verified}`]),
        ]
          .join("\n")
          .concat("\n")
      );

      // When - asking whether a revocation would take something out
      const events = readOwnEvents({ doc, verifiedBy: VERIFIED_BY });

      // Then - only for an event that still counts
      expect(events.some(({ isRevocable }) => isRevocable)).toBe(expected);
    }
  );
});
