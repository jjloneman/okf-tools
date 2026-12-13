import { describe, expect, test, vi } from "vitest";

import {
  DRAFT_LINES,
  record,
  SIGNED_AT,
  VERIFIED_BY,
  VERIFY_OPTIONS,
} from "#test/records";

import { findEditProblem, verifyRecord } from "./edit.ts";
import { readRecordSummary } from "./read.ts";

/** An earlier sign-off time, from before `SIGNED_AT`. */
const OLD_AT = "2026-09-28T09:00:00Z";

/** How a refusal's reason ends when it asks for a hand edit. */
const HAND_EDIT_HINT = "edit the record by hand";

describe("verifyRecord", () => {
  test("turns a draft into stable and adds a verified line after generated", () => {
    // Given - a draft record without a verified entry
    const text = record(DRAFT_LINES);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - stable status and a verified line after generated
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        "type: Decision",
        'title: "What every export promises"',
        "status: stable",
        "generated: { by: claude-code/model, at: 2026-10-01T15:00:00Z }",
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ]),
    });
  });

  test.each([
    { description: "a null", value: "~" },
    { description: "an empty double-quoted value", value: '""' },
    { description: "an empty single-quoted value", value: "''" },
    { description: "an empty value with a comment", value: '"" # none' },
  ])(
    "replaces a verified of $description with an inline entry",
    ({ value }) => {
      // Given - a draft whose verified OKF reads as absent (§11.2)
      const text = record(["status: draft", `verified: ${value}`, "title: T"]);

      // When - verifying it inline
      const result = verifyRecord({ ...VERIFY_OPTIONS, style: "inline", text });

      // Then - the entry in place of the value, any comment kept
      expect(result).toStrictEqual({
        isOk: true,
        text: record([
          "status: stable",
          `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }${value.includes("#") ? " # none" : ""}`,
          "title: T",
        ]),
      });
    }
  );

  test("adds verified after status when there is no generated line", () => {
    // Given - a draft record with no generated line
    const text = record(["title: T", "status: draft", "type: Decision"]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the verified line follows status
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        "title: T",
        "status: stable",
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
        "type: Decision",
      ]),
    });
  });

  test("updates an existing inline entry instead of adding a second", () => {
    // Given - a stable record already verified by the owner
    const text = record([
      ...DRAFT_LINES.slice(0, 2),
      "status: stable",
      DRAFT_LINES[3] ?? "",
      `verified: { by: ${VERIFIED_BY}, at: 2026-09-28T09:00:00Z }`,
    ]);

    // When - verifying it again
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the entry's timestamp is renewed, not duplicated
    expect(result).toStrictEqual({
      isOk: true,
      text: text.replace("2026-09-28T09:00:00Z", SIGNED_AT),
    });
  });

  test.each([
    {
      description: "the latest of the owner's entries",
      expected: [
        `  - { by: ${VERIFIED_BY}, at: 2026-09-01T00:00:00Z }`,
        `  - { by: ${VERIFIED_BY}, at: ${SIGNED_AT} }`,
      ],
      lines: [
        `  - { by: ${VERIFIED_BY}, at: 2026-09-01T00:00:00Z }`,
        `  - { by: ${VERIFIED_BY}, at: ${OLD_AT} }`,
      ],
    },
    {
      description: "the first owner entry when none reads",
      expected: [
        `  - { by: ${VERIFIED_BY}, at: ${SIGNED_AT} }`,
        `  - { by: ${VERIFIED_BY}, at: soon }`,
      ],
      lines: [
        `  - { by: ${VERIFIED_BY}, at: ~ }`,
        `  - { by: ${VERIFIED_BY}, at: soon }`,
      ],
    },
  ])("renews $description", ({ expected, lines }) => {
    // Given - a record the owner signed more than once
    const text = record([...DRAFT_LINES, "verified:", ...lines]);

    // When - verifying it again
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the entry the state is judged by is the one renewed
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        ...DRAFT_LINES.slice(0, 2),
        "status: stable",
        DRAFT_LINES[3] ?? "",
        "verified:",
        ...expected,
      ]),
    });
  });

  test.each([
    {
      description: "at before by",
      entry: `{ at: 2026-09-28T09:00:00Z, by: ${VERIFIED_BY} }`,
    },
    {
      description: "a quoted actor",
      entry: `{ by: "${VERIFIED_BY}", at: 2026-09-28T09:00:00Z }`,
    },
  ])(
    "renews an inline entry written with $description in place",
    ({ entry }) => {
      // Given - a stable record verified by the owner, spelled unusually
      const text = record(["status: stable", `verified: ${entry}`]);

      // When - verifying it again
      const result = verifyRecord({ ...VERIFY_OPTIONS, text });

      // Then - only the timestamp changes, with no second entry
      expect(result).toStrictEqual({
        isOk: true,
        text: text.replace("2026-09-28T09:00:00Z", SIGNED_AT),
      });
    }
  );

  test.each([
    {
      description: "no at key",
      entry: `{ by: ${VERIFIED_BY} }`,
      expected: `{ by: ${VERIFIED_BY}, at: ${SIGNED_AT} }`,
    },
    {
      description: "an empty quoted at",
      entry: `{ by: ${VERIFIED_BY}, at: "" }`,
      expected: `{ by: ${VERIFIED_BY}, at: "${SIGNED_AT}" }`,
    },
    {
      description: "a null at",
      entry: `{ by: ${VERIFIED_BY}, at: ~ }`,
      expected: `{ by: ${VERIFIED_BY}, at: ${SIGNED_AT} }`,
    },
    {
      description: "quoted values holding braces, commas, and at:",
      entry: `{ note: "{x}, at: 2020", by: ${VERIFIED_BY}, at: ${OLD_AT} }`,
      expected: `{ note: "{x}, at: 2020", by: ${VERIFIED_BY}, at: ${SIGNED_AT} }`,
    },
  ])(
    "renews an inline owner entry with $description in place",
    ({ entry, expected }) => {
      // Given - the owner's inline entry, its timestamp missing or hidden
      const text = record(["status: stable", `verified: [${entry}]`]);

      // When - verifying it
      const result = verifyRecord({ ...VERIFY_OPTIONS, text });

      // Then - the one entry carries the new timestamp
      expect(result).toStrictEqual({
        isOk: true,
        text: record(["status: stable", `verified: [${expected}]`]),
      });
    }
  );

  test("updates the owner's entry in the list form", () => {
    // Given - a list-form verified field holding the owner's entry
    const text = record([
      ...DRAFT_LINES,
      "verified:",
      "  - { by: human:someone, at: 2026-09-01T00:00:00Z }",
      `  - { by: ${VERIFIED_BY}, at: 2026-09-28T09:00:00Z }`,
      "tags: [a]",
    ]);

    // When - verifying it again
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - only the owner's timestamp is renewed
    expect(result).toStrictEqual({
      isOk: true,
      text: text
        .replace("2026-09-28T09:00:00Z", SIGNED_AT)
        .replace("status: draft", "status: stable"),
    });
  });

  test("appends an entry to a list that lacks the owner's", () => {
    // Given - a list-form verified field without the owner's entry
    const text = record([
      ...DRAFT_LINES,
      "verified:",
      "  - { by: human:someone, at: 2026-09-01T00:00:00Z }",
      "tags: [a]",
    ]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the owner's entry is appended to the list
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        ...DRAFT_LINES.slice(0, 2),
        "status: stable",
        DRAFT_LINES[3] ?? "",
        "verified:",
        "  - { by: human:someone, at: 2026-09-01T00:00:00Z }",
        `  - { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
        "tags: [a]",
      ]),
    });
  });

  test("keeps another person's inline entry as a list item", () => {
    // Given - another person's inline verified entry
    const text = record([
      ...DRAFT_LINES,
      "verified: { by: human:someone, at: 2026-09-01T00:00:00Z }",
    ]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - their entry becomes a list item beside the owner's
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        ...DRAFT_LINES.slice(0, 2),
        "status: stable",
        DRAFT_LINES[3] ?? "",
        "verified:",
        "  - { by: human:someone, at: 2026-09-01T00:00:00Z }",
        `  - { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ]),
    });
  });

  test("adds verified after a nested generated block, not inside it", () => {
    // Given - a generated field written as a nested block
    const text = record([
      ...DRAFT_LINES.slice(0, 3),
      "generated:",
      "  by: claude-code/model",
      "  at: 2026-10-01T15:00:00Z",
      "tags: [a]",
    ]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the verified field follows the whole block, as a block too
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        ...DRAFT_LINES.slice(0, 2),
        "status: stable",
        "generated:",
        "  by: claude-code/model",
        "  at: 2026-10-01T15:00:00Z",
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: "${SIGNED_AT}"`,
        "tags: [a]",
      ]),
    });
  });

  test("does not mistake a longer actor name for the owner", () => {
    // Given - an entry by an actor whose name starts with the owner's
    const text = record([
      ...DRAFT_LINES,
      `verified: { by: ${VERIFIED_BY}2, at: 2026-09-01T00:00:00Z }`,
    ]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - their timestamp is kept and the owner gets a separate entry
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        ...DRAFT_LINES.slice(0, 2),
        "status: stable",
        DRAFT_LINES[3] ?? "",
        "verified:",
        `  - { by: ${VERIFIED_BY}2, at: 2026-09-01T00:00:00Z }`,
        `  - { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ]),
    });
  });

  test.each([
    {
      description: "an empty flow sequence",
      expected: `[{ by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }]`,
      verified: "[]",
    },
    {
      description: "another person's entry in a flow sequence",
      expected: `[{ by: human:someone, at: 2026-09-01T00:00:00Z }, { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }]`,
      verified: "[{ by: human:someone, at: 2026-09-01T00:00:00Z }]",
    },
    {
      description: "the owner's entry among others in a flow sequence",
      expected: `[{ by: human:someone, at: 2026-09-01T00:00:00Z }, { by: ${VERIFIED_BY}, at: ${SIGNED_AT} }]`,
      verified: `[{ by: human:someone, at: 2026-09-01T00:00:00Z }, { by: ${VERIFIED_BY}, at: 2026-09-28T09:00:00Z }]`,
    },
  ])(
    "keeps the flow-sequence form for $description",
    ({ expected, verified }) => {
      // Given - a verified field in the flow-sequence form
      const text = record([...DRAFT_LINES, `verified: ${verified}`]);

      // When - verifying it
      const result = verifyRecord({ ...VERIFY_OPTIONS, text });

      // Then - the entry is added or renewed inside the same sequence
      expect(result).toStrictEqual({
        isOk: true,
        text: record([
          ...DRAFT_LINES.slice(0, 2),
          "status: stable",
          DRAFT_LINES[3] ?? "",
          `verified: ${expected}`,
        ]),
      });
    }
  );

  test("renews the owner's timestamp in a block-style list item", () => {
    // Given - a list item written as a block, with at: on its own line
    const text = record([
      ...DRAFT_LINES,
      "verified:",
      "  - by: human:someone",
      "    at: 2026-09-01T00:00:00Z",
      `  - by: ${VERIFIED_BY}`,
      "    at: 2026-09-28T09:00:00Z",
      "tags: [a]",
    ]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - only the owner's at: line changes
    expect(result).toStrictEqual({
      isOk: true,
      text: text
        .replace("2026-09-28T09:00:00Z", SIGNED_AT)
        .replace("status: draft", "status: stable"),
    });
  });

  test("appends the owner after block-style items without splitting them", () => {
    // Given - a block-style list without the owner's entry
    const text = record([
      ...DRAFT_LINES,
      "verified:",
      "  - by: human:someone",
      "    at: 2026-09-01T00:00:00Z",
      "tags: [a]",
    ]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the new entry follows the whole item
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        ...DRAFT_LINES.slice(0, 2),
        "status: stable",
        DRAFT_LINES[3] ?? "",
        "verified:",
        "  - by: human:someone",
        "    at: 2026-09-01T00:00:00Z",
        `  - { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
        "tags: [a]",
      ]),
    });
  });

  test("still marks a draft that carries a trailing comment", () => {
    // Given - a status line with a trailing YAML comment
    const text = record([
      ...DRAFT_LINES.slice(0, 2),
      "status: draft # not settled",
      DRAFT_LINES[3] ?? "",
    ]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the status becomes stable and keeps its comment
    expect(result).toMatchObject({
      isOk: true,
      text: expect.stringContaining("status: stable # not settled\n") as string,
    });
  });

  test("renews a quoted timestamp and keeps its quotes", () => {
    // Given - the owner's entry with a quoted timestamp
    const text = record([
      ...DRAFT_LINES,
      `verified: { by: ${VERIFIED_BY}, at: "2026-09-28T09:00:00Z" }`,
    ]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - only the timestamp inside the quotes changes
    expect(result).toStrictEqual({
      isOk: true,
      text: text
        .replace("2026-09-28T09:00:00Z", SIGNED_AT)
        .replace("status: draft", "status: stable"),
    });
  });

  test.each([
    { description: "a no-break space", tail: "\u00A0" },
    { description: "a zero-width no-break space", tail: "\uFEFF" },
    { description: "an ideographic space", tail: "\u3000" },
  ])("renews a timestamp that ends in $description", ({ tail }) => {
    // Given - the owner's entry, its timestamp ending in a space YAML keeps
    const text = record([
      ...DRAFT_LINES,
      `verified: { by: ${VERIFIED_BY}, at: ${OLD_AT}${tail} }`,
    ]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the whole value, that space included, is the new timestamp
    expect(result).toStrictEqual({
      isOk: true,
      text: text
        .replace(`${OLD_AT}${tail}`, SIGNED_AT)
        .replace("status: draft", "status: stable"),
    });
  });

  test("indents a new list item like the existing ones", () => {
    // Given - list items that start at column 0
    const text = record([
      ...DRAFT_LINES,
      "verified:",
      "- { by: human:someone, at: 2026-09-01T00:00:00Z }",
    ]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the new item also starts at column 0
    expect(result).toMatchObject({
      isOk: true,
      text: expect.stringContaining(
        `\n- { by: human:someone, at: 2026-09-01T00:00:00Z }\n- { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }\n`
      ) as string,
    });
  });

  test("renews a block-style at: line that ends in a comment", () => {
    // Given - the owner's block entry with a trailing comment
    const text = record([
      ...DRAFT_LINES,
      "verified:",
      `  - by: ${VERIFIED_BY}`,
      "    at: 2026-09-28T09:00:00Z # first pass",
    ]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the timestamp changes and the comment stays
    expect(result).toStrictEqual({
      isOk: true,
      text: text
        .replace("2026-09-28T09:00:00Z", SIGNED_AT)
        .replace("status: draft", "status: stable"),
    });
  });

  test("keeps a trailing comment on an inline flow sequence", () => {
    // Given - a one-line flow sequence with a comment
    const text = record([...DRAFT_LINES, "verified: [] # none yet"]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the entry goes inside the brackets, before the comment
    expect(result).toMatchObject({
      isOk: true,
      text: expect.stringContaining(
        `verified: [{ by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }] # none yet\n`
      ) as string,
    });
  });

  test("leaves a non-draft status alone", () => {
    // Given - a deprecated record
    const text = record([
      ...DRAFT_LINES.slice(0, 2),
      "status: deprecated",
      DRAFT_LINES[3] ?? "",
    ]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the status stays deprecated
    expect(result).toMatchObject({
      isOk: true,
      text: expect.stringContaining("status: deprecated") as string,
    });
  });

  test("keeps the file's CRLF line breaks and everything after the frontmatter", () => {
    // Given - a record with CRLF line breaks
    const text = record(DRAFT_LINES).replaceAll("\n", "\r\n");

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - every line keeps its CRLF ending
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        ...DRAFT_LINES.slice(0, 2),
        "status: stable",
        DRAFT_LINES[3] ?? "",
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ]).replaceAll("\n", "\r\n"),
    });
  });

  test.each([
    {
      description: "no frontmatter at all",
      reason: "no frontmatter block",
      text: "# Title\n",
    },
    {
      description: "an unclosed frontmatter block",
      reason: "the frontmatter has no closing `---` line",
      text: "---\nstatus: draft\n",
    },
  ])("rejects a record with $description", ({ reason, text }) => {
    // When - verifying a record with $description
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - it is rejected for the missing block, saying why
    expect(result).toStrictEqual({
      isOk: false,
      kind: "noFrontmatter",
      reason,
    });
  });

  test("adds only verified to a record with no status line", () => {
    // Given - a record whose absent status counts as stable
    const text = record(["type: Decision", "title: T"]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the entry is added at the end and no status line appears
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        "type: Decision",
        "title: T",
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ]),
    });
  });

  test.each([`status: "draft"`, `status: 'draft'`])(
    "promotes a quoted draft and keeps its quotes: %s",
    (statusLine) => {
      // Given - a draft status written with quotes
      const text = record([...DRAFT_LINES.slice(0, 2), statusLine]);

      // When - verifying it
      const result = verifyRecord({ ...VERIFY_OPTIONS, text });

      // Then - the status becomes stable, in the same quotes
      expect(result).toMatchObject({
        isOk: true,
        text: expect.stringContaining(
          `${statusLine.replace("draft", "stable")}\n`
        ) as string,
      });
    }
  );

  test.each(["null", "~"])(
    "replaces an empty verified value: %s",
    (emptyValue) => {
      // Given - a verified field with a null value
      const text = record([...DRAFT_LINES, `verified: ${emptyValue}`]);

      // When - verifying it
      const result = verifyRecord({ ...VERIFY_OPTIONS, text });

      // Then - the null becomes the owner's inline entry
      expect(result).toStrictEqual({
        isOk: true,
        text: record([
          ...DRAFT_LINES.slice(0, 2),
          "status: stable",
          DRAFT_LINES[3] ?? "",
          `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
        ]),
      });
    }
  );

  test("adds an at: line to a block-style owner entry that has none", () => {
    // Given - the owner's block entry lacks an at: line
    const text = record([
      "status: stable",
      "verified:",
      `  - by: ${VERIFIED_BY}`,
      "    note: forgot the time",
    ]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the timestamp goes after the entry's last line, in the same entry
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        "status: stable",
        "verified:",
        `  - by: ${VERIFIED_BY}`,
        "    note: forgot the time",
        `    at: ${SIGNED_AT}`,
      ]),
    });
  });

  test("renews an empty block-style at: line in place", () => {
    // Given - the owner's block entry with an empty quoted timestamp
    const text = record([
      "status: stable",
      "verified:",
      `  - by: ${VERIFIED_BY}`,
      '    at: ""',
    ]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the timestamp fills the quotes
    expect(result).toStrictEqual({
      isOk: true,
      text: text.replace('at: ""', `at: "${SIGNED_AT}"`),
    });
  });

  test.each([
    {
      after: `    at: ${SIGNED_AT}`,
      before: "    at:",
      description: "an empty value",
    },
    {
      after: `    at: ${SIGNED_AT} # when`,
      before: "    at:  # when",
      description: "only a comment",
    },
    {
      after: `    at: "${SIGNED_AT}"`,
      before: '    at: "2026-01-01 00:00:00"',
      description: "a quoted value holding a space",
    },
    {
      after: `    at: ${SIGNED_AT} # renewed`,
      before: "    at: NULL # renewed",
      description: "a null spelled NULL",
    },
  ])(
    "renews a block-style at: line holding $description in place",
    ({ after, before }) => {
      // Given - the owner's block entry with that at: line
      const text = record([
        "status: stable",
        "verified:",
        `  - by: ${VERIFIED_BY}`,
        before,
      ]);

      // When - verifying it
      const result = verifyRecord({ ...VERIFY_OPTIONS, text });

      // Then - the same line carries the new timestamp
      expect(result).toStrictEqual({
        isOk: true,
        text: text.replace(before, after),
      });
    }
  );

  test("adds an own at: beside by: rather than renewing a nested one", () => {
    // Given - the owner's block entry whose only at: is under a child key
    const text = record([
      "status: stable",
      "verified:",
      `  - by: ${VERIFIED_BY}`,
      "    source:",
      "      at: 2020-01-01T00:00:00Z",
    ]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the child's at: is kept, and the entry gets its own
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        "status: stable",
        "verified:",
        `  - by: ${VERIFIED_BY}`,
        "    source:",
        "      at: 2020-01-01T00:00:00Z",
        `    at: ${SIGNED_AT}`,
      ]),
    });
  });

  test.each([
    {
      description: "frontmatter that isn't valid YAML",
      lines: ["title: Colon: inside", "status: draft"],
      reason: /^frontmatter isn't valid YAML: /u,
    },
    {
      description: "two spellings of a null key",
      lines: ["? ~", ": a", "? null", ": b", "status: draft"],
      reason: /^frontmatter isn't valid YAML: Map keys must be unique/u,
    },
    {
      description: "two spellings of a boolean key",
      lines: ["true: a", "True: b", "status: draft"],
      reason: /^frontmatter isn't valid YAML: Map keys must be unique/u,
    },
    {
      description: "two equal collection keys",
      lines: ["? [a]", ": 1", "? [a]", ": 2", "status: draft"],
      reason: /^frontmatter isn't valid YAML: Map keys must be unique/u,
    },
  ])("refuses $description", ({ lines, reason }) => {
    // Given - a record the tool can't edit safely
    const text = record(lines);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - a refusal saying why
    expect(result).toStrictEqual({
      isOk: false,
      kind: "invalidYaml",
      reason: expect.stringMatching(reason) as string,
    });
  });

  test.each([
    {
      description: "a nested list",
      lines: [`verified: { by: ${VERIFIED_BY}, at: ${OLD_AT}, notes: [x] }`],
    },
  ])("renews the owner's entry beside $description in place", ({ lines }) => {
    // Given - the owner's entry among YAML the old reader tripped on
    const text = record(["status: stable", ...lines]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - only the owner's timestamp changes
    expect(result).toStrictEqual({
      isOk: true,
      text: text.replace("2026-09-28T09:00:00Z", SIGNED_AT),
    });
  });

  test("adds an at: line before the fields that follow the entry", () => {
    // Given - the owner's block entry without an at, then another field
    const text = record([
      "status: stable",
      "verified:",
      `  - by: ${VERIFIED_BY}`,
      "tags: [a]",
    ]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the at closes the entry, above the next field
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        "status: stable",
        "verified:",
        `  - by: ${VERIFIED_BY}`,
        `    at: ${SIGNED_AT}`,
        "tags: [a]",
      ]),
    });
  });

  test("keeps a status comment holding a line separator", () => {
    // Given - a draft whose status comment holds U+2028
    const text = record(["status: draft # wip\u2028still"]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the comment kept whole
    expect(result).toMatchObject({
      isOk: true,
      text: expect.stringContaining(
        "status: stable # wip\u2028still"
      ) as string,
    });
  });

  test.each([
    {
      description: "a trailing comma",
      expected: [`verified: { by: ${VERIFIED_BY}, at: ${SIGNED_AT}, }`],
      lines: [`verified: { by: ${VERIFIED_BY}, }`],
    },
    {
      description: "a key with no value last",
      expected: [`verified: { by: ${VERIFIED_BY}, note, at: ${SIGNED_AT} }`],
      lines: [`verified: { by: ${VERIFIED_BY}, note }`],
    },
  ])(
    "adds a missing at after the last value, before $description",
    ({ expected, lines }) => {
      // Given - the owner's flow entry without an at, ending unusually
      const text = record(["status: stable", ...lines]);

      // When - verifying it
      const result = verifyRecord({ ...VERIFY_OPTIONS, text });

      // Then - the at follows the last value, the rest kept
      expect(result).toStrictEqual({
        isOk: true,
        text: record(["status: stable", ...expected]),
      });
    }
  );

  test("refuses frontmatter with too many aliases to check", () => {
    // Given - aliases nested past the parser's limit
    const tens = (item: string): string =>
      `[${Array.from({ length: 10 }, () => item).join(", ")}]`;

    const text = record([
      `a: &a ${tens("x")}`,
      `b: &b ${tens("*a")}`,
      `c: ${tens("*b")}`,
    ]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - a refusal rather than a thrown error
    expect(result).toStrictEqual({
      isOk: false,
      kind: "unsupportedLayout",
      reason: `the frontmatter has too many aliases to check the edit; ${HAND_EDIT_HINT}`,
    });
  });

  test("adds verified after a |+ last field, keeping its blank line with it", () => {
    // Given - a |+ last field, which keeps the blank line as part of its value
    const lines = ["title: |+", "  hi", ""];
    const text = record(lines);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the field follows the blank line, so the title's value is kept
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        ...lines,
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ]),
    });
  });

  test.each([
    {
      description: "a blank line before the closing fence",
      lines: ["type: x", ""],
    },
  ])("adds verified after the last field, past $description", ({ lines }) => {
    // Given - no generated or status, and a blank last frontmatter line
    const text = record(lines);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the field follows the last one, and the blank line stays last
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        ...lines.slice(0, -1),
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
        "",
      ]),
    });
  });

  test("keeps a |+ scalar's trailing blank lines with it", () => {
    // Given - a generated block whose last value keeps its trailing blank line
    const lines = ["status: stable", "generated:", "  note: |+", "    y", ""];
    const text = record([...lines, "title: T"]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the new field follows the blank line, so the note is unchanged
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        ...lines,
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: "${SIGNED_AT}"`,
        "title: T",
      ]),
    });
  });

  test.each([
    {
      description: "a comma and a key",
      expected: '"human:a, at: 1999"',
      verifiedBy: "human:a, at: 1999",
    },
    {
      description: "a comment marker",
      expected: '"human:a #x"',
      verifiedBy: "human:a #x",
    },
  ])(
    "quotes a signer whose name holds $description",
    ({ expected, verifiedBy }) => {
      // Given - a record with no verified field
      const text = record(["status: stable"]);

      // When - a signer whose name holds YAML syntax verifies it
      const result = verifyRecord({ at: SIGNED_AT, text, verifiedBy });

      // Then - the name quoted, and read back as the signer
      expect(result).toStrictEqual({
        isOk: true,
        text: record([
          "status: stable",
          `verified: { by: ${expected}, at: "${SIGNED_AT}" }`,
        ]),
      });

      expect(
        readRecordSummary({
          text: result.isOk ? result.text : "",
          verifiedBy,
        })?.verifiedAt
      ).toBe(SIGNED_AT);
    }
  );

  test.each([
    {
      description: "draft on the line after status:",
      expected: ["status:", "  stable"],
      lines: ["status:", "  draft"],
    },
  ])("promotes $description in place", ({ expected, lines }) => {
    // Given - a draft status in a layout a line-based edit misses
    const text = record([...lines, "title: T"]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - only the value changed, and the entry added after status
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        ...expected,
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
        "title: T",
      ]),
    });
  });

  test.each([
    {
      description: "an empty verified field",
      expected: [`verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`],
      lines: ["verified:"],
    },
    {
      description: "an empty verified field with a comment",
      expected: [
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" } # none yet`,
      ],
      lines: ["verified: # none yet"],
    },
    {
      description: "another person's entry with a comment",
      expected: [
        "verified: # theirs",
        "  - { by: human:someone }",
        `  - { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ],
      lines: ["verified: { by: human:someone } # theirs"],
    },
    {
      description: "a flow sequence holding a single-pair mapping",
      expected: [
        `verified: [a: b, { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }]`,
      ],
      lines: ["verified: [a: b]"],
    },
    {
      description: "a flow sequence with spaces inside",
      expected: [`verified: [ { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" } ]`],
      lines: ["verified: [ ]"],
    },
  ])("adds the owner's entry to $description", ({ expected, lines }) => {
    // Given - a verified field without the owner's entry
    const text = record(["status: stable", ...lines, "title: T"]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the entry written in place, the rest kept
    expect(result).toStrictEqual({
      isOk: true,
      text: record(["status: stable", ...expected, "title: T"]),
    });
  });

  test.each([
    {
      description: "a frontmatter of only a comment",
      expected: [
        "# nothing yet",
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ],
      lines: ["# nothing yet"],
    },
    {
      description: "a frontmatter of one blank line",
      expected: ["", `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`],
      lines: [""],
    },
    {
      description: "an indented mapping with neither status nor generated",
      expected: [
        "  type: T",
        `  verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ],
      lines: ["  type: T"],
    },
    {
      description: "an indented mapping",
      expected: [
        "  status: stable",
        `  verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ],
      lines: ["  status: draft"],
    },
  ])("adds a verified field to $description", ({ expected, lines }) => {
    // Given - a frontmatter with no verified field
    const text = record(lines);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the field added where it fits
    expect(result).toStrictEqual({ isOk: true, text: record(expected) });
  });

  test.each([
    {
      description: "a flow mapping",
      lines: ["{ status: draft }"],
      reason: "the frontmatter isn't a block mapping",
    },
    {
      description: "a frontmatter of a single value",
      lines: ["just text"],
      reason: "the frontmatter isn't a block mapping",
    },
    {
      description: "a status written as an alias",
      lines: ["type: &d draft", "status: *d"],
      reason: "`status` is an alias",
    },
    {
      description: "a quoted status key",
      lines: ['"status": draft'],
      reason: "`status` isn't a plain key at the start of its line",
    },
    {
      description: "an anchored status",
      lines: ["status: &s draft", "phase: *s"],
      reason: "`status` has an anchor or a tag",
    },
    {
      description: "a tagged status",
      lines: ["status: !!str draft"],
      reason: "`status` has an anchor or a tag",
    },
    {
      description: "a folded block status",
      lines: ["status: >-", "  draft"],
      reason: "`status` spans several lines",
    },
    {
      description: "an explicit verified key with no value",
      lines: ["status: stable", "? verified"],
      reason: "`verified` isn't a plain key at the start of its line",
    },
    {
      description: "an explicit verified key with a value",
      lines: ["status: stable", "? verified", ": ~"],
      reason: "`verified` isn't a plain key at the start of its line",
    },
    {
      description: "a verified field written as an alias",
      lines: ["type: &v ~", "verified: *v"],
      reason: "`verified` is an alias",
    },
    {
      description: "an anchored empty verified field",
      lines: ["verified: &v ~", "copy: *v"],
      reason: "`verified` has an anchor or a tag",
    },
    {
      description: "another person's entry with an anchor",
      lines: ["verified: &theirs { by: human:someone }"],
      reason: "`verified` has an anchor or a tag",
    },
    {
      description: "another person's value with a tag",
      lines: ["verified: !!str someone"],
      reason: "`verified` has an anchor or a tag",
    },
    {
      description: "an anchored list",
      lines: ["verified: &l []"],
      reason: "`verified` has an anchor or a tag",
    },
    {
      description: "a verified field holding a single value",
      lines: ["verified: someone"],
      reason: "`verified` holds a single value, not an entry or a list",
    },
    {
      description: "a single value in quotes",
      lines: ['verified: "null"'],
      reason: "`verified` holds a single value, not an entry or a list",
    },
    {
      description: "a block scalar",
      lines: ["verified: |", "  someone"],
      reason: "`verified` holds a single value, not an entry or a list",
    },
    {
      description: "a nested mapping without the owner",
      lines: ["verified:", "  by: human:someone", "  at: 2026-09-01T00:00:00Z"],
      reason: "`verified` is a nested mapping, not a list",
    },
    {
      description: "an entry spread over two lines",
      lines: [`verified: { by: ${VERIFIED_BY},`, `  at: ${OLD_AT} }`],
      reason: "`verified` spans several lines",
    },
    {
      description: "a flow sequence spread over several lines",
      lines: [
        "verified: [",
        `    { by: ${VERIFIED_BY}, at: ${OLD_AT} },`,
        "  ]",
      ],
      reason: "`verified` spans several lines",
    },
    {
      description: "a list item spread over two lines",
      lines: [
        "verified:",
        `  - { by: ${VERIFIED_BY},`,
        `      at: ${OLD_AT} }`,
      ],
      reason: "a `verified` item spans several lines",
    },
    {
      description: "a list item written as an alias",
      lines: ["theirs: &e { by: human:someone }", "verified: [*e]"],
      reason: "a `verified` item is an alias",
    },
    {
      description: "an anchored list item",
      lines: ["verified:", "  - &e { by: human:someone }", "copy: *e"],
      reason: "a `verified` item has an anchor or a tag",
    },
    {
      description: "a list item that is a single value",
      lines: ["verified: [someone]"],
      reason: "a `verified` item isn't a mapping",
    },
    {
      description: "a nested list",
      lines: ["verified: [[a]]"],
      reason: "a `verified` item isn't a mapping",
    },
    {
      description: "a by written as an alias",
      lines: [`me: &m ${VERIFIED_BY}`, `verified: { by: *m, at: ${OLD_AT} }`],
      reason: "`verified`'s `by` is an alias",
    },
    {
      description: "an at that holds a list",
      lines: [`verified: { by: ${VERIFIED_BY}, at: [x] }`],
      reason: "`verified`'s `at` isn't a single value",
    },
    {
      description: "an anchored at",
      lines: [`verified: { by: ${VERIFIED_BY}, at: &t ${OLD_AT} }`],
      reason: "`verified`'s `at` has an anchor or a tag",
    },
    {
      description: "an at with no value",
      lines: [`verified: { by: ${VERIFIED_BY}, at }`],
      reason: "`verified`'s `at` has no value",
    },
    {
      description: "a block scalar at",
      lines: ["verified:", `  - by: ${VERIFIED_BY}`, "    at: |", "      x"],
      reason: "a `verified` item's `at` spans several lines",
    },
  ])("refuses an unsupported layout: $description", ({ lines, reason }) => {
    // Given - frontmatter outside the layouts the edits support
    const text = record(lines);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - a refusal naming the field, and asking for a hand edit
    expect(result).toStrictEqual({
      isOk: false,
      kind: "unsupportedLayout",
      reason: `${reason}; ${HAND_EDIT_HINT}`,
    });
  });

  test("replaces a verified field that's NULL with the owner's entry", () => {
    // Given - a verified field spelled NULL
    const text = record(["status: stable", "verified: NULL"]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the owner's entry, with no NULL list item left
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        "status: stable",
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ]),
    });
  });

  test("keeps tight braces tight when adding a missing at", () => {
    // Given - the owner's entry written without spaces inside its braces
    const text = record(["status: stable", `verified: {by: ${VERIFIED_BY}}`]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the at added the same way
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        "status: stable",
        `verified: {by: ${VERIFIED_BY}, at: ${SIGNED_AT}}`,
      ]),
    });
  });

  test("adds the owner's own entry when only a nested by: names them", () => {
    // Given - another person's entry with the owner's name under a child key
    const text = record([
      "status: stable",
      "verified:",
      "  - by: human:someone",
      "    at: 2026-09-01T00:00:00Z",
      "    review:",
      `      by: ${VERIFIED_BY}`,
      "      at: 2026-09-28T09:00:00Z",
    ]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the other entry untouched, and the owner's appended
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        "status: stable",
        "verified:",
        "  - by: human:someone",
        "    at: 2026-09-01T00:00:00Z",
        "    review:",
        `      by: ${VERIFIED_BY}`,
        "      at: 2026-09-28T09:00:00Z",
        `  - { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ]),
    });
  });

  test.each([
    { at: "", description: "an empty timestamp" },
    { at: "yesterday", description: "prose" },
    { at: "x$&y", description: "a replacement pattern" },
    { at: "13:30:00", description: "a time with no date" },
    { at: "2026-10-02", description: "a date with no time" },
    { at: "2026-10-02T13:30:00", description: "a time with no zone" },
    { at: "2026-10-02T13:30:00+99:99", description: "an offset out of range" },
    { at: "2026-10-02T15:30:00-02", description: "an offset in hours alone" },
    { at: "2026-10-02T24:00:00Z", description: "hour 24" },
    { at: "2026-10-02 13:30:00", description: "a space before the time" },
    { at: "2026-10-02T13:30:00 # utc", description: "a trailing comment" },
    { at: "2026-10-02T13:30:00,5Z", description: "a decimal comma" },
    { at: "20261002T133000Z", description: "ISO 8601's basic form" },
    { at: "2026-02-30T00:00:00Z", description: "a day the month lacks" },
  ])("refuses $description as the timestamp", ({ at }) => {
    // Given - a draft, and the owner's block entry to renew
    const texts = [
      record(["status: draft"]),
      record([
        "status: stable",
        "verified:",
        `  - by: ${VERIFIED_BY}`,
        "    at: 2026-09-28T09:00:00Z",
      ]),
    ];

    // When - verifying each with that timestamp
    const results = texts.map((text) =>
      verifyRecord({ ...VERIFY_OPTIONS, at, text })
    );

    // Then - both refused alike, before any edit
    const refusal = {
      isOk: false,
      kind: "invalidParams",
      reason: `the timestamp ${JSON.stringify(at)} isn't an RFC 3339 date and time with a zone, such as 2026-10-02T13:30:00Z`,
    };

    expect(results).toStrictEqual([refusal, refusal]);
  });

  test.each([
    { at: "2026-10-02T13:30Z", description: "a time without seconds" },
    { at: "2026-10-02T13:30:00.250Z", description: "a fraction of a second" },
    { at: "2026-10-02T15:30:00+02:00", description: "an offset" },
    { at: "2026-10-02T08:00:00-05:30", description: "a negative offset" },
  ])("writes $description as the timestamp", ({ at }) => {
    // Given - a draft
    const text = record(["status: draft"]);

    // When - verifying it with that timestamp
    const result = verifyRecord({ ...VERIFY_OPTIONS, at, text });

    // Then - the timestamp written as given
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        "status: stable",
        `verified: { by: "${VERIFIED_BY}", at: "${at}" }`,
      ]),
    });
  });

  test.each([
    { description: "LF", lineBreak: "\n" },
    { description: "CRLF", lineBreak: "\r\n" },
  ])(
    "adds a verified field to an empty $description frontmatter",
    ({ lineBreak }) => {
      // Given - fences with nothing between them
      const text = `---${lineBreak}---${lineBreak}# Title${lineBreak}`;

      // When - verifying it
      const result = verifyRecord({ ...VERIFY_OPTIONS, text });

      // Then - the field on its own line, with the file's line break
      expect(result).toStrictEqual({
        isOk: true,
        text: [
          "---",
          `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
          "---",
          "# Title",
          "",
        ].join(lineBreak),
      });
    }
  );

  test.each([
    {
      description: "a list item",
      expected: [
        "  verified:",
        "  - at:",
        `  - { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
        "  # a comment",
        "  status: x",
      ],
      lines: ["  verified:", "  - at:", "  # a comment", "  status: x"],
    },
    {
      description: "a field after generated",
      expected: [
        "  generated:",
        "    at:",
        "  verified:",
        `    - by: "${VERIFIED_BY}"`,
        `      at: "${SIGNED_AT}"`,
        "  # a comment",
        "  title: x",
      ],
      lines: ["  generated:", "    at:", "  # a comment", "  title: x"],
    },
    {
      description: "an at",
      expected: [
        "  verified:",
        `    by: ${VERIFIED_BY}`,
        "    note:",
        `    at: ${SIGNED_AT}`,
        "  title: x",
      ],
      lines: [
        "  verified:",
        `    by: ${VERIFIED_BY}`,
        "    note:",
        "  title: x",
      ],
    },
  ])(
    "adds $description before the next field when the last value is empty",
    ({ expected, lines }) => {
      // Given - an indented block whose last value is empty, so the parser's
      // range for the block runs on to the next field
      const text = record(lines);

      // When - verifying it
      const result = verifyRecord({ ...VERIFY_OPTIONS, text });

      // Then - the insert lands after the empty value, not after the next field
      expect(result).toStrictEqual({ isOk: true, text: record(expected) });
    }
  );

  test.each([
    { description: "an explicit key with no value", lines: ["? status"] },
    { description: "a mapping", lines: ["status: { phase: draft }"] },
    { description: "a list", lines: ["status: [draft]"] },
    { description: "an anchor", lines: ["status: &s stable", "copy: *s"] },
    { description: "a tag", lines: ["status: !!str stable"] },
    { description: "an alias", lines: ["kind: &k stable", "status: *k"] },
  ])(
    "leaves a status that isn't a draft alone, even with $description",
    ({ lines }) => {
      // Given - a status the edits won't promote, in a layout they don't edit
      const text = record([...lines, "title: T"]);

      // When - verifying it
      const result = verifyRecord({ ...VERIFY_OPTIONS, text });

      // Then - only the sign-off added after status, the status as written
      const after = lines.findIndex((line) => line.includes("status")) + 1;

      expect(result).toStrictEqual({
        isOk: true,
        text: record([
          ...lines.slice(0, after),
          `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
          ...lines.slice(after),
          "title: T",
        ]),
      });
    }
  );

  test.each([
    {
      description: "a tag",
      entry: "{ by: human:someone, at: !!str 2026-09-01T00:00:00Z }",
    },
    {
      description: "an anchor",
      entry: "{ by: human:someone, at: &t 2026-09-01T00:00:00Z }",
    },
    { description: "no value", entry: "{ by: human:someone, at }" },
  ])("appends after another person's at with $description", ({ entry }) => {
    // Given - another person's entry whose at the edits would refuse to write
    const text = record(["status: stable", `verified: [${entry}]`]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - their entry kept as written, the signer's appended
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        "status: stable",
        `verified: [${entry}, { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }]`,
      ]),
    });
  });

  test("adds verified after an explicit generated key with no value", () => {
    // Given - a folded first field, then ? generated with no value
    const lines = ["description: >-", "  folded", "? generated", "type: x"];
    const text = record(lines);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the field after generated's key, not inside the folded value
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        ...lines.slice(0, 3),
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
        "type: x",
      ]),
    });
  });

  test.each([
    { description: "a line feed", verifiedBy: "human:a\nb" },
    { description: "a carriage return", verifiedBy: "human:a\rb" },
  ])("refuses a signer whose name holds $description", ({ verifiedBy }) => {
    // Given - a draft record
    const text = record(["status: draft"]);

    // When - a signer whose name spans lines verifies it
    const result = verifyRecord({ at: SIGNED_AT, text, verifiedBy });

    // Then - refused, since the entry would span lines too
    expect(result).toStrictEqual({
      isOk: false,
      kind: "invalidParams",
      reason:
        "the signer's name holds a character an actor can't, such as a line break",
    });
  });

  test("keeps a byte order mark before the opening fence", () => {
    // Given - a record that opens with a byte order mark
    const text = `\uFEFF${record(["status: draft"])}`;

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - edited, the mark kept
    expect(result).toStrictEqual({
      isOk: true,
      text: `\uFEFF${record([
        "status: stable",
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ])}`,
    });
  });

  test("checks a key that is a collection without a warning", () => {
    // Given - a collection used as a key, which plain objects can't hold
    const warn = vi.spyOn(process, "emitWarning");
    const text = record(["? [generated]", ": x", "status: draft"]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - edited, and nothing printed past the tool's own output
    expect(result).toMatchObject({ isOk: true });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  test.each([
    {
      description: "an anchored first field",
      expected: [
        "&k title: x",
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ],
      lines: ["&k title: x"],
    },
    {
      description: "a tagged first field",
      expected: [
        "!!str title: x",
        "status: stable",
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ],
      lines: ["!!str title: x", "status: draft"],
    },
    {
      description: "an anchored first key in the signer's list item",
      expected: [
        "verified:",
        "  - &k note: x",
        `    by: ${VERIFIED_BY}`,
        `    at: ${SIGNED_AT}`,
      ],
      lines: ["verified:", "  - &k note: x", `    by: ${VERIFIED_BY}`],
    },
    {
      description: "a tagged first key in the signer's entry",
      expected: [
        "verified:",
        "  !!str note: x",
        `  by: ${VERIFIED_BY}`,
        `  at: ${SIGNED_AT}`,
      ],
      lines: ["verified:", "  !!str note: x", `  by: ${VERIFIED_BY}`],
    },
  ])("indents a new line past $description", ({ expected, lines }) => {
    // Given - a mapping whose first key carries an anchor or a tag
    const text = record(lines);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the new line indented like the mapping's keys, not past the mark
    expect(result).toStrictEqual({ isOk: true, text: record(expected) });
  });

  test("refuses a carriage return that doesn't end a line", () => {
    // Given - a flow entry split by a lone CR, a line break in YAML 1.2
    const text = record([
      `verified: [{ by: ${VERIFIED_BY},\r at: ${OLD_AT} }]`,
    ]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - refused, since tools read the CR differently
    expect(result).toStrictEqual({
      isOk: false,
      kind: "unsupportedLayout",
      reason: `the frontmatter holds a carriage return that doesn't end a line; ${HAND_EDIT_HINT}`,
    });
  });

  test("refuses an alias whose anchor isn't set before it", () => {
    // Given - an alias naming no anchor, which no reader can resolve
    const text = record(["status: draft", "copy: *nope"]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - refused, naming the alias
    expect(result).toStrictEqual({
      isOk: false,
      kind: "unsupportedLayout",
      reason: `the alias \`*nope\` names no anchor set before it; ${HAND_EDIT_HINT}`,
    });
  });

  test("refuses an anchor set a second time", () => {
    // Given - one anchor set on two values, which PyYAML refuses to load
    const text = record(["title: &t A", "description: &t B", "status: draft"]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - refused, naming the anchor `okf check` reports as `E002`
    expect(result).toStrictEqual({
      isOk: false,
      kind: "unsupportedLayout",
      reason: `the anchor \`&t\` is set a second time; ${HAND_EDIT_HINT}`,
    });
  });

  test("edits a null key beside an empty one, two keys to YAML", () => {
    // Given - `~` and `''`, null and empty text, which the failsafe parse
    // reads alike
    const text = record(["~: a", "'': b", "status: draft"]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - edited, since the keys differ
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        "~: a",
        "'': b",
        "status: stable",
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ]),
    });
  });

  test("checks a collection shared through an alias once", () => {
    // Given - a list anchored once and repeated by an alias
    const text = record(["tags: &t [a, b]", "copy: *t", "status: draft"]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - edited, the shared list left as it was
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        "tags: &t [a, b]",
        "copy: *t",
        "status: stable",
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ]),
    });
  });

  test.each([
    {
      description: "an alias key repeating another",
      lines: ["&k a: 1", "*k : 2", "status: draft"],
    },
    {
      description: "an alias key repeating another's core-schema value",
      lines: ["a: &k 0x1", "*k : 2", "1: 3", "status: draft"],
    },
  ])("refuses $description as two keys that mean the same", ({ lines }) => {
    // Given - two keys the parser accepts but YAML reads as one
    const text = record(lines);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - refused before any edit
    expect(result).toStrictEqual({
      isOk: false,
      kind: "unsupportedLayout",
      reason: `the frontmatter has two keys that mean the same; ${HAND_EDIT_HINT}`,
    });
  });

  test("refuses keys whose aliases resolve past the parser's limit", () => {
    // Given - a key that is an alias bomb
    const tens = (item: string): string =>
      `[${Array.from({ length: 10 }, () => item).join(", ")}]`;

    const text = record([
      `a: &a ${tens("x")}`,
      `b: &b ${tens("*a")}`,
      `c: &c ${tens("*b")}`,
      "? *c",
      ": 1",
    ]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - refused rather than thrown
    expect(result).toStrictEqual({
      isOk: false,
      kind: "unsupportedLayout",
      reason: `the frontmatter has too many aliases to check the edit; ${HAND_EDIT_HINT}`,
    });
  });

  test.each([
    { by: "null", description: "null" },
    { by: "~", description: "a tilde" },
  ])("adds an entry rather than renew a $description by", ({ by }) => {
    // Given - an entry whose by is null, for a signer named like that null
    const text = record([
      "status: stable",
      `verified: { by: ${by}, at: ${OLD_AT} }`,
    ]);

    // When - that signer verifies it
    const result = verifyRecord({ at: SIGNED_AT, text, verifiedBy: by });

    // Then - a new, quoted entry, since a null by names nobody
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        "status: stable",
        "verified:",
        `  - { by: ${by}, at: ${OLD_AT} }`,
        `  - { by: "${by}", at: "${SIGNED_AT}" }`,
      ]),
    });
  });

  test("keeps a byte order mark after the opening fence", () => {
    // Given - a byte order mark at the start of the frontmatter
    const text = record(["\uFEFFstatus: draft"]);

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - edited, the mark kept where it was
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        "\uFEFFstatus: stable",
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ]),
    });
  });

  test("keeps mixed line endings as they were", () => {
    // Given - a record whose lines end in CRLF and LF, mixed
    const text = "---\r\nstatus: draft\nverified: ~\r\n---\nbody\r\n";

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - only the values changed, every line ending kept
    expect(result).toStrictEqual({
      isOk: true,
      text: `---\r\nstatus: stable\nverified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }\r\n---\nbody\r\n`,
    });
  });

  test.each([
    {
      description: "an LF key line above an entry ending in CRLF",
      expected: `---\r\nverified:\n  - { by: human:someone }\r\n  - { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }\r\n---\n`,
      text: "---\r\nverified:\n  { by: human:someone }\r\n---\n",
    },
    {
      description: "a CRLF key line above an entry ending in LF",
      expected: `---\nverified:\r\n  - { by: human:someone }\n  - { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }\n---\n`,
      text: "---\nverified:\r\n  { by: human:someone }\n---\n",
    },
    {
      description: "an entry on the key's line, ending in CRLF",
      expected: `---\nverified:\r\n  - { by: human:someone }\r\n  - { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }\r\n---\n`,
      text: "---\nverified: { by: human:someone }\r\n---\n",
    },
  ])(
    "keeps every line ending when turning $description into a list",
    ({ expected, text }) => {
      // Given - someone else's entry, with the line endings mixed
      // When - verifying it, which turns the entry into a list
      const result = verifyRecord({ ...VERIFY_OPTIONS, text });

      // Then - the marker and the new entry added, each ending kept in order
      expect(result).toStrictEqual({ isOk: true, text: expected });
    }
  );

  test.each([
    {
      description: "a comment after the key and one after the entry",
      expected: [
        "verified: # key",
        "  - { by: human:someone } # theirs",
        `  - { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ],
      lines: ["verified: # key", "  { by: human:someone } # theirs"],
    },
    {
      description: "a comment line between the key and the entry",
      expected: [
        "verified:",
        "",
        "  # theirs",
        "  - { by: human:someone }",
        `  - { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ],
      lines: ["verified:", "", "  # theirs", "  { by: human:someone }"],
    },
    {
      description: "an indented comment trailing an entry on the next line",
      expected: [
        "verified:",
        "  - { by: human:someone }",
        "    # theirs",
        "",
        "  # still theirs",
        `  - { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ],
      lines: [
        "verified:",
        "  { by: human:someone }",
        "    # theirs",
        "",
        "  # still theirs",
      ],
    },
    {
      description: "an indented comment trailing an entry on the key's line",
      expected: [
        "  verified: # one",
        "    - { by: human:someone }",
        "    # theirs",
        `    - { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
        "  type: x",
      ],
      lines: [
        "  verified: { by: human:someone } # one",
        "    # theirs",
        "  type: x",
      ],
    },
  ])(
    "keeps $description in place when turning an entry into a list",
    ({ expected, lines }) => {
      // Given - someone else's entry, with comments around it
      const text = record(lines);

      // When - verifying it
      const result = verifyRecord({ ...VERIFY_OPTIONS, text });

      // Then - every comment where it was, the new entry after them all
      expect(result).toStrictEqual({ isOk: true, text: record(expected) });
    }
  );

  test.each([
    {
      description: "a new field",
      expected: [
        "status: stable",
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
        "type: x",
      ],
      lines: ["status: draft", "type: x"],
    },
    {
      description: "a new list item",
      expected: [
        "verified:",
        "  - { by: human:someone }",
        `  - { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
        "type: x",
      ],
      lines: ["verified:", "  - { by: human:someone }", "type: x"],
    },
    {
      description: "a new at",
      expected: [
        "verified:",
        `  by: ${VERIFIED_BY}`,
        `  at: ${SIGNED_AT}`,
        "type: x",
      ],
      lines: ["verified:", `  by: ${VERIFIED_BY}`, "type: x"],
    },
    {
      description: "a list made from another person's entry",
      expected: [
        "verified:",
        "  - { by: human:someone }",
        `  - { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
        "type: x",
      ],
      lines: ["verified: { by: human:someone }", "type: x"],
    },
  ])("ends $description with CRLF in a CRLF record", ({ expected, lines }) => {
    // Given - a record with CRLF line breaks
    const crlf = (frontmatter: string[]): string =>
      record(frontmatter).replaceAll("\n", "\r\n");

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text: crlf(lines) });

    // Then - every new line ends in CRLF too
    expect(result).toStrictEqual({ isOk: true, text: crlf(expected) });
  });

  test.each([
    {
      description: "a fence with trailing spaces",
      text: "--- \nstatus: draft\n---\n",
    },
  ])("finds no frontmatter after $description", ({ text }) => {
    // When - verifying a record whose first line isn't exactly a fence
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - no frontmatter found, rather than a guess, naming the fence
    expect(result).toStrictEqual({
      isOk: false,
      kind: "noFrontmatter",
      reason: 'the opening fence must be `---` alone on its line, not "--- "',
    });
  });

  test("closes the frontmatter at a CRLF fence in an LF record", () => {
    // Given - LF lines, but a closing fence that ends in CRLF
    const text = "---\nstatus: draft\n---\r\nbody\n";

    // When - verifying it
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - the fence found, and its line break kept
    expect(result).toStrictEqual({
      isOk: true,
      text: `---\nstatus: stable\nverified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }\n---\r\nbody\n`,
    });
  });
});

