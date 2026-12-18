/*
 * The layouts Prettier wraps a `verified` event or list into, and the block
 * mappings `okf.style` asks for: each signed, renewed and revoked in place.
 */

import { describe, expect, test } from "vitest";

import { record, SIGNED_AT, VERIFIED_BY } from "#test/records";

import { verifyRecord } from "./edit.ts";
import { revokeRecord } from "./revoke.ts";

/** A signer's event older than `GENERATED_AT`, so the record changed since. */
const EARLY_AT = "2026-09-28T09:00:00Z";

/** A signer's event after `GENERATED_AT`, so nothing changed since it. */
const CURRENT_AT = "2026-10-01T16:00:00Z";

/** A `generated` field on one line. */
const GENERATED_LINE =
  "generated: { by: claude-code/model, at: 2026-10-01T15:00:00Z }";

/** An actor too long for its event to fit on one line in a `-` list. */
const LONG_BY = "human:TrazomGnagflow1756 (Wolfgang Amadeus Mozart)";

/** Sign a record off as `VERIFIED_BY`, or as the signer given. */
function signOff(params: {
  /** The frontmatter's lines. @example ["status: draft"] */
  lines: readonly string[];

  /** The style asked for. @example "block" */
  style?: "block" | "inline" | "match";

  /** Who signs. @example "human:jjloneman" */
  verifiedBy?: string;
}): ReturnType<typeof verifyRecord> {
  const { lines, style, verifiedBy = VERIFIED_BY } = params;

  return verifyRecord({
    at: SIGNED_AT,
    style,
    text: record(lines),
    verifiedBy,
  });
}

describe("verifyRecord on a wrapped event", () => {
  test("renews only the at of a wrapped event, keeping a comment in it", () => {
    // Given - the signer's current event, as Prettier wraps a list item
    const lines = [
      GENERATED_LINE,
      "verified:",
      "  - {",
      `      by: ${VERIFIED_BY}, # me`,
      `      at: ${CURRENT_AT},`,
      "    }",
    ];

    // When - signing it off again
    const result = signOff({ lines });

    // Then - only the at changes
    expect(result).toStrictEqual({
      isOk: true,
      text: record(lines).replace(CURRENT_AT, `"${SIGNED_AT}"`),
    });
  });

  test("appends one line after a wrapped event", () => {
    // Given - someone's wrapped event in a list
    const lines = [
      GENERATED_LINE,
      "verified:",
      "  - {",
      `      by: "${LONG_BY}",`,
      `      at: "${EARLY_AT}",`,
      "    }",
    ];

    // When - signing it off
    const result = signOff({ lines });

    // Then - the new event on one line after it, since it fits
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        ...lines,
        `  - { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ]),
    });
  });

  test("appends to a wrapped flow list, on a line of its own", () => {
    // Given - a flow list Prettier wrapped, with a trailing comma
    const lines = [
      GENERATED_LINE,
      "verified:",
      "  [",
      `    { by: "${LONG_BY}", at: "${EARLY_AT}" },`,
      "  ]",
    ];

    // When - signing it off in the block style
    const result = signOff({ lines, style: "block" });

    // Then - one line at the items' indent, the trailing comma kept
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        GENERATED_LINE,
        "verified:",
        "  [",
        `    { by: "${LONG_BY}", at: "${EARLY_AT}" },`,
        `    { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" },`,
        "  ]",
      ]),
    });
  });

  test("turns a wrapped bare mapping into a list, indenting its lines", () => {
    // Given - a bare event Prettier wrapped onto the lines after its key
    const lines = [
      GENERATED_LINE,
      "verified:",
      "  {",
      `    by: "${LONG_BY}",`,
      `    at: "${EARLY_AT}",`,
      "  }",
    ];

    // When - signing it off
    const result = signOff({ lines });

    // Then - the mapping the list's first item, the event after it
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        GENERATED_LINE,
        "verified:",
        "  - {",
        `      by: "${LONG_BY}",`,
        `      at: "${EARLY_AT}",`,
        "    }",
        `  - { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ]),
    });
  });

  test("turns a bare mapping wrapped from its key's line into a list", () => {
    // Given - a bare event wrapped by hand, opening on the key's line
    const lines = [
      GENERATED_LINE,
      `verified: { by: "${LONG_BY}",`,
      `    at: "${EARLY_AT}" }`,
    ];

    // When - signing it off
    const result = signOff({ lines });

    // Then - the mapping the list's first item, its later line under it
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        GENERATED_LINE,
        "verified:",
        `  - { by: "${LONG_BY}",`,
        `        at: "${EARLY_AT}" }`,
        `  - { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ]),
    });
  });
});

