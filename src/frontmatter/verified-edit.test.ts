import { describe, expect, test } from "vitest";

import { BODY, record, SIGNED_AT, VERIFIED_BY } from "#test/records";

import { verifyRecord } from "./edit.ts";

/** A signer's event older than `GENERATED_AT`, so the record changed since. */
const EARLY_AT = "2026-09-28T09:00:00Z";

/** A signer's event after `GENERATED_AT`, so nothing changed since it. */
const CURRENT_AT = "2026-10-01T16:00:00Z";

/** When the fabricated records were last generated. */
const GENERATED_AT = "2026-10-01T15:00:00Z";

/** A `generated` field on one line, at `GENERATED_AT`. */
const GENERATED_LINE =
  "generated: { by: claude-code/model, at: " + GENERATED_AT + " }";

/** A `generated` field as a block mapping, at `GENERATED_AT`. */
const GENERATED_BLOCK = [
  "generated:",
  "  by: claude-code/model",
  `  at: ${GENERATED_AT}`,
];

/** The event a sign-off appends: `VERIFIED_BY` at `SIGNED_AT`. */
const NEW_EVENT = `{ by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`;

/** The same event as a `-` list item laid out as a block mapping. */
const NEW_BLOCK_ITEM = [
  `  - by: "${VERIFIED_BY}"`,
  `    at: "${SIGNED_AT}"`,
] as const;

/** How a renewed `at` is written: `SIGNED_AT`, double-quoted. */
const RENEWED_AT = `"${SIGNED_AT}"`;

/** Sign a record off as `VERIFIED_BY`, at `SIGNED_AT` unless given. */
function signOff(params: {
  /** When it's signed off. @example "2026-10-02T13:30:00Z" */
  at?: string;

  /** The frontmatter's lines. @example ["status: draft"] */
  lines: readonly string[];

  /** Where a first event goes. @example "block" */
  style?: "block" | "inline" | "match";
}): ReturnType<typeof verifyRecord> {
  const { at = SIGNED_AT, lines, style } = params;

  return verifyRecord({
    at,
    style,
    text: record(lines),
    verifiedBy: VERIFIED_BY,
  });
}

