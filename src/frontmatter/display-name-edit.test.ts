import { describe, expect, test } from "vitest";
import { Scalar, YAMLMap } from "yaml";

import { record, SIGNED_AT, VERIFIED_BY } from "#test/records";

import { readNodeStart } from "./display-name-edit.ts";
import { verifyRecord } from "./edit.ts";

/** When the fabricated records were generated, before every event. */
const GENERATED =
  'generated: { by: claude-code/model, at: "2026-10-01T15:00:00Z" }';

/** An event of the signer's after `GENERATED`, which a sign-off renews. */
const EARLIER_AT = "2026-10-01T16:00:00Z";

/** The display name the map gives the signer. */
const NAME = "Ada Lovelace";

/** The renewed `at`, double-quoted, as a renewal writes it. */
const RENEWED_AT = `"${SIGNED_AT}"`;

/** The record a sign-off should leave, with the given `verified` lines. */
function signed(verified: readonly string[]): string {
  return record(["status: stable", GENERATED, ...verified]);
}

/** Sign a record whose frontmatter has the given `verified` lines. */
function signOff(params: {
  /** The display name to write, if any. @example "Ada Lovelace" */
  displayName?: string | undefined;

  /** The `verified` field's lines. @example ["verified:", "  - by: a"] */
  verified: readonly string[];
}): ReturnType<typeof verifyRecord> {
  const { displayName, verified } = params;

  return verifyRecord({
    at: SIGNED_AT,
    displayName,
    text: record(["status: stable", GENERATED, ...verified]),
    verifiedBy: VERIFIED_BY,
  });
}

