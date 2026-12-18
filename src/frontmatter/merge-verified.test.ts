import { describe, expect, test } from "vitest";

import { mergeVerified } from "./merge-verified.ts";

/** The record's lines above `verified`, the same on every side. */
const HEAD = [
  "---",
  "type: Decision",
  "status: draft",
  "generated: { by: a/1, at: 2026-10-01T00:00:00Z }",
];

/** The record's lines below its frontmatter. */
const TAIL = ["---", "# Title", ""];

/** An event by `human:a`, which the ancestor holds. */
const OLD = "{ by: human:a, at: 2026-10-02T00:00:00Z }";

/** An event by `human:c`, which only the side that holds it added. */
const NEW = "{ by: human:c, at: 2026-10-05T00:00:00Z }";

/** Why a `verified` that isn't plain YAML can't be merged event by event. */
const NOT_PLAIN =
  "a version's `verified` holds a comment, an anchor, an alias or a tag";

/** Why a `verified` holding something other than text can't be merged. */
const NOT_TEXT =
  "a version's `verified` holds an event that isn't a mapping of text";

/** A fabricated record whose `verified` is these lines, after `HEAD`. */
function withVerified(lines: readonly string[]): string {
  return [...HEAD, ...lines, ...TAIL].join("\n");
}

describe("mergeVerified", () => {
  test.each([
    {
      description: "appends the other side's new event after ours",
      expected: [
        "verified:",
        `  - ${OLD}`,
        "  - { by: human:b, at: 2026-10-04T00:00:00Z }",
        '  - { by: "human:c", at: "2026-10-05T00:00:00Z" }',
      ],
      ours: [
        "verified:",
        `  - ${OLD}`,
        "  - { by: human:b, at: 2026-10-04T00:00:00Z }",
      ],
      theirs: ["verified:", `  - ${OLD}`, `  - ${NEW}`],
    },
    {
      description: "turns our bare event into a list to append theirs",
      expected: [
        "verified:",
        "  - { by: human:b, at: 2026-10-04T00:00:00Z }",
        '  - { by: "human:c", at: "2026-10-05T00:00:00Z" }',
      ],
      ours: ["verified: { by: human:b, at: 2026-10-04T00:00:00Z }"],
      theirs: [`verified: ${NEW}`],
    },
    {
      description: "takes out an event the other side renewed, for its renewal",
      expected: [
        "verified:",
        "  - { by: human:b, at: 2026-10-04T00:00:00Z }",
        '  - { by: "human:a", at: "2026-10-06T00:00:00Z" }',
      ],
      ours: [
        "verified:",
        `  - ${OLD}`,
        "  - { by: human:b, at: 2026-10-04T00:00:00Z }",
      ],
      theirs: ["verified: { by: human:a, at: 2026-10-06T00:00:00Z }"],
    },
    {
      description: "keeps out every event the other side revoked",
      expected: [],
      ours: [`verified: ${OLD}`],
      theirs: [],
    },
    {
      description:
        "keeps our new event when the other side revoked the ancestor's",
      expected: ["verified:", "  - { by: human:b, at: 2026-10-04T00:00:00Z }"],
      ours: [
        "verified:",
        `  - ${OLD}`,
        "  - { by: human:b, at: 2026-10-04T00:00:00Z }",
      ],
      theirs: [],
    },
    {
      description:
        "keeps the other side's new event as written when we hold none",
      expected: [
        "verified:",
        "  - { by: human:c, at: 2026-10-05T00:00:00Z, note: x y }",
      ],
      ours: [],
      theirs: [
        "verified:",
        `  - ${OLD}`,
        "  - { by: human:c, at: 2026-10-05T00:00:00Z, note: x y }",
      ],
    },
    {
      description: "matches an event however its actor and time are written",
      expected: [
        'verified: { by: "human:José", at: 2026-10-02T02:00:00+02:00 }',
      ],
      ours: ['verified: { by: "human:José", at: 2026-10-02T02:00:00+02:00 }'],
      theirs: [
        `verified: { by: "human:Jose${String.fromCodePoint(0x3_01)}", at: 2026-10-02T00:00:00.000Z }`,
      ],
    },
    {
      description:
        "keeps an event in a time §5 can't read apart from the one it means",
      expected: [
        "verified:",
        `  - ${OLD}`,
        '  - { by: "human:a", at: "2026-10-02T00:00Z" }',
      ],
      ours: [`verified: ${OLD}`],
      theirs: [
        "verified:",
        `  - ${OLD}`,
        "  - { by: human:a, at: 2026-10-02T00:00Z }",
      ],
    },
    {
      description: "writes a null value and a key that needs quotes",
      expected: [
        "verified:",
        `  - ${OLD}`,
        '  - { by: "human:c", at: ~, "x key": "v" }',
      ],
      ours: [`verified: ${OLD}`],
      theirs: [
        "verified:",
        `  - ${OLD}`,
        '  - { by: human:c, at: ~, "x key": v }',
      ],
    },
    {
      description: "keeps a quoted number as the text it is",
      expected: [
        "verified:",
        `  - ${OLD}`,
        '  - { by: "human:c", at: "2026-10-05T00:00:00Z", n: "5" }',
      ],
      ours: [`verified: ${OLD}`],
      theirs: [
        "verified:",
        `  - ${OLD}`,
        "  - { by: human:c, at: 2026-10-05T00:00:00Z, n: '5' }",
      ],
    },
    {
      description:
        "single-quotes an actor holding a double quote, as Prettier leaves it",
      expected: [
        "verified:",
        `  - ${OLD}`,
        `  - { by: 'human:Ada "A" L', at: "2026-10-05T00:00:00Z" }`,
      ],
      ours: [`verified: ${OLD}`],
      theirs: [
        "verified:",
        `  - ${OLD}`,
        String.raw`  - { by: "human:Ada \"A\" L", at: 2026-10-05T00:00:00Z }`,
      ],
    },
    {
      description:
        "escapes the characters a YAML 1.1 reader takes as line breaks",
      expected: [
        "verified:",
        `  - ${OLD}`,
        String.raw`  - { by: "human:b\u2028\u2029\u0085\u007f", at: "2026-10-05T00:00:00Z" }`,
      ],
      ours: [`verified: ${OLD}`],
      theirs: [
        "verified:",
        `  - ${OLD}`,
        String.raw`  - { by: "human:b\u2028\u2029\u0085\x7F", at: 2026-10-05T00:00:00Z }`,
      ],
    },
  ])("$description", ({ expected, ours, theirs }) => {
    // Given - an ancestor signed off by human:a, and each side's events
    const base = withVerified([`verified: ${OLD}`]);

    // When - merging, with our `verified` restored in the merged record
    const merged = mergeVerified({
      base,
      ours: withVerified(ours),
      text: withVerified(ours.length > 0 ? ours : theirs),
      theirs: withVerified(theirs),
    });

    // Then - the events each side meant, and nothing else changed
    expect(merged).toStrictEqual({ isOk: true, value: withVerified(expected) });
  });

  test("leaves the record as it is when no event changed", () => {
    // Given - both sides holding the ancestor's events
    const text = withVerified([`verified: ${OLD}`]);

    // When/Then - the same text
    expect(
      mergeVerified({ base: text, ours: text, text, theirs: text })
    ).toStrictEqual({ isOk: true, value: text });
  });

  test("leaves a verified every side writes the same, whatever it holds", () => {
    // Given - every side's `verified` holding a comment and an anchor, which
    // a merge event by event refuses, and only `generated` set apart
    const text = withVerified([`verified: &v ${OLD} # checked`]);
    const theirs = text.replace("a/1", "a/2");

    // When/Then - the merged record as it is
    expect(
      mergeVerified({ base: text, ours: text, text, theirs })
    ).toStrictEqual({ isOk: true, value: text });
  });

  test("reads an empty ancestor as no events, as git passes one", () => {
    // Given - a record both sides added, each with its own event
    const ours = withVerified([`verified: ${OLD}`]);
    const theirs = withVerified([`verified: ${NEW}`]);

    // When - merging
    const merged = mergeVerified({ base: "", ours, text: ours, theirs });

    // Then - both kept
    expect(merged).toStrictEqual({
      isOk: true,
      value: withVerified([
        "verified:",
        `  - ${OLD}`,
        '  - { by: "human:c", at: "2026-10-05T00:00:00Z" }',
      ]),
    });
  });

  test.each([
    {
      description: "a comment",
      lines: ["verified:", `  - ${OLD} # checked`],
      reason: NOT_PLAIN,
    },
    {
      description: "a comment above an event",
      lines: ["verified:", "  # checked", `  - ${OLD}`],
      reason: NOT_PLAIN,
    },
    {
      description: "an anchor",
      lines: [`verified: &v ${OLD}`],
      reason: NOT_PLAIN,
    },
    {
      description: "a tag on a value",
      lines: ["verified: { by: !!str human:a, at: 2026-10-02T00:00:00Z }"],
      reason: NOT_PLAIN,
    },
    {
      description: "an alias",
      lines: [
        "verified:",
        "  - { by: &who human:a, at: 2026-10-02T00:00:00Z }",
        "  - { by: *who, at: 2026-10-03T00:00:00Z }",
      ],
      reason: NOT_PLAIN,
    },
    {
      description: "a nested value",
      lines: ["verified: { by: human:a, at: [2026-10-02T00:00:00Z] }"],
      reason: NOT_TEXT,
    },
    {
      description: "a number",
      lines: ["verified: { by: human:a, at: 1790899200 }"],
      reason: NOT_TEXT,
    },
    {
      description: "a boolean",
      lines: ["verified: { by: human:a, at: 2026-10-02T00:00:00Z, ok: true }"],
      reason: NOT_TEXT,
    },
    {
      description: "a key with no value",
      lines: ["verified: { by: human:a, at }"],
      reason: NOT_TEXT,
    },
    {
      description: "a non-mapping item",
      lines: ["verified:", "  - human:a"],
      reason: NOT_TEXT,
    },
    {
      description: "a key that isn't text",
      lines: ["verified: { by: human:a, [k]: v }"],
      reason: NOT_TEXT,
    },
    {
      description: "the same event twice",
      lines: ["verified:", `  - ${OLD}`, `  - ${NEW}`, `  - ${NEW}`],
      reason: "a version's `verified` holds the same event twice",
    },
  ])(
    "refuses a version whose verified holds $description, on any side",
    ({ lines, reason }) => {
      // Given - each side in turn with its `verified` written that way, and
      // the others with the ancestor's event and a new one
      const plain = withVerified(["verified:", `  - ${OLD}`, `  - ${NEW}`]);
      const odd = withVerified(lines);

      // When - merging with the odd one as each version in turn
      const outcomes = [
        mergeVerified({ base: odd, ours: plain, text: plain, theirs: plain }),
        mergeVerified({ base: plain, ours: odd, text: odd, theirs: plain }),
        mergeVerified({ base: plain, ours: plain, text: plain, theirs: odd }),
      ];

      // Then - no merge, so git's conflict stays, with why
      expect(outcomes).toStrictEqual(
        Array.from({ length: 3 }, () => ({ isOk: false, reason }))
      );
    }
  );

  test.each([
    {
      description: "no at",
      event: "{ by: human:c }",
      written: '{ by: "human:c" }',
    },
    {
      description: "no by",
      event: "{ at: 2026-10-05T00:00:00Z, note: x }",
      written: '{ at: "2026-10-05T00:00:00Z", note: "x" }',
    },
    {
      description: "an at that can't be read",
      event: "{ by: human:c, at: soon }",
      written: '{ by: "human:c", at: "soon" }',
    },
    {
      description: "a null at",
      event: "{ by: human:c, at: ~ }",
      written: '{ by: "human:c", at: ~ }',
    },
    {
      description: "no fields",
      event: "{}",
      written: "{}",
    },
  ])("adds an event with $description, as written", ({ event, written }) => {
    // Given - their new event written that way
    const ours = withVerified([`verified: ${OLD}`]);
    const theirs = withVerified(["verified:", `  - ${OLD}`, `  - ${event}`]);

    // When - merging
    const merged = mergeVerified({ base: ours, ours, text: ours, theirs });

    // Then - their event after ours, with the same keys and values
    expect(merged).toStrictEqual({
      isOk: true,
      value: withVerified(["verified:", `  - ${OLD}`, `  - ${written}`]),
    });
  });

  test.each([
    {
      description: "a block mapping when ours holds one",
      expected: [
        "verified:",
        "  - by: human:b",
        "    at: 2026-10-04T00:00:00Z",
        '  - by: "human:c"',
        '    at: "2026-10-05T00:00:00Z"',
      ],
      ours: ["verified:", "  - by: human:b", "    at: 2026-10-04T00:00:00Z"],
      theirs: [`verified: ${NEW}`],
    },
    {
      description: "a block mapping when one line would pass 80 columns",
      expected: [
        "verified:",
        "  - { by: human:b, at: 2026-10-04T00:00:00Z }",
        `  - by: "human:${"c".repeat(60)}"`,
        '    at: "2026-10-05T00:00:00Z"',
      ],
      ours: ["verified: { by: human:b, at: 2026-10-04T00:00:00Z }"],
      theirs: [
        `verified: { by: human:${"c".repeat(60)}, at: 2026-10-05T00:00:00Z }`,
      ],
    },
    {
      description: "a first event as a block list item, past 80 columns",
      expected: [
        "verified:",
        `  - by: "human:${"c".repeat(60)}"`,
        '    at: "2026-10-05T00:00:00Z"',
      ],
      ours: [],
      theirs: [
        `verified: { by: human:${"c".repeat(60)}, at: 2026-10-05T00:00:00Z }`,
      ],
    },
  ])(
    "lays out an added event as $description",
    ({ expected, ours, theirs }) => {
      // Given - an ancestor with no events, and each side's events
      const base = withVerified([]);

      // When - merging, with our `verified` restored in the merged record
      const merged = mergeVerified({
        base,
        ours: withVerified(ours),
        text: withVerified(ours),
        theirs: withVerified(theirs),
      });

      // Then - their event laid out as match lays it out
      expect(merged).toStrictEqual({
        isOk: true,
        value: withVerified(expected),
      });
    }
  );

  test("lays out a first added event as a block generated is laid out", () => {
    // Given - a block generated, and an event only theirs holds
    const toRecord = (lines: readonly string[]): string =>
      withVerified(lines).replace(
        HEAD[3] ?? "",
        "generated:\n  by: a/1\n  at: 2026-10-01T00:00:00Z"
      );
    const ours = toRecord([]);

    // When - merging
    const merged = mergeVerified({
      base: ours,
      ours,
      text: ours,
      theirs: toRecord([`verified: ${NEW}`]),
    });

    // Then - their event a block mapping in a one-item list
    expect(merged).toStrictEqual({
      isOk: true,
      value: toRecord([
        "verified:",
        '  - by: "human:c"',
        '    at: "2026-10-05T00:00:00Z"',
      ]),
    });
  });

  test("reads an ancestor of only comments as no events", () => {
    // Given - an ancestor whose frontmatter holds only a comment
    const ours = withVerified([`verified: ${OLD}`]);

    // When/Then - the record as it is, since ours holds the only event
    expect(
      mergeVerified({
        base: "---\n# draft\n---\n# Title\n",
        ours,
        text: ours,
        theirs: ours,
      })
    ).toStrictEqual({ isOk: true, value: ours });
  });

  test("writes an empty value as the null it means", () => {
    // Given - their new event with an `at` and an empty value
    const ours = withVerified([`verified: ${OLD}`]);

    // When - merging
    const merged = mergeVerified({
      base: ours,
      ours,
      text: ours,
      theirs: withVerified(["verified: { by: human:c, at: }"]),
    });

    // Then - it goes in with a null `at`, and the ancestor's stays out, since
    // they took it out
    expect(merged).toStrictEqual({
      isOk: true,
      value: withVerified(["verified:", '  - { by: "human:c", at: ~ }']),
    });
  });

  test("refuses an event two versions write with different fields", () => {
    // Given - their copy of the ancestor's event with a note added
    const ours = withVerified([`verified: ${OLD}`]);
    const theirs = withVerified([
      "verified: { by: human:a, at: 2026-10-02T00:00:00Z, note: recheck }",
    ]);

    // When/Then - no merge, since keeping either copy loses the other's
    expect(
      mergeVerified({ base: ours, ours, text: ours, theirs })
    ).toStrictEqual({
      isOk: false,
      reason: "two versions write one `verified` event with different fields",
    });
  });

  test("matches a shared event's other fields in any order", () => {
    // Given - an event with two more fields, written in another order by
    // the other side, which also adds an event
    const shared = "{ by: human:a, at: 2026-10-02T00:00:00Z, note: x, ref: y }";
    const ours = withVerified([`verified: ${shared}`]);
    const theirs = withVerified([
      "verified:",
      "  - { ref: y, note: x, at: 2026-10-02T00:00:00Z, by: human:a }",
      `  - ${NEW}`,
    ]);

    // When - merging
    const merged = mergeVerified({ base: ours, ours, text: ours, theirs });

    // Then - the same event, kept as ours writes it, and theirs added
    expect(merged).toStrictEqual({
      isOk: true,
      value: withVerified([
        "verified:",
        `  - ${shared}`,
        '  - { by: "human:c", at: "2026-10-05T00:00:00Z" }',
      ]),
    });
  });

  test("refuses a merged text whose verified can't be merged", () => {
    // Given - three good sides, and a merged text with a comment in its
    // `verified`
    const ours = withVerified([`verified: ${OLD}`]);
    const theirs = withVerified(["verified:", `  - ${OLD}`, `  - ${NEW}`]);

    // When/Then - no merge
    expect(
      mergeVerified({
        base: ours,
        ours,
        text: withVerified([`verified: ${OLD} # checked`]),
        theirs,
      })
    ).toStrictEqual({ isOk: false, reason: NOT_PLAIN });
  });

  test("refuses to empty frontmatter that holds only verified", () => {
    // Given - frontmatter of only `verified`, whose one event the other
    // side revoked, which would leave the frontmatter empty
    const ours = `---\nverified: ${OLD}\n---\n# Title\n`;

    // When/Then - no merge, since the result no longer reads as the same
    // other fields
    expect(
      mergeVerified({
        base: ours,
        ours,
        text: ours,
        theirs: "---\nverified: ~\n---\n# Title\n",
      })
    ).toStrictEqual({
      isOk: false,
      reason: "the edits wouldn't leave exactly both sides' events",
    });
  });

  test("refuses a merged text that isn't a record", () => {
    // Given - three good sides, and a merged text with no frontmatter
    const ours = withVerified([`verified: ${OLD}`]);
    const theirs = withVerified(["verified:", `  - ${OLD}`, `  - ${NEW}`]);

    // When/Then - no merge
    expect(
      mergeVerified({ base: ours, ours, text: "# Title\n", theirs })
    ).toStrictEqual({ isOk: false, reason: "no frontmatter block" });
  });

  test("refuses an alias to an anchor outside verified", () => {
    // Given - their event naming its actor through an alias to another field
    const ours = withVerified([`verified: ${OLD}`]);
    const theirs = [
      ...HEAD,
      "x-who: &who human:c",
      "verified: { by: *who, at: 2026-10-05T00:00:00Z }",
      ...TAIL,
    ].join("\n");

    // When/Then - no merge
    expect(
      mergeVerified({ base: ours, ours, text: ours, theirs })
    ).toStrictEqual({ isOk: false, reason: NOT_PLAIN });
  });

  test("refuses to take out an item that starts on the line after its dash", () => {
    // Given - ours holding the ancestor's event as a block mapping under a
    // bare `-`, which the other side took out
    const ours = withVerified([
      "verified:",
      "  -",
      "    by: human:a",
      "    at: 2026-10-02T00:00:00Z",
      "  - { by: human:b, at: 2026-10-04T00:00:00Z }",
    ]);

    // When/Then - no merge, since the dash would be left holding a null
    expect(
      mergeVerified({
        base: withVerified([`verified: ${OLD}`]),
        ours,
        text: ours,
        theirs: withVerified([]),
      })
    ).toStrictEqual({
      isOk: false,
      reason: "a `verified` item doesn't start on its `-` line",
    });
  });

  test("refuses a version that isn't a record", () => {
    // Given - their side with no frontmatter
    const ours = withVerified([`verified: ${OLD}`]);

    // When/Then - no merge
    expect(
      mergeVerified({ base: ours, ours, text: ours, theirs: "# Title\n" })
    ).toStrictEqual({
      isOk: false,
      reason: "a version can't be read as a record, since no frontmatter block",
    });
  });

  test.each([
    { side: "base" as const },
    { side: "ours" as const },
    { side: "theirs" as const },
  ])("refuses when $side isn't a record", ({ side }) => {
    // Given - two records, and this side with no frontmatter
    const versions = {
      base: withVerified([`verified: ${OLD}`]),
      ours: withVerified([`verified: ${OLD}`]),
      theirs: withVerified([`verified: ${NEW}`]),
    };

    versions[side] = "# Title\n";

    // When/Then - no merge
    expect(mergeVerified({ ...versions, text: versions.ours }).isOk).toBe(
      false
    );
  });

  test("refuses to append to a layout the edits refuse", () => {
    // Given - a merged record whose `verified` key is quoted
    const ours = withVerified([`"verified": [ ${OLD} ]`]);
    const theirs = withVerified(["verified:", `  - ${OLD}`, `  - ${NEW}`]);

    // When - merging
    const merged = mergeVerified({ base: ours, ours, text: ours, theirs });

    // Then - no merge, with the layout's reason
    expect(merged.isOk).toBe(false);
  });

  test("reads a null verified as no events", () => {
    // Given - ours a null `verified`, theirs an event
    const ours = withVerified(["verified: ~"]);
    const theirs = withVerified([`verified: ${NEW}`]);

    // When - merging
    const merged = mergeVerified({ base: ours, ours, text: ours, theirs });

    // Then - their event written over the null
    expect(merged).toStrictEqual({
      isOk: true,
      value: withVerified([
        'verified: { by: "human:c", at: "2026-10-05T00:00:00Z" }',
      ]),
    });
  });
});