describe("verifyRecord's history", () => {
  test("appends an event after a change, the earlier kept as is", () => {
    // Given - the signer's event, oddly spelled, older than generated.at
    const earlier = `  - {by: '${VERIFIED_BY}',   at: ${EARLY_AT}} # first`;
    const lines = [GENERATED_LINE, "verified:", earlier, "title: T"];

    // When - signing it off again
    const result = signOff({ lines });

    // Then - a new event after it, the earlier line untouched
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        GENERATED_LINE,
        "verified:",
        earlier,
        `  - ${NEW_EVENT}`,
        "title: T",
      ]),
    });
  });

  test.each([
    { at: CURRENT_AT, description: "after generated.at" },
    { at: GENERATED_AT, description: "at generated.at" },
    { at: "2026-10-01T15:00:00.000Z", description: "at it, to the ms" },
  ])("renews the signer's event when it's $description", ({ at }) => {
    // Given - the signer's event, no earlier than the last generation
    const lines = [
      GENERATED_LINE,
      `verified: { by: ${VERIFIED_BY}, at: ${at} }`,
    ];

    // When - signing it off again
    const result = signOff({ lines });

    // Then - its at renewed, double-quoted, with no second event
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        GENERATED_LINE,
        `verified: { by: ${VERIFIED_BY}, at: ${RENEWED_AT} }`,
      ]),
    });
  });

  test.each([
    { description: "an older event of the signer's", ownAt: EARLY_AT },
    { description: "a current event of the signer's", ownAt: CURRENT_AT },
  ])("refuses an at before generated.at, with $description", ({ ownAt }) => {
    // Given - a sign-off dated before the last generation, as a clock
    // behind the producer's writes it
    const lines = [
      GENERATED_LINE,
      `verified: { by: ${VERIFIED_BY}, at: ${ownAt} }`,
    ];

    // When - signing it off at that time
    const result = signOff({ at: "2026-09-30T00:00:00Z", lines });

    // Then - refused, with the signer's event kept as it was
    expect(result).toStrictEqual({
      isOk: false,
      kind: "invalidParams",
      reason:
        'the timestamp "2026-09-30T00:00:00Z" is before generated.at, so the sign-off would never be current',
    });
  });

  test.each([
    { description: "no generated", generated: [] },
    {
      description: "a generated with no at",
      generated: ["generated: { by: claude-code/model }"],
    },
    {
      description: "a generated.at that isn't a timestamp",
      generated: ["generated: { by: claude-code/model, at: soon }"],
    },
    {
      description: "a generated with no by",
      generated: [`generated: { at: ${GENERATED_AT} }`],
    },
  ])("renews an old event in a record with $description", ({ generated }) => {
    // Given - the signer's old event, and no generated.at to judge it by
    const lines = [
      ...generated,
      `verified: { by: ${VERIFIED_BY}, at: '${EARLY_AT}' }`,
    ];

    // When - signing it off again
    const result = signOff({ lines });

    // Then - renewed in place, its single quotes now double
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        ...generated,
        `verified: { by: ${VERIFIED_BY}, at: ${RENEWED_AT} }`,
      ]),
    });
  });

  test.each([
    {
      description: "that isn't a timestamp",
      entry: `{ by: ${VERIFIED_BY}, at: soon }`,
      expected: `{ by: ${VERIFIED_BY}, at: ${RENEWED_AT} }`,
    },
    {
      description: "a time with no offset, which §5 can't read",
      entry: `{ by: ${VERIFIED_BY}, at: 2099-01-01 00:00:00 }`,
      expected: `{ by: ${VERIFIED_BY}, at: ${RENEWED_AT} }`,
    },
    {
      description: "that's missing",
      entry: `{ by: ${VERIFIED_BY} }`,
      expected: `{ by: ${VERIFIED_BY}, at: ${RENEWED_AT} }`,
    },
  ])("renews the signer's event whose at is $description", (row) => {
    // Given - the signer's undated event, in a record generated since
    const lines = [GENERATED_LINE, `verified: [${row.entry}]`];

    // When - signing it off again
    const result = signOff({ lines });

    // Then - dated in place, double-quoted
    expect(result).toStrictEqual({
      isOk: true,
      text: record([GENERATED_LINE, `verified: [${row.expected}]`]),
    });
  });

  test("adds a missing at to the signer's block mapping, double-quoted", () => {
    // Given - the signer's block mapping with no at
    const lines = [GENERATED_LINE, "verified:", `  by: ${VERIFIED_BY}`];

    // When - signing it off
    const result = signOff({ lines });

    // Then - an at line under its by
    expect(result).toStrictEqual({
      isOk: true,
      text: record([...lines, `  at: ${RENEWED_AT}`]),
    });
  });

  test.each([
    {
      description: "last",
      events: [EARLY_AT, CURRENT_AT],
      expected: [EARLY_AT, RENEWED_AT],
    },
    {
      description: "first",
      events: [CURRENT_AT, EARLY_AT],
      expected: [RENEWED_AT, EARLY_AT],
    },
  ])("renews the signer's latest of two events, listed $description", (row) => {
    // Given - two events by the signer, the latest after generated.at
    const toLines = (ats: string[]): string[] =>
      ats.map((at) => `  - { by: ${VERIFIED_BY}, at: ${at} }`);

    // When - signing it off again
    const result = signOff({
      lines: [GENERATED_LINE, "verified:", ...toLines(row.events)],
    });

    // Then - only the latest renewed, the older kept as history
    expect(result).toStrictEqual({
      isOk: true,
      text: record([GENERATED_LINE, "verified:", ...toLines(row.expected)]),
    });
  });

  test("renews the signer's current event with an at before it", () => {
    // Given - the signer's current event, and an earlier sign-off time
    const backdated = "2026-10-01T15:30:00Z";
    const lines = [
      GENERATED_LINE,
      `verified: { by: ${VERIFIED_BY}, at: ${CURRENT_AT} }`,
    ];

    // When - signing it off at that earlier time
    const result = signOff({ at: backdated, lines });

    // Then - the event renewed to it, not a second one appended
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        GENERATED_LINE,
        `verified: { by: ${VERIFIED_BY}, at: "${backdated}" }`,
      ]),
    });
  });

  test("keeps an extension key on the signer's event it renews", () => {
    // Given - the signer's current event with an x- key
    const lines = [
      GENERATED_LINE,
      "verified:",
      `  - by: ${VERIFIED_BY}`,
      `    at: ${CURRENT_AT}`,
      "    x-okf-note: checked the sources",
    ];

    // When - signing it off again
    const result = signOff({ lines });

    // Then - only the at changes
    expect(result).toStrictEqual({
      isOk: true,
      text: record(lines).replace(CURRENT_AT, RENEWED_AT),
    });
  });
});

