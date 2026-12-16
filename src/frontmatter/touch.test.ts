import { describe, expect, test } from "vitest";

import {
  BODY,
  NEW_STAMP,
  OLD_STAMP,
  record,
  STAMP_AT,
  STAMP_BY,
} from "#test/records";

import { touchRecord } from "./touch.ts";

/** How a refusal's reason ends when it asks for a hand edit. */
const HAND_EDIT_HINT = "edit the record by hand";

describe("touchRecord", () => {
  test.each([
    {
      after: ["type: Decision", "status: draft", `generated: ${NEW_STAMP}`],
      before: ["type: Decision", "status: draft", `generated: ${OLD_STAMP}`],
      description: "an inline generated",
    },
    {
      after: [
        "generated:",
        `  by: "${STAMP_BY}"`,
        `  at: "${STAMP_AT}"`,
        "type: Decision",
      ],
      before: [
        "generated:",
        "  by: claude-code/2.1.0",
        "  at: 2026-10-01T15:00:00Z",
        "type: Decision",
      ],
      description: "a block generated",
    },
    {
      after: [`generated: { by: "${STAMP_BY}", at: "${STAMP_AT}" } # kept`],
      before: ["generated: { by: \"a/1\", at: '2026-10-01T15:00:00Z' } # kept"],
      description:
        "quoted values, writing both double-quoted and keeping the comment",
    },
    {
      after: ["type: Decision", `generated: ${NEW_STAMP}`, "status: draft"],
      before: ["type: Decision", "generated:", "status: draft"],
      description: "an empty generated",
    },
    {
      after: ["type: Decision", `generated: ${NEW_STAMP}`],
      before: ["type: Decision", "generated: ~"],
      description: "a null generated",
    },
    {
      after: ["type: Decision", `generated: ${NEW_STAMP}`],
      before: ["type: Decision", 'generated: ""'],
      description: "an empty double-quoted generated",
    },
    {
      after: ["type: Decision", `generated: ${NEW_STAMP} # why`],
      before: ["type: Decision", "generated: '' # why"],
      description: "an empty single-quoted generated with a comment",
    },
    {
      after: [
        "type: Decision",
        "status: draft # why",
        `generated: ${NEW_STAMP}`,
        "title: A",
      ],
      before: ["type: Decision", "status: draft # why", "title: A"],
      description: "no generated, adding it after the status",
    },
    {
      after: ["type: Decision", "title: A", `generated: ${NEW_STAMP}`],
      before: ["type: Decision", "title: A"],
      description: "no generated or status, adding it at the end",
    },
    {
      after: ["  type: Decision", `  generated: ${NEW_STAMP}`],
      before: ["  type: Decision"],
      description: "indented keys, indenting the new field to match",
    },
    {
      after: [`generated: { at: "${STAMP_AT}", by: "${STAMP_BY}" }`],
      before: ["generated: { at: 2026-10-01T15:00:00Z }"],
      description: "an inline generated with no by",
    },
    {
      after: [`generated: { by: "${STAMP_BY}", at: "${STAMP_AT}" }`],
      before: ["generated: { by: a/1 }"],
      description: "an inline generated with no at",
    },
    {
      after: [
        "generated:",
        `  by: "${STAMP_BY}"`,
        `  at: "${STAMP_AT}"`,
        "type: Decision",
      ],
      before: ["generated:", "  by: a/1", "type: Decision"],
      description: "a block generated with no at",
    },
    {
      after: [`generated: {by: "${STAMP_BY}", at: "${STAMP_AT}"}`],
      before: ["generated: {}"],
      description: "an empty inline generated",
    },
    {
      after: [`generated: { by: "${STAMP_BY}", at: "${STAMP_AT}" }`],
      before: ["generated: { }"],
      description: "an empty inline generated with spaces inside",
    },
    {
      after: ["# only a comment", `generated: ${NEW_STAMP}`],
      before: ["# only a comment"],
      description: "a frontmatter of only a comment",
    },
  ])("re-stamps $description", ({ after, before }) => {
    // Given - a record in that layout
    const text = record(before);

    // When - re-stamping it
    const result = touchRecord({
      at: STAMP_AT,
      by: STAMP_BY,
      reason: undefined,
      shouldDraft: false,
      text,
    });

    // Then - only generated changed
    expect(result).toStrictEqual({ isOk: true, text: record(after) });
  });

  test("adds generated to an empty frontmatter", () => {
    // Given - a record whose frontmatter block holds nothing
    const text = `---\n---\n${BODY}`;

    // When - re-stamping it
    const result = touchRecord({
      at: STAMP_AT,
      by: STAMP_BY,
      reason: undefined,
      shouldDraft: false,
      text,
    });

    // Then - generated is its only line
    expect(result).toStrictEqual({
      isOk: true,
      text: `---\ngenerated: ${NEW_STAMP}\n---\n${BODY}`,
    });
  });

  test.each([
    {
      description: "a record",
      text: `---\r\ntype: Decision\r\nstatus: stable\r\n---\r\n\r\n# T\r\n`,
      touched: `---\r\ntype: Decision\r\nstatus: draft\r\ngenerated: ${NEW_STAMP}\r\n---\r\n\r\n# T\r\n`,
    },
    {
      description: "a frontmatter of only a comment",
      text: "---\r\n# only a comment\r\n---\r\n",
      touched: `---\r\n# only a comment\r\nstatus: draft\r\ngenerated: ${NEW_STAMP}\r\n---\r\n`,
    },
    {
      description: "an empty frontmatter",
      text: "---\r\n---\r\n",
      touched: `---\r\nstatus: draft\r\ngenerated: ${NEW_STAMP}\r\n---\r\n`,
    },
  ])("keeps the CRLF line breaks of $description", ({ text, touched }) => {
    // When - re-stamping it, drafting it
    const result = touchRecord({
      at: STAMP_AT,
      by: STAMP_BY,
      reason: undefined,
      shouldDraft: true,
      text,
    });

    // Then - every new line break a CRLF
    expect(result).toStrictEqual({ isOk: true, text: touched });
  });

  test.each([
    {
      description: "sets a stable record back to draft when asked",
      shouldDraft: true,
      status: "stable",
      touchedStatus: "draft",
    },
    {
      description: "leaves a stable record stable unless asked",
      shouldDraft: false,
      status: "stable",
      touchedStatus: "stable",
    },
    {
      description: "leaves a deprecated record as it is when asked to draft",
      shouldDraft: true,
      status: "deprecated",
      touchedStatus: "deprecated",
    },
    {
      description: "leaves a status that isn't one value as it is",
      shouldDraft: true,
      status: "[stable]",
      touchedStatus: "[stable]",
    },
  ])("$description", ({ shouldDraft, status, touchedStatus }) => {
    // Given - a signed-off record with that status
    const verified =
      "verified: { by: human:jjloneman, at: 2026-10-02T13:30:00Z }";
    const text = record([
      "type: Decision",
      `status: ${status}`,
      `generated: ${OLD_STAMP}`,
      verified,
    ]);

    // When - re-stamping it
    const result = touchRecord({
      at: STAMP_AT,
      by: STAMP_BY,
      reason: undefined,
      shouldDraft,
      text,
    });

    // Then - the status as expected, verified untouched
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        "type: Decision",
        `status: ${touchedStatus}`,
        `generated: ${NEW_STAMP}`,
        verified,
      ]),
    });
  });

  test.each([
    {
      by: "claude-code\n2.2.0",
      description: "a producer with a line break",
      reason:
        "the producer's name holds a character an actor can't, such as a line break",
    },
    {
      by: "claude-code\r2.2.0",
      description: "a producer with a carriage return",
      reason:
        "the producer's name holds a character an actor can't, such as a line break",
    },
  ])("refuses $description", ({ by, reason }) => {
    // When - re-stamping a record with it
    const result = touchRecord({
      at: STAMP_AT,
      by,
      reason: undefined,
      shouldDraft: false,
      text: record([`generated: ${OLD_STAMP}`]),
    });

    // Then - refused as invalid parameters
    expect(result).toStrictEqual({
      isOk: false,
      kind: "invalidParams",
      reason,
    });
  });

  test("refuses a timestamp it can't write", () => {
    // When - re-stamping with a date and no time
    const result = touchRecord({
      at: "2026-11-25",
      by: STAMP_BY,
      reason: undefined,
      shouldDraft: false,
      text: record([`generated: ${OLD_STAMP}`]),
    });

    // Then - refused as invalid parameters
    expect(result).toStrictEqual({
      isOk: false,
      kind: "invalidParams",
      reason:
        'the timestamp "2026-11-25" isn\'t an RFC 3339 date and time with seconds and a zone, such as 2026-10-02T13:30:00Z',
    });
  });

  test.each([
    {
      description: "no frontmatter",
      reason: "no frontmatter block",
      text: "# Title\n",
    },
    {
      description: "no closing fence",
      reason: "the frontmatter has no closing `---` line",
      text: "---\ntype: Decision\n",
    },
  ])("refuses a record with $description", ({ reason, text }) => {
    // When - re-stamping it
    const result = touchRecord({
      at: STAMP_AT,
      by: STAMP_BY,
      reason: undefined,
      shouldDraft: false,
      text,
    });

    // Then - refused for its missing frontmatter
    expect(result).toStrictEqual({
      isOk: false,
      kind: "noFrontmatter",
      reason,
    });
  });

  test("refuses frontmatter that isn't valid YAML", () => {
    // When - re-stamping a record with an unclosed list
    const result = touchRecord({
      at: STAMP_AT,
      by: STAMP_BY,
      reason: undefined,
      shouldDraft: false,
      text: record(["tags: [a"]),
    });

    // Then - refused for its YAML
    expect(result).toMatchObject({
      isOk: false,
      kind: "invalidYaml",
      reason: expect.stringMatching(
        /^frontmatter isn't valid YAML: /u
      ) as unknown,
    });
  });

  test.each([
    {
      description: "a lone carriage return",
      lines: ["title: a\rb"],
      problem:
        "the frontmatter holds a carriage return that doesn't end a line",
    },
    {
      description: "an alias with no anchor",
      lines: ["generated: *nope"],
      problem: "the alias `*nope` names no anchor set before it",
    },
    {
      description: "an anchor set twice",
      lines: ["title: &t A", "description: &t B"],
      problem: "the anchor `&t` is set a second time",
    },
    {
      description: "two keys that mean the same",
      lines: ["&k a: 1", "*k : 2"],
      problem: "the frontmatter has two keys that mean the same",
    },
    {
      description: "a frontmatter that's a list",
      lines: ["- a"],
      problem: "the frontmatter isn't a mapping",
    },
    {
      description: "a generated that's a list",
      lines: ["generated: [a/1]"],
      problem: "`generated` isn't a mapping",
    },
    {
      description: "a generated that's text",
      lines: ["generated: a/1"],
      problem: "`generated` isn't a mapping",
    },
    {
      description: "a generated that's a tagged empty string",
      lines: ['generated: !!str ""'],
      problem: "`generated` isn't a mapping",
    },
    {
      description: "a generated that's a tagged null",
      lines: ["generated: !!null ~"],
      problem: "`generated` isn't a mapping",
    },
    {
      description: "a generated.by that's a mapping",
      lines: ["generated: { by: { name: a/1 }, at: 2026-10-01T15:00:00Z }"],
      problem: "`generated.by` isn't a single value",
    },
    {
      description: "a generated.at that's a list",
      lines: ["generated:", "  by: a/1", "  at: [2026-10-01T15:00:00Z]"],
      problem: "`generated.at` isn't a single value",
    },
  ])("refuses $description", ({ lines, problem }) => {
    // When - re-stamping it
    const result = touchRecord({
      at: STAMP_AT,
      by: STAMP_BY,
      reason: undefined,
      shouldDraft: false,
      text: record(lines),
    });

    // Then - refused, asking for a hand edit
    expect(result).toStrictEqual({
      isOk: false,
      kind: "unsupportedLayout",
      reason: `${problem}; ${HAND_EDIT_HINT}`,
    });
  });

  test.each([
    {
      description: "generated, aliased elsewhere",
      lines: [
        "generated: &g { by: a/1, at: 2026-10-01T15:00:00Z }",
        "note: *g",
      ],
    },
    {
      description: "generated.by's anchor, aliased elsewhere",
      lines: [
        "generated: { by: &b a/1, at: 2026-10-01T15:00:00Z }",
        "note: *b",
      ],
    },
  ])("refuses a re-stamp that would change $description", ({ lines }) => {
    // When - re-stamping it
    const result = touchRecord({
      at: STAMP_AT,
      by: STAMP_BY,
      reason: undefined,
      shouldDraft: false,
      text: record(lines),
    });

    // Then - refused, rather than written to mean more
    expect(result).toStrictEqual({
      isOk: false,
      kind: "unsupportedLayout",
      reason: `the new \`generated\` would be read as something else; ${HAND_EDIT_HINT}`,
    });
  });

  test.each([
    { by: "x, y", description: "a producer that would split a mapping" },
    { by: "*a", description: "a producer that would read as an alias" },
    { by: "[", description: "a producer that would open a list" },
  ])("writes $description double-quoted", ({ by }) => {
    // When - re-stamping a record with it
    const result = touchRecord({
      at: STAMP_AT,
      by,
      reason: undefined,
      shouldDraft: false,
      text: record([`generated: ${OLD_STAMP}`]),
    });

    // Then - written so YAML reads it back as given
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        `generated: { by: ${JSON.stringify(by)}, at: "${STAMP_AT}" }`,
      ]),
    });
  });

  test("keeps everything outside the frontmatter byte for byte", () => {
    // Given - a body that looks like frontmatter
    const body = "\n---\ngenerated: { by: x/1 }\n---\n trailing  \n";
    const text = `---\ngenerated: ${OLD_STAMP}\n---\n${body}`;

    // When - re-stamping it
    const result = touchRecord({
      at: STAMP_AT,
      by: STAMP_BY,
      reason: undefined,
      shouldDraft: false,
      text,
    });

    // Then - the body as it was
    expect(result).toStrictEqual({
      isOk: true,
      text: `---\ngenerated: ${NEW_STAMP}\n---\n${body}`,
    });
  });

  describe("with a reason", () => {
    test.each([
      {
        after: [
          "type: Decision",
          `generated: ${NEW_STAMP}`,
          "status: draft",
          "x-okf-restamp-reason: the spec moved",
        ],
        before: ["type: Decision", `generated: ${OLD_STAMP}`, "status: draft"],
        description: "none yet, adding it at the end",
      },
      {
        after: [
          "generated:",
          `  by: "${STAMP_BY}"`,
          `  at: "${STAMP_AT}"`,
          "x-okf-restamp-reason: the spec moved",
        ],
        before: [
          "generated:",
          "  by: claude-code/2.1.0",
          "  at: 2026-10-01T15:00:00Z",
        ],
        description: "a block generated last, adding it after the block",
      },
      {
        after: [
          `generated: ${NEW_STAMP}`,
          "x-okf-restamp-reason: the spec moved",
        ],
        before: [
          'x-okf-restamp-reason: "an old reason"',
          `generated: ${OLD_STAMP}`,
        ],
        description: "an old one, replacing its line, quotes and all",
      },
    ])("writes it, given $description", ({ after, before }) => {
      // When - re-stamping with a reason
      const result = touchRecord({
        at: STAMP_AT,
        by: STAMP_BY,
        reason: "the spec moved",
        shouldDraft: false,
        text: record(before),
      });

      // Then - the reason written as x-okf-restamp-reason
      expect(result).toStrictEqual({ isOk: true, text: record(after) });
    });

    test("takes out an old one when re-stamped without one", () => {
      // Given - a reason an earlier re-stamp wrote
      const text = record([
        `generated: ${OLD_STAMP}`,
        "x-okf-restamp-reason: an old reason",
        "status: draft",
      ]);

      // When - re-stamping with none
      const result = touchRecord({
        at: STAMP_AT,
        by: STAMP_BY,
        reason: undefined,
        shouldDraft: false,
        text,
      });

      // Then - the old reason gone
      expect(result).toStrictEqual({
        isOk: true,
        text: record([`generated: ${NEW_STAMP}`, "status: draft"]),
      });
    });

    test.each([
      { description: "an empty reason", reason: " " },
      { description: "a reason over two lines", reason: "a\nb" },
    ])("refuses $description", ({ reason }) => {
      // When - re-stamping with it
      const result = touchRecord({
        at: STAMP_AT,
        by: STAMP_BY,
        reason,
        shouldDraft: false,
        text: record([`generated: ${OLD_STAMP}`]),
      });

      // Then - refused before any edit
      expect(result).toStrictEqual({
        isOk: false,
        kind: "invalidParams",
        reason: "the reason must be one line of text",
      });
    });

    test("replaces a quoted reason with one holding its quote", () => {
      // When - re-stamping a double-quoted reason with a reason holding "
      const result = touchRecord({
        at: STAMP_AT,
        by: STAMP_BY,
        reason: 'the "v2" API: moved',
        shouldDraft: false,
        text: record([
          `generated: ${OLD_STAMP}`,
          'x-okf-restamp-reason: "a: b"',
        ]),
      });

      // Then - written fresh, quoted as YAML needs
      expect(result).toStrictEqual({
        isOk: true,
        text: record([
          `generated: ${NEW_STAMP}`,
          "x-okf-restamp-reason: 'the \"v2\" API: moved'",
        ]),
      });
    });

    test("refuses a flow mapping, which it can't add a field to", () => {
      // When - re-stamping a flow frontmatter with a reason
      const result = touchRecord({
        at: STAMP_AT,
        by: STAMP_BY,
        reason: "the spec moved",
        shouldDraft: false,
        text: record([`{ generated: ${OLD_STAMP} }`]),
      });

      // Then - refused, as writeFields refuses it
      expect(result).toStrictEqual({
        isOk: false,
        kind: "unsupportedLayout",
        reason: `the frontmatter isn't a block mapping; ${HAND_EDIT_HINT}`,
      });
    });
  });
});