describe("verifyRecord's block events", () => {
  test.each([
    { description: "absent", lines: [GENERATED_LINE] },
    { description: "null", lines: [GENERATED_LINE, "verified: ~"] },
  ])(
    "starts a list with a first event too wide for one line, $description",
    ({ lines }) => {
      // Given - a record with no event, and a one-line generated

      // When - a long actor signs it off under match
      const result = signOff({ lines, verifiedBy: LONG_BY });

      // Then - a block mapping in a one-item list
      expect(result).toStrictEqual({
        isOk: true,
        text: record([
          GENERATED_LINE,
          "verified:",
          `  - by: "${LONG_BY}"`,
          `    at: "${SIGNED_AT}"`,
        ]),
      });
    }
  );

  test.each([
    { description: "absent", lines: [GENERATED_LINE] },
    { description: "null", lines: [GENERATED_LINE, "verified: ~"] },
  ])("measures a bare first event with its key, $description", ({ lines }) => {
    // Given - an actor whose event fits after `- `, but not after the key
    const verifiedBy = `human:${"a".repeat(30)}`;

    // When - signing it off under match
    const result = signOff({ lines, verifiedBy });

    // Then - a one-item list, where it fits, since bare would pass 80
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        GENERATED_LINE,
        "verified:",
        `  - { by: "${verifiedBy}", at: "${SIGNED_AT}" }`,
      ]),
    });
  });

  test("writes one line however wide, under inline", () => {
    // Given - a record with no event

    // When - a long actor signs it off under inline
    const result = signOff({
      lines: [GENERATED_LINE],
      style: "inline",
      verifiedBy: LONG_BY,
    });

    // Then - bare, on one line
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        GENERATED_LINE,
        `verified: { by: "${LONG_BY}", at: "${SIGNED_AT}" }`,
      ]),
    });
  });

  test("single-quotes an actor holding a double quote", () => {
    // Given - a record with no event

    // When - an actor with a " signs it off under block
    const result = signOff({
      lines: [GENERATED_LINE],
      style: "block",
      verifiedBy: 'human:Dwayne "The Rock" Johnson',
    });

    // Then - the by single-quoted, on its own line
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        GENERATED_LINE,
        "verified:",
        `  - by: 'human:Dwayne "The Rock" Johnson'`,
        `    at: "${SIGNED_AT}"`,
      ]),
    });
  });

  test("keeps CRLF line endings", () => {
    // Given - a record whose lines end in CRLF
    const text = record([GENERATED_LINE, "verified:"]).replaceAll("\n", "\r\n");

    // When - signing it off under block
    const result = verifyRecord({
      at: SIGNED_AT,
      style: "block",
      text,
      verifiedBy: VERIFIED_BY,
    });

    // Then - each new line ends in CRLF too
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        GENERATED_LINE,
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: "${SIGNED_AT}"`,
      ]).replaceAll("\n", "\r\n"),
    });
  });

  test("appends a block event after one-line ones, when too wide", () => {
    // Given - someone's one-line event
    const lines = [
      GENERATED_LINE,
      "verified:",
      `  - { by: human:someone, at: ${EARLY_AT} }`,
    ];

    // When - a long actor signs it off under match
    const result = signOff({ lines, verifiedBy: LONG_BY });

    // Then - the long event a block mapping, the other kept
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        ...lines,
        `  - by: "${LONG_BY}"`,
        `    at: "${SIGNED_AT}"`,
      ]),
    });
  });
});

describe("revokeRecord on a wrapped list", () => {
  test("takes out the signer's own lines, keeping the trailing comma", () => {
    // Given - a wrapped flow list holding the signer's event and another
    const lines = [
      GENERATED_LINE,
      "status: stable",
      "verified:",
      "  [",
      `    { by: human:someone, at: ${EARLY_AT} },`,
      `    { by: ${VERIFIED_BY}, at: ${CURRENT_AT} },`,
      "  ]",
    ];

    // When - revoking the signer's sign-off
    const result = revokeRecord({
      text: record(lines),
      verifiedBy: VERIFIED_BY,
    });

    // Then - the other event's lines kept as written
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        GENERATED_LINE,
        "status: draft",
        "verified:",
        "  [",
        `    { by: human:someone, at: ${EARLY_AT} },`,
        "  ]",
      ]),
    });
  });

  test("takes out a wrapped item spread over several lines", () => {
    // Given - the signer's item wrapped over several lines, before another
    const lines = [
      GENERATED_LINE,
      "verified:",
      "  [",
      "    {",
      `      by: ${VERIFIED_BY},`,
      `      at: ${CURRENT_AT},`,
      "    },",
      `    { by: human:someone, at: ${EARLY_AT} },`,
      "  ]",
    ];

    // When - revoking the signer's sign-off
    const result = revokeRecord({
      text: record(lines),
      verifiedBy: VERIFIED_BY,
    });

    // Then - every line of that item gone, the other kept, and drafted
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        "status: draft",
        GENERATED_LINE,
        "verified:",
        "  [",
        `    { by: human:someone, at: ${EARLY_AT} },`,
        "  ]",
      ]),
    });
  });
});