describe("verifyRecord's new event", () => {
  test.each([
    { generated: [GENERATED_LINE], isList: false, style: "inline" },
    { generated: GENERATED_BLOCK, isList: false, style: "inline" },
    { generated: [GENERATED_LINE], isList: true, style: "block" },
    { generated: GENERATED_BLOCK, isList: true, style: "block" },
    { generated: [GENERATED_LINE], isList: false, style: "match" },
    { generated: GENERATED_BLOCK, isList: true, style: "match" },
  ] as const)(
    "goes first in a list $isList, as $style asks, after $generated.0",
    ({ generated, isList, style }) => {
      // Given - a draft with no verified field
      const lines = ["status: draft", ...generated];

      // When - signing it off in that style
      const result = signOff({ lines, style });

      // Then - one event, bare or as a one-item list
      expect(result).toStrictEqual({
        isOk: true,
        text: record([
          "status: stable",
          ...generated,
          ...(isList
            ? ["verified:", ...NEW_BLOCK_ITEM]
            : [`verified: ${NEW_EVENT}`]),
        ]),
      });
    }
  );

  test.each(["block", "inline", "match"] as const)(
    "turns a bare flow mapping into a list, in the %s style",
    (style) => {
      // Given - someone's bare event, a comment after it
      const lines = [
        GENERATED_LINE,
        `verified: { by: human:someone, at: ${EARLY_AT} } # theirs`,
      ];

      // When - signing it off
      const result = signOff({ lines, style });

      // Then - their event first in a list, the comment on the key's line
      expect(result).toStrictEqual({
        isOk: true,
        text: record([
          GENERATED_LINE,
          "verified: # theirs",
          `  - { by: human:someone, at: ${EARLY_AT} }`,
          ...(style === "block" ? NEW_BLOCK_ITEM : [`  - ${NEW_EVENT}`]),
        ]),
      });
    }
  );

  test("turns a bare block mapping into a list, keeping its lines", () => {
    // Given - a block mapping with a blank line, a comment and an x- key
    const mapping = [
      "  by: human:someone",
      "",
      "  # checked the sources",
      `  at: ${EARLY_AT}`,
      "  x-okf-note: kept",
    ];

    // When - signing it off
    const result = signOff({
      lines: [GENERATED_LINE, "verified:", ...mapping, "title: T"],
    });

    // Then - the mapping the list's first item, the event after it
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        GENERATED_LINE,
        "verified:",
        "  - by: human:someone",
        "",
        "    # checked the sources",
        `    at: ${EARLY_AT}`,
        "    x-okf-note: kept",
        ...NEW_BLOCK_ITEM,
        "title: T",
      ]),
    });
  });

  test("turns the signer's old block mapping, last, into a list", () => {
    // Given - the signer's block mapping, older than generated.at, last
    const lines = [
      GENERATED_LINE,
      "verified:",
      `  by: ${VERIFIED_BY}`,
      `  at: ${EARLY_AT}`,
    ];

    // When - signing it off again
    const result = signOff({ lines });

    // Then - kept as history, the new event after it, the fence intact
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        GENERATED_LINE,
        "verified:",
        `  - by: ${VERIFIED_BY}`,
        `    at: ${EARLY_AT}`,
        ...NEW_BLOCK_ITEM,
      ]),
    });
  });

  test.each([
    {
      description: "an empty flow list",
      expected: `[${NEW_EVENT}]`,
      verified: "[]",
    },
    {
      description: "an empty flow list with a space",
      expected: `[ ${NEW_EVENT} ]`,
      verified: "[ ]",
    },
    {
      description: "a flow list",
      expected: `[{ by: ${VERIFIED_BY}, at: ${EARLY_AT} }, ${NEW_EVENT}]`,
      verified: `[{ by: ${VERIFIED_BY}, at: ${EARLY_AT} }]`,
    },
  ])(
    "appends to $description, whatever the style",
    ({ expected, verified }) => {
      // Given - a flow list, beside a block generated
      const lines = [...GENERATED_BLOCK, `verified: ${verified}`];

      // When - signing it off, asking for a block
      const result = signOff({ lines, style: "block" });

      // Then - the event inside the same list
      expect(result).toStrictEqual({
        isOk: true,
        text: record([...GENERATED_BLOCK, `verified: ${expected}`]),
      });
    }
  );

  test("appends with the record's CRLF line breaks", () => {
    // Given - a CRLF record with the signer's old event in a block list
    const text = [
      "---",
      GENERATED_LINE,
      "verified:",
      `  - { by: ${VERIFIED_BY}, at: ${EARLY_AT} }`,
      "---",
      "",
    ].join("\r\n");

    // When - signing it off again
    const result = verifyRecord({
      at: SIGNED_AT,
      text: `${text}${BODY}`,
      verifiedBy: VERIFIED_BY,
    });

    // Then - the new line ends in CRLF too
    expect(result).toStrictEqual({
      isOk: true,
      text: `${text.replace("\r\n---", `\r\n  - ${NEW_EVENT}\r\n---`)}${BODY}`,
    });
  });
});