describe("verifyRecord's display name, on a renewal", () => {
  test.each([
    {
      description: "adds one to a flow event",
      displayName: NAME,
      expected: [
        "verified:",
        `  - { by: "${VERIFIED_BY}", at: ${RENEWED_AT}, x-okf-display-name: "${NAME}" }`,
      ],
      verified: [
        "verified:",
        `  - { by: "${VERIFIED_BY}", at: "${EARLIER_AT}" }`,
      ],
    },
    {
      description: "keeps one a flow event already holds",
      displayName: NAME,
      expected: [
        "verified:",
        `  - { by: "${VERIFIED_BY}", at: ${RENEWED_AT}, x-okf-display-name: "${NAME}" }`,
      ],
      verified: [
        "verified:",
        `  - { by: "${VERIFIED_BY}", at: "${EARLIER_AT}", x-okf-display-name: "${NAME}" }`,
      ],
    },
    {
      description: "rewrites another name in a flow event",
      displayName: NAME,
      expected: [
        "verified:",
        `  - { by: "${VERIFIED_BY}", at: ${RENEWED_AT}, x-okf-display-name: "${NAME}" }`,
      ],
      verified: [
        "verified:",
        `  - { by: "${VERIFIED_BY}", at: "${EARLIER_AT}", x-okf-display-name: "Ada" }`,
      ],
    },
    {
      description: "removes the last pair of a flow event",
      displayName: undefined,
      expected: [
        "verified:",
        `  - { by: "${VERIFIED_BY}", at: ${RENEWED_AT} }`,
      ],
      verified: [
        "verified:",
        `  - { by: "${VERIFIED_BY}", at: "${EARLIER_AT}", x-okf-display-name: "Ada" }`,
      ],
    },
    {
      description: "removes the last pair of a flow event a comment follows",
      displayName: undefined,
      expected: [
        "verified:",
        `  - { by: "${VERIFIED_BY}", at: ${RENEWED_AT} } # in person`,
      ],
      verified: [
        "verified:",
        `  - { by: "${VERIFIED_BY}", at: "${EARLIER_AT}", x-okf-display-name: "Ada" } # in person`,
      ],
    },
    {
      description: "removes a middle pair of a flow event",
      displayName: undefined,
      expected: [
        "verified:",
        `  - { by: "${VERIFIED_BY}", at: ${RENEWED_AT} }`,
      ],
      verified: [
        "verified:",
        `  - { by: "${VERIFIED_BY}", x-okf-display-name: "Ada", at: "${EARLIER_AT}" }`,
      ],
    },
    {
      description: "removes the first pair of a flow event",
      displayName: undefined,
      expected: [
        "verified:",
        `  - { by: "${VERIFIED_BY}", at: ${RENEWED_AT} }`,
      ],
      verified: [
        "verified:",
        `  - { x-okf-display-name: Ada, by: "${VERIFIED_BY}", at: "${EARLIER_AT}" }`,
      ],
    },
    {
      description: "adds one to a block event",
      displayName: NAME,
      expected: [
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: ${RENEWED_AT}`,
        `    x-okf-display-name: "${NAME}"`,
      ],
      verified: [
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: "${EARLIER_AT}"`,
      ],
    },
    {
      description: "removes the last line of a block event",
      displayName: undefined,
      expected: [
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: ${RENEWED_AT}`,
      ],
      verified: [
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: "${EARLIER_AT}"`,
        '    x-okf-display-name: "Ada"',
      ],
    },
    {
      description: "removes the first line of a block event",
      displayName: undefined,
      expected: [
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: ${RENEWED_AT}`,
      ],
      verified: [
        "verified:",
        '  - x-okf-display-name: "Ada"',
        `    by: "${VERIFIED_BY}"`,
        `    at: "${EARLIER_AT}"`,
      ],
    },
    {
      description: "rewrites a plain name quoted",
      displayName: "Ada",
      expected: [
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: ${RENEWED_AT}`,
        '    x-okf-display-name: "Ada"',
      ],
      verified: [
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: "${EARLIER_AT}"`,
        "    x-okf-display-name: Ada",
      ],
    },
    {
      description: "fills in an empty value",
      displayName: "Ada",
      expected: [
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: ${RENEWED_AT}`,
        '    x-okf-display-name: "Ada"',
      ],
      verified: [
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: "${EARLIER_AT}"`,
        "    x-okf-display-name:",
      ],
    },
    {
      description: "adds one to a bare block event",
      displayName: NAME,
      expected: [
        "verified:",
        `  by: "${VERIFIED_BY}"`,
        `  at: ${RENEWED_AT}`,
        `  x-okf-display-name: "${NAME}"`,
      ],
      verified: [
        "verified:",
        `  by: "${VERIFIED_BY}"`,
        `  at: "${EARLIER_AT}"`,
      ],
    },
    {
      description: "removes one from a bare flow event",
      displayName: undefined,
      expected: [`verified: { by: "${VERIFIED_BY}", at: ${RENEWED_AT} }`],
      verified: [
        `verified: { by: "${VERIFIED_BY}", at: "${EARLIER_AT}", x-okf-display-name: "Ada" }`,
      ],
    },
    {
      description: "adds one with the at an event lacks, in one place",
      displayName: NAME,
      expected: [
        "verified:",
        `  - { by: "${VERIFIED_BY}", at: ${RENEWED_AT}, x-okf-display-name: "${NAME}" }`,
      ],
      verified: ["verified:", `  - { by: "${VERIFIED_BY}" }`],
    },
    {
      description: "leaves an event with no name as it is",
      displayName: undefined,
      expected: [
        "verified:",
        `  - { by: "${VERIFIED_BY}", at: ${RENEWED_AT} }`,
      ],
      verified: [
        "verified:",
        `  - { by: "${VERIFIED_BY}", at: "${EARLIER_AT}" }`,
      ],
    },
  ])("$description", ({ displayName, expected, verified }) => {
    // When - renewing the signer's event
    const result = signOff({ displayName, verified });

    // Then - the name brought in line, every other pair as written
    expect(result).toStrictEqual({ isOk: true, text: signed(expected) });
  });

  test.each([
    {
      description: "a block scalar",
      reason:
        "the signer's x-okf-display-name isn't a one-line value okf can rewrite",
      verified: [
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: "${EARLIER_AT}"`,
        "    x-okf-display-name: >-",
        "      Ada",
      ],
    },
    {
      description: "a quoted value over two lines",
      reason:
        "the signer's x-okf-display-name isn't a one-line value okf can rewrite",
      verified: [
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: "${EARLIER_AT}"`,
        '    x-okf-display-name: "Ada',
        '      Lovelace"',
      ],
    },
    {
      description: "a comment beside the last pair",
      reason:
        "the signer's x-okf-display-name has a comment beside it that removing it would take or move",
      verified: [
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: "${EARLIER_AT}"`,
        '    x-okf-display-name: "Ada" # from the map',
      ],
    },
    {
      description: "a comment after the last pair, inside a wrapped event",
      reason:
        "the signer's x-okf-display-name has a comment beside it that removing it would take or move",
      verified: [
        `verified: { by: "${VERIFIED_BY}", at: "${EARLIER_AT}",`,
        '  x-okf-display-name: "Ada" # from the map',
        "  }",
      ],
    },
    {
      description: "a comment between it and the next pair",
      reason:
        "the signer's x-okf-display-name has a comment beside it that removing it would take or move",
      verified: [
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        '    x-okf-display-name: "Ada" # from the map',
        `    at: "${EARLIER_AT}"`,
      ],
    },
    {
      description: "a key that isn't plain text",
      reason:
        "the signer's event has a key that isn't plain text, so its x-okf-display-name can't be found",
      verified: [
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: "${EARLIER_AT}"`,
        '    x-okf-display-name: "Ada"',
        "    ? [note]",
        "    : kept",
      ],
    },
  ])(
    "refuses to remove a name held in $description",
    ({ reason, verified }) => {
      // When - renewing with no name
      const result = signOff({ displayName: undefined, verified });

      // Then - a hand edit, naming why
      expect(result).toMatchObject({
        isOk: false,
        kind: "unsupportedLayout",
        reason: expect.stringContaining(reason) as string,
      });
    }
  );

  test("refuses to add a name beside a key that isn't plain text", () => {
    // Given - an event with a collection for a key
    const verified = [
      "verified:",
      `  - by: "${VERIFIED_BY}"`,
      `    at: "${EARLIER_AT}"`,
      "    ? [note]",
      "    : kept",
    ];

    // When - renewing with a name
    const result = signOff({ displayName: NAME, verified });

    // Then - refused, since the key could name the display name too
    expect(result).toMatchObject({
      isOk: false,
      kind: "unsupportedLayout",
      reason: expect.stringContaining("a key that isn't plain text") as string,
    });
  });

  test("keeps a name it already holds beside a key that isn't plain text", () => {
    // Given - an event already holding the name, beside a collection key
    const verified = [
      "verified:",
      `  - by: "${VERIFIED_BY}"`,
      `    at: "${EARLIER_AT}"`,
      `    x-okf-display-name: "${NAME}"`,
      "    ? [note]",
      "    : kept",
    ];

    // When - renewing with the same name
    const result = signOff({ displayName: NAME, verified });

    // Then - only the time renewed, since the name needs no edit
    expect(result).toStrictEqual({
      isOk: true,
      text: signed([
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: ${RENEWED_AT}`,
        `    x-okf-display-name: "${NAME}"`,
        "    ? [note]",
        "    : kept",
      ]),
    });
  });

  test("keeps a name whose value holds a hash, when removing it", () => {
    // Given - a quoted name with a hash in it, which is no comment
    const verified = [
      "verified:",
      `  - { by: "${VERIFIED_BY}", at: "${EARLIER_AT}", x-okf-display-name: "Ada #1" }`,
    ];

    // When - renewing with no name
    const result = signOff({ displayName: undefined, verified });

    // Then - removed, the hash read as part of the value
    expect(result).toStrictEqual({
      isOk: true,
      text: signed([
        "verified:",
        `  - { by: "${VERIFIED_BY}", at: ${RENEWED_AT} }`,
      ]),
    });
  });
});

