import fc from "fast-check";
import { describe, expect, test } from "vitest";

import { writeJsonMember } from "./json-member.ts";
import { parseJsonc } from "./jsonc.ts";

/** The fixed seed and run count of the property. */
const RUN_OPTIONS = { numRuns: 300, seed: 505 };

/** A member's key, from a few, so a key is often given twice. */
const KEY = fc.constantFrom("a", "b", "okf", 'q"}{');

/**
 * A comment's text, which may hold a quote, a brace, a comma or a slash, but
 * never a `*`, so it can't close a block comment early.
 */
const COMMENT = fc.string({
  maxLength: 8,
  unit: fc.constantFrom("x", '"', "}", ",", "/", " "),
});

/** One member's line: its key, its value, and the comments around it. */
type Member = {
  /** A line comment after it, if any. @example "note" */
  after: string | undefined;

  /** A block comment before it, if any. @example undefined */
  before: string | undefined;

  /** Its key. @example "okf" */
  key: string;

  /** Its value. @example 1 */
  value: unknown;
};

/** A member, as `Member` lays it out. */
const MEMBER: fc.Arbitrary<Member> = fc.record({
  after: fc.option(COMMENT, { nil: undefined }),
  before: fc.option(COMMENT, { nil: undefined }),
  key: KEY,
  value: fc.jsonValue({ maxDepth: 2 }),
});

/** A file of these members, one a line, with a trailing comma or not. */
function buildFile(params: {
  /** Whether the last member has a trailing comma. @example true */
  hasTrailing: boolean;

  /** The members, in order. @example [] */
  members: readonly Member[];
}): string {
  const { hasTrailing, members } = params;
  const lines = members.map(({ after, before, key, value }, index) => {
    const comma = index < members.length - 1 || hasTrailing ? "," : "";
    const lead = before === undefined ? "" : `/*${before}*/ `;
    const tail = after === undefined ? "" : ` //${after}`;

    return `  ${lead}${JSON.stringify(key)}: ${JSON.stringify(value)}${comma}${tail}`;
  });

  return `{\n${lines.join("\n")}\n}\n`;
}

/** The `okf` member each test writes. */
const VALUE = { bundles: ["docs"], verifiedBy: "human:x" };