describe("verifyRecord's sign-off time", () => {
  test.each([
    {
      description: "a later generated.at in the same second",
      expected: "2026-10-02T13:30:00.900Z",
      generatedAt: "2026-10-02T13:30:00.900Z",
    },
    {
      description: "the same, in another zone",
      expected: "2026-10-02T13:30:00.900Z",
      generatedAt: "2026-10-02T15:30:00.900+02:00",
    },
    {
      description: "a generated.at past the millisecond, rounded up",
      expected: "2026-10-02T13:30:00.124Z",
      generatedAt: "2026-10-02T13:30:00.123456Z",
    },
    {
      description: "a generated.at with a comma, which §5 can't read",
      expected: SIGNED_AT,
      generatedAt: '"2026-10-02T13:30:00,123456Z"',
    },
    {
      description: "a generated.at whose digits past the millisecond are 0",
      expected: "2026-10-02T13:30:00.123Z",
      generatedAt: "2026-10-02T13:30:00.123000Z",
    },
    {
      description: "a generated.at rounded up into the next second",
      expected: "2026-10-02T13:30:01.000Z",
      generatedAt: "2026-10-02T13:30:00.999999Z",
    },
    {
      description: "a generated.at in an earlier second",
      expected: SIGNED_AT,
      generatedAt: "2026-10-02T13:29:59.500Z",
    },
    {
      description: "a generated.at past the millisecond in an earlier second",
      expected: SIGNED_AT,
      generatedAt: "2026-10-02T13:29:59.999999Z",
    },
  ])("writes the at for $description", ({ expected, generatedAt }) => {
    // Given - a record generated near the sign-off time
    const generated = `generated: { by: a/1, at: ${generatedAt} }`;

    // When - signing it off at a whole second
    const result = signOff({ lines: [generated], style: "inline" });

    // Then - generated.at's instant in UTC within the second, else as given
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        generated,
        `verified: { by: "${VERIFIED_BY}", at: "${expected}" }`,
      ]),
    });
  });

  test("keeps an at already after generated.at in the same second", () => {
    // Given - a record generated earlier in the sign-off's second
    const generated = "generated: { by: a/1, at: 2026-10-02T13:30:00.123456Z }";

    // When - signing it off later in that second
    const result = signOff({
      at: "2026-10-02T13:30:00.500Z",
      lines: [generated],
      style: "inline",
    });

    // Then - the at as given
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        generated,
        `verified: { by: "${VERIFIED_BY}", at: "2026-10-02T13:30:00.500Z" }`,
      ]),
    });
  });

  test("refuses an at before a generated.at in the next second", () => {
    // Given - a record generated in the second after the sign-off time
    const generated = "generated: { by: a/1, at: 2026-10-02T13:30:01.500Z }";

    // When - signing it off at a whole second
    const result = signOff({ lines: [generated], style: "inline" });

    // Then - refused, since only the same second is taken up to generated.at
    expect(result).toStrictEqual({
      isOk: false,
      kind: "invalidParams",
      reason: `the timestamp "${SIGNED_AT}" is before generated.at, so the sign-off would never be current`,
    });
  });
});