describe("verifyRecord's display name, on a new event", () => {
  test("writes it after the time, quoted", () => {
    // Given - a record changed since its last sign-off
    const text = record([
      "status: draft",
      'generated: { by: claude-code/model, at: "2026-10-02T00:00:00Z" }',
      "verified:",
      `  - { by: "${VERIFIED_BY}", at: "${EARLIER_AT}" }`,
    ]);

    // When - signing it off with a name
    const result = verifyRecord({
      at: SIGNED_AT,
      displayName: NAME,
      text,
      verifiedBy: VERIFIED_BY,
    });

    // Then - a new event holding the name, as a block, since one line would
    // run past 80 columns
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        "status: stable",
        'generated: { by: claude-code/model, at: "2026-10-02T00:00:00Z" }',
        "verified:",
        `  - { by: "${VERIFIED_BY}", at: "${EARLIER_AT}" }`,
        `  - by: "${VERIFIED_BY}"`,
        `    at: "${SIGNED_AT}"`,
        `    x-okf-display-name: "${NAME}"`,
      ]),
    });
  });

  test("writes a short one on one line", () => {
    // Given - a record never signed off
    const text = record(["status: draft", GENERATED]);

    // When - signing it off with a short name, inline
    const result = verifyRecord({
      at: SIGNED_AT,
      displayName: "Ada",
      style: "inline",
      text,
      verifiedBy: VERIFIED_BY,
    });

    // Then - the name after the time, on the event's one line
    expect(result).toMatchObject({
      isOk: true,
      text: expect.stringContaining(
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}", x-okf-display-name: "Ada" }`
      ) as string,
    });
  });

  test("writes the name composed", () => {
    // Given - a name typed decomposed
    const decomposed = `Jose${String.fromCodePoint(0x3_01)}`;

    // When - signing a first event with it
    const result = verifyRecord({
      at: SIGNED_AT,
      displayName: decomposed,
      text: record(["status: draft", GENERATED]),
      verifiedBy: VERIFIED_BY,
    });

    // Then - written as one character
    expect(result).toMatchObject({
      isOk: true,
      text: expect.stringContaining('x-okf-display-name: "José"') as string,
    });
  });

  test.each([
    {
      description: "a blank name",
      displayName: " ",
      problem: "is blank",
      shown: '" "',
    },
    {
      description: "a name with white space at an end",
      displayName: "Ada ",
      problem: "starts or ends with white space",
      shown: '"Ada "',
    },
    {
      description: "a name with a line break",
      displayName: "Ada\nLovelace",
      problem: "holds a character a name can't",
      shown: String.raw`"Ada\nLovelace"`,
    },
    {
      description: "a name with a bidirectional override, shown escaped",
      displayName: "Ada\u{202E}evil",
      problem: "holds a character a name can't",
      shown: `"Ada\\u202eevil"`,
    },
  ])("refuses $description", ({ displayName, problem, shown }) => {
    // When - signing with it
    const result = verifyRecord({
      at: SIGNED_AT,
      displayName,
      text: record(["status: draft", GENERATED]),
      verifiedBy: VERIFIED_BY,
    });

    // Then - refused as a bad parameter, quoting the name
    expect(result).toMatchObject({
      isOk: false,
      kind: "invalidParams",
      reason: expect.stringContaining(
        `the display name ${shown} ${problem}`
      ) as string,
    });
  });
});

describe("readNodeStart", () => {
  test("reads a placed scalar's first character", () => {
    // Given - a scalar the parse placed at 4
    const node = new Scalar("by");

    node.range = [4, 6, 6];

    // When/Then - where it starts
    expect(readNodeStart(node)).toBe(4);
  });

  test("reads anything else where it ends, so a span is never reversed", () => {
    // Given - a flow map the parse placed from 2 to 9
    const node = new YAMLMap();

    node.flow = true;
    node.range = [2, 9, 9];

    // When/Then - its end
    expect(readNodeStart(node)).toBe(9);
  });
});