describe("writeJsonMember", () => {
  test.each([
    {
      description: "an empty object",
      expected: '{"okf":{"bundles":["docs"],"verifiedBy":"human:x"}}\n',
      text: "{}\n",
    },
    {
      description: "a file whose arrays sit on one line",
      expected:
        '{\n  "files": ["dist"],\n  "okf": {\n    "bundles": ["docs"],\n    "verifiedBy": "human:x"\n  }\n}\n',
      text: '{\n  "files": ["dist"]\n}\n',
    },
    {
      description: "a file whose arrays break over lines",
      expected:
        '{\n  "files": [\n    "dist"\n  ],\n  "okf": {\n    "bundles": [\n      "docs"\n    ],\n    "verifiedBy": "human:x"\n  }\n}\n',
      text: '{\n  "files": [\n    "dist"\n  ]\n}\n',
    },
    {
      description: "a CRLF file",
      expected:
        '{\r\n  "a": 1,\r\n  "okf": {\r\n    "bundles": [\r\n      "docs"\r\n    ],\r\n    "verifiedBy": "human:x"\r\n  }\r\n}\r\n',
      text: '{\r\n  "a": 1\r\n}\r\n',
    },
    {
      description: "an object holding only comments on lines of their own",
      expected:
        '{\n  // Why these bundles.\n  /* More. */\n  "okf": {\n    "bundles": [\n      "docs"\n    ],\n    "verifiedBy": "human:x"\n  }\n}\n',
      text: "{\n  // Why these bundles.\n  /* More. */\n}\n",
    },
    {
      description: "an object holding only a line comment on its brace's line",
      expected:
        '{ // why\n"okf":{"bundles":["docs"],"verifiedBy":"human:x"}}\n',
      text: "{ // why\n}\n",
    },
  ])("adds the member to $description", ({ expected, text }) => {
    // When/Then - the member after the last one, in the file's layout
    expect(writeJsonMember({ key: "okf", text, value: VALUE })).toBe(expected);
  });

  test("replaces the okf value and keeps every other byte", () => {
    // Given - escapes, nesting, numbers, and a key holding a quote and braces
    const text =
      '{\n  "a\\"}{": "x\\\\\\u00e9",\n  "okf": { "bundles": ["old"] } ,\n  "nested": {"okf": [1.0, {"b": "]"}]}\n}';

    // When - writing a new value
    const written = writeJsonMember({ key: "okf", text, value: VALUE });

    // Then - only the top-level okf value changes
    expect(written).toBe(
      '{\n  "a\\"}{": "x\\\\\\u00e9",\n  "okf": {\n    "bundles": ["docs"],\n    "verifiedBy": "human:x"\n  } ,\n  "nested": {"okf": [1.0, {"b": "]"}]}\n}'
    );

    expect(JSON.parse(written)).toMatchObject({ okf: VALUE });
  });

  test("keeps a list of objects over lines in a file whose string lists sit on one line", () => {
    // Given - a file whose arrays of strings sit on one line
    const text = '{\n  "allow": ["a"]\n}\n';

    // When - writing a member holding a list of objects
    const written = writeJsonMember({
      key: "hooks",
      text,
      value: { PostToolUse: [{ matcher: "Edit" }] },
    });

    // Then - the objects break over lines, under a key of their own
    expect(written).toBe(
      '{\n  "allow": ["a"],\n  "hooks": {\n    "PostToolUse": [\n      {\n        "matcher": "Edit"\n      }\n    ]\n  }\n}\n'
    );
  });

  test.each([
    {
      description: "a comment holding a quote and braces",
      expected:
        '{\n  // "okf": { not this }\n  "okf": [\n    "new"\n  ], /* "} */\n  "b": 1\n}\n',
      text: '{\n  // "okf": { not this }\n  "okf": [], /* "} */\n  "b": 1\n}\n',
    },
    {
      description: "a trailing comma",
      expected: '{\n  "a": 1,\n  "okf": [\n    "new"\n  ],\n}\n',
      text: '{\n  "a": 1,\n  "okf": [],\n}\n',
    },
  ])("replaces a value past $description", ({ expected, text }) => {
    // When/Then - only the value changes
    expect(writeJsonMember({ key: "okf", text, value: ["new"] })).toBe(
      expected
    );
  });

  test.each([
    {
      description: "a trailing comma and a comment",
      expected: '{\n  "a": 1, // last\n  "okf": [\n    "new"\n  ],\n}\n',
      text: '{\n  "a": 1, // last\n}\n',
    },
    {
      description: "a line comment after the last value",
      expected: '{\n  "a": 1, // note\n  "okf": [\n    "new"\n  ]\n}\n',
      text: '{\n  "a": 1 // note\n}\n',
    },
    {
      description: "comments before the first member",
      expected:
        '{\n  // The settings.\n  "a": 1,\n  "okf": [\n    "new"\n  ]\n}\n',
      text: '{\n  // The settings.\n  "a": 1\n}\n',
    },
    {
      description: "a comment on the first member's line",
      expected: '{ /* c */ "a": 1,"okf":["new"] }',
      text: '{ /* c */ "a": 1 }',
    },
    {
      description: "a trailing comma and a comment on the closing line",
      expected: '{\n  "a": 1,\n  "okf": [\n    "new"\n  ], }\n',
      text: '{\n  "a": 1, }\n',
    },
    {
      description: "a comment that runs over lines",
      expected:
        '{\n  "a": 1,\n  "okf": [\n    "new"\n  ] /* one\n  two */\n}\n',
      text: '{\n  "a": 1 /* one\n  two */\n}\n',
    },
  ])("adds a member past $description", ({ expected, text }) => {
    // When/Then - the member after the last one, each comment kept
    expect(writeJsonMember({ key: "okf", text, value: ["new"] })).toBe(
      expected
    );
  });

  test("writes an empty object as {}", () => {
    // Given - an indented file
    const text = '{\n  "displayNames": { "human:a": "A" }\n}\n';

    // When/Then - the member emptied, on one line
    expect(writeJsonMember({ key: "displayNames", text, value: {} })).toBe(
      '{\n  "displayNames": {}\n}\n'
    );
  });

  test("replaces the last okf member, as JSON.parse reads it", () => {
    // Given - two okf members
    const text = '{"okf":{},"okf":{"bundles":[]}}';

    // When/Then - the second is replaced
    expect(writeJsonMember({ key: "okf", text, value: VALUE })).toBe(
      '{"okf":{},"okf":{"bundles":["docs"],"verifiedBy":"human:x"}}'
    );
  });

  test("reads back as the file with the member set, every comment kept", () => {
    fc.assert(
      fc.property(
        fc.array(MEMBER, { maxLength: 4, minLength: 1 }),
        fc.boolean(),
        KEY,
        fc.jsonValue({ maxDepth: 2 }),
        (members, hasTrailing, key, value) => {
          // Given - a file with comments around its members
          const text = buildFile({ hasTrailing, members });
          const before = parseJsonc(text);

          // When - setting one member
          const written = writeJsonMember({ key, text, value });

          // Then - the old value with that member set, and each comment
          expect(parseJsonc(written)).toStrictEqual({
            isOk: true,
            value: JSON.parse(
              JSON.stringify({
                ...(before.isOk ? (before.value as object) : {}),
                [key]: value,
              })
            ) as unknown,
          });

          const lost = members
            .flatMap(({ after, before: lead }) => [after, lead])
            .filter((comment) => comment !== undefined)
            .filter((comment) => !written.includes(comment));

          expect(lost).toStrictEqual([]);
        }
      ),
      RUN_OPTIONS
    );
  });
});