describe("verifyRecord's new entry style", () => {
  test.each([
    {
      description: "match, with an inline generated",
      expected: [
        "generated: { by: claude-code/model, at: 2026-10-01T15:00:00Z }",
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ],
      generated: [
        "generated: { by: claude-code/model, at: 2026-10-01T15:00:00Z }",
      ],
      style: "match" as const,
    },
    {
      description: "match, with no generated",
      expected: [`verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`],
      generated: [],
      style: "match" as const,
    },
    {
      description: "match, with a generated that isn't a mapping",
      expected: [
        "generated: claude-code/model",
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ],
      generated: ["generated: claude-code/model"],
      style: "match" as const,
    },
    {
      description: "inline, with a block generated",
      expected: [
        "generated:",
        "  by: claude-code/model",
        "  at: 2026-10-01T15:00:00Z",
        `verified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }`,
      ],
      generated: [
        "generated:",
        "  by: claude-code/model",
        "  at: 2026-10-01T15:00:00Z",
      ],
      style: "inline" as const,
    },
    {
      description: "block, with an inline generated",
      expected: [
        "generated: { by: claude-code/model, at: 2026-10-01T15:00:00Z }",
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: "${SIGNED_AT}"`,
      ],
      generated: [
        "generated: { by: claude-code/model, at: 2026-10-01T15:00:00Z }",
      ],
      style: "block" as const,
    },
  ])("writes a new field as asked: $description", (row) => {
    // Given - a draft with the generated field given and no verified
    const text = record(["status: draft", ...row.generated]);

    // When - verifying it in the style given
    const result = verifyRecord({ ...VERIFY_OPTIONS, style: row.style, text });

    // Then - the new field in that style
    expect(result).toStrictEqual({
      isOk: true,
      text: record(["status: stable", ...row.expected]),
    });
  });

  test.each([
    {
      description: "a double-quoted generated.at",
      expected: `"${SIGNED_AT}"`,
      lines: [
        'generated: { by: claude-code/model, at: "2026-10-01T15:00:00Z" }',
      ],
    },
    {
      description: "a single-quoted generated.at",
      expected: `"${SIGNED_AT}"`,
      lines: [
        "generated: { by: claude-code/model, at: '2026-10-01T15:00:00Z' }",
      ],
    },
    {
      description: "a plain generated.at, over a quoted entry",
      expected: `"${SIGNED_AT}"`,
      lines: [
        "generated: { by: claude-code/model, at: 2026-10-01T15:00:00Z }",
        "verified: [{ by: human:someone, at: '2026-10-01T16:00:00Z' }]",
      ],
    },
    {
      description: "another entry's quoted at, with no generated",
      expected: `"${SIGNED_AT}"`,
      lines: ['verified: [{ by: human:someone, at: "2026-10-01T16:00:00Z" }]'],
    },
    {
      description: "the first entry with an at, past one without",
      expected: `"${SIGNED_AT}"`,
      lines: [
        "verified: [{ by: human:a }, { by: human:b, at: '2026-10-01T16:00:00Z' }]",
      ],
    },
    {
      description: "an entry's quoted at, past a generated.at that's an alias",
      expected: `"${SIGNED_AT}"`,
      lines: [
        "first: &t '2026-10-01T15:00:00Z'",
        "generated: { by: claude-code/model, at: *t }",
        'verified: [{ by: human:someone, at: "2026-10-01T16:00:00Z" }]',
      ],
    },
    {
      description: "an entry's quoted at, past an empty generated.at",
      expected: `"${SIGNED_AT}"`,
      lines: [
        "generated: { by: claude-code/model, at: }",
        'verified: [{ by: human:someone, at: "2026-10-01T16:00:00Z" }]',
      ],
    },
    {
      description: "only a generated.at that's an alias",
      expected: `"${SIGNED_AT}"`,
      lines: [
        "first: &t '2026-10-01T15:00:00Z'",
        "generated: { by: claude-code/model, at: *t }",
      ],
    },
  ])(
    "writes a new at double-quoted, whatever the record's timestamps are: $description",
    ({ expected, lines }) => {
      // Given - a record whose other timestamps are written as given
      const text = record(lines);

      // When - verifying it
      const result = verifyRecord({ ...VERIFY_OPTIONS, text });

      // Then - the new entry's at double-quoted, whatever the other timestamps look like
      expect(result.isOk && result.text).toContain(
        `by: "${VERIFIED_BY}", at: ${expected} }`
      );
    }
  );

  test("writes a new block entry's at double-quoted too", () => {
    // Given - a block generated with a quoted at
    const text = record([
      "generated:",
      "  by: claude-code/model",
      "  at: '2026-10-01T15:00:00Z'",
    ]);

    // When - verifying it, matching generated
    const result = verifyRecord({ ...VERIFY_OPTIONS, text });

    // Then - a block entry with its at double-quoted
    expect(result.isOk && result.text).toContain(
      `verified:\n  - by: "${VERIFIED_BY}"\n    at: "${SIGNED_AT}"\n`
    );
  });

  test.each([
    {
      description: "a null with a comment",
      expected: ["verified: # none"],
      lines: ["verified: ~ # none"],
    },
    {
      description: "an empty null",
      expected: ["verified:"],
      lines: ["verified:"],
    },
    {
      description: "an empty null with a comment",
      expected: ["verified: # none"],
      lines: ["verified: # none"],
    },
    {
      description: "a null on the line after the key",
      expected: ["verified:", "   # none"],
      lines: ["verified:", "  null # none"],
    },
    {
      description: "a null after a comment on the key's line",
      expected: ["verified: # key"],
      lines: ["verified: # key", "  ~"],
    },
    {
      description: "a commented null after a comment on the key's line",
      expected: ["verified: # key", "   # none"],
      lines: ["verified: # key", "  ~ # none"],
    },
    {
      description: "an empty double-quoted value with a comment",
      expected: ["verified: # none"],
      lines: ['verified: "" # none'],
    },
    {
      description: "an empty single-quoted value",
      expected: ["verified:"],
      lines: ["verified: ''"],
    },
  ])("replaces $description with a block list", ({ expected, lines }) => {
    // Given - a draft whose verified is null
    const text = record(["status: draft", ...lines, "title: T"]);

    // When - verifying it as a block
    const result = verifyRecord({ ...VERIFY_OPTIONS, style: "block", text });

    // Then - the key's line and comment kept, the list on the lines after it
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        "status: stable",
        ...expected,
        `  - by: "${VERIFIED_BY}"`,
        `    at: "${SIGNED_AT}"`,
        "title: T",
      ]),
    });
  });

  test.each([
    {
      description: "nothing",
      expected: [
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: "${SIGNED_AT}"`,
      ],
      lines: [],
    },
    {
      description: "only a comment",
      expected: [
        "# a comment",
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: "${SIGNED_AT}"`,
      ],
      lines: ["# a comment"],
    },
  ])("adds a block list to frontmatter of $description", (row) => {
    // Given - frontmatter with no mapping
    const text = `---\n${row.lines.map((line) => `${line}\n`).join("")}---\n`;

    // When - verifying it as a block
    const result = verifyRecord({ ...VERIFY_OPTIONS, style: "block", text });

    // Then - the field written at the end
    expect(result).toStrictEqual({
      isOk: true,
      text: `---\n${row.expected.map((line) => `${line}\n`).join("")}---\n`,
    });
  });

  test.each([
    {
      description: "a block list",
      expected: [
        "verified:",
        "- { by: human:someone, at: 2026-10-01T16:00:00Z }",
        `- by: "${VERIFIED_BY}"`,
        `  at: "${SIGNED_AT}"`,
      ],
      lines: ["verified:", "- { by: human:someone, at: 2026-10-01T16:00:00Z }"],
    },
    {
      description: "someone's entry on the key's line",
      expected: [
        "verified: # theirs",
        "  - { by: human:someone, at: 2026-10-01T16:00:00Z }",
        `  - by: "${VERIFIED_BY}"`,
        `    at: "${SIGNED_AT}"`,
      ],
      lines: [
        "verified: { by: human:someone, at: 2026-10-01T16:00:00Z } # theirs",
      ],
    },
    {
      description: "someone's entry on the line after the key",
      expected: [
        "verified:",
        "  - { by: human:someone, at: 2026-10-01T16:00:00Z }",
        `  - by: "${VERIFIED_BY}"`,
        `    at: "${SIGNED_AT}"`,
      ],
      lines: ["verified:", "  { by: human:someone, at: 2026-10-01T16:00:00Z }"],
    },
  ])("adds a block entry to $description", ({ expected, lines }) => {
    // Given - someone else's sign-off
    const text = record(lines);

    // When - verifying it as a block
    const result = verifyRecord({ ...VERIFY_OPTIONS, style: "block", text });

    // Then - a block item aligned under its list marker
    expect(result).toStrictEqual({ isOk: true, text: record(expected) });
  });

  test("writes an inline entry into an inline list, even as a block", () => {
    // Given - an inline list, which can't hold a block mapping
    const text = record([
      "verified: [{ by: human:someone, at: 2026-10-01T16:00:00Z }]",
    ]);

    // When - verifying it as a block
    const result = verifyRecord({ ...VERIFY_OPTIONS, style: "block", text });

    // Then - an inline entry in the list
    expect(result).toStrictEqual({
      isOk: true,
      text: record([
        `verified: [{ by: human:someone, at: 2026-10-01T16:00:00Z }, { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }]`,
      ]),
    });
  });

  test("writes a block entry's lines with the record's CRLF breaks", () => {
    // Given - a CRLF record with a null verified
    const text = "---\r\nstatus: draft\r\nverified: ~\r\n---\r\nbody\r\n";

    // When - verifying it as a block
    const result = verifyRecord({ ...VERIFY_OPTIONS, style: "block", text });

    // Then - every new line ends in CRLF
    expect(result).toStrictEqual({
      isOk: true,
      text: `---\r\nstatus: stable\r\nverified:\r\n  - by: "${VERIFIED_BY}"\r\n    at: "${SIGNED_AT}"\r\n---\r\nbody\r\n`,
    });
  });

  test("renews the signer's own entry in its own layout, whatever the style", () => {
    // Given - the signer's inline entry, beside a block generated
    const text = record([
      "generated:",
      "  by: claude-code/model",
      "  at: 2026-10-01T15:00:00Z",
      `verified: { by: ${VERIFIED_BY}, at: "${OLD_AT}" }`,
    ]);

    // When - verifying it again as a block
    const result = verifyRecord({ ...VERIFY_OPTIONS, style: "block", text });

    // Then - only its at changes, quotes kept
    expect(result).toStrictEqual({
      isOk: true,
      text: text.replace(OLD_AT, SIGNED_AT),
    });
  });
});

describe("verifyRecord, given a style it doesn't know", () => {
  test.each([
    { description: "a misspelled style", style: "Block" },
    { description: "null", style: null },
  ])("refuses $description", ({ style }) => {
    // Given - a draft, and a style from a caller without the types
    const text = record(["status: draft"]);

    // When - verifying it in that style
    const result = verifyRecord({
      ...VERIFY_OPTIONS,
      style: style as unknown as "block",
      text,
    });

    // Then - refused as a bad parameter, naming the styles
    expect(result).toStrictEqual({
      isOk: false,
      kind: "invalidParams",
      reason: `the style ${JSON.stringify(style)} isn't one of block, inline, match`,
    });
  });
});

describe("findEditProblem", () => {
  test.each([
    {
      description: "nothing for a record it can edit, reason and all",
      expected: undefined,
      lines: [...DRAFT_LINES, "&k x-okf-restamp-reason: a"],
    },
    {
      description: "the refusal verifyRecord would give",
      expected: expect.stringMatching(
        /^frontmatter isn't valid YAML/u
      ) as string,
      lines: ["status: [draft"],
    },
  ])("reports $description", ({ expected, lines }) => {
    // Given - a record
    const text = record(lines);

    // When - asking whether verifyRecord can edit it
    const problem = findEditProblem({ text, verifiedBy: VERIFIED_BY });

    // Then - only verifyRecord's own refusal, if any
    expect(problem).toStrictEqual(expected);
  });
});
