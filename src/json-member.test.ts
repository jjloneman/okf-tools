import fc from "fast-check";
import { describe, expect, test } from "vitest";

import { writeJsonMember, writeNestedJsonMember } from "./json-member.ts";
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

/** A `package.json` whose `okf` holds a one-line nested value. */
const PACKAGE_JSON = `{
  "name": "x",
  "okf": {
    "bundles": ["docs"],
    "rules": { "tags-count": ["error", { "max": 10 }] },
    "verifiedBy": "human:x"
  }
}
`;

describe("writeNestedJsonMember", () => {
  test.each([
    {
      description: "replaces one setting, keeping the others' lines",
      expected: PACKAGE_JSON.replace('"human:x"', '"human:y"'),
      key: "verifiedBy",
      text: PACKAGE_JSON,
      value: "human:y",
    },
    {
      description: "adds an object after the last setting, one level in",
      expected: PACKAGE_JSON.replace(
        '"human:x"\n',
        '"human:x",\n    "displayNames": {\n      "human:x": "X"\n    }\n'
      ),
      key: "displayNames",
      text: PACKAGE_JSON,
      value: { "human:x": "X" },
    },
    {
      description: "writes a nested object's levels in the file's unit",
      expected:
        '{\n\t"okf": {\n\t\t"rules": {\n\t\t\t"a": [\n\t\t\t\t1\n\t\t\t]\n\t\t}\n\t}\n}',
      key: "rules",
      text: '{\n\t"okf": {\n\t\t"rules": {}\n\t}\n}',
      value: { a: [1] },
    },
    {
      description: "keeps CRLF line breaks",
      expected:
        '{\r\n  "okf": {\r\n    "a": 1,\r\n    "b": [\r\n      2\r\n    ]\r\n  }\r\n}\r\n',
      key: "b",
      text: '{\r\n  "okf": {\r\n    "a": 1\r\n  }\r\n}\r\n',
      value: [2],
    },
    {
      description: "takes the unit from okf's own lines in a compact file",
      expected: '{"name":"x","okf":{\n  "a": 1,\n  "b": {\n    "c": 2\n  }\n}}',
      key: "b",
      text: '{"name":"x","okf":{\n  "a": 1\n}}',
      value: { c: 2 },
    },
    {
      description: "takes the unit from the closing brace, past the key",
      expected:
        '{ "okf": {\n    "a": 1,\n    "b": {\n      "c": 2\n    }\n  }\n}',
      key: "b",
      text: '{ "okf": {\n    "a": 1\n  }\n}',
      value: { c: 2 },
    },
    {
      description: "adds after a second setting on the first one's line",
      expected: '{\n  "okf": {\n    "a": 1, "b": 2,\n    "c": 3\n  }\n}',
      key: "c",
      text: '{\n  "okf": {\n    "a": 1, "b": 2\n  }\n}',
      value: 3,
    },
    {
      description: "replaces the last of two settings with one key",
      expected: '{\n  "okf": {\n    "a": 1,\n    "a": 3\n  }\n}',
      key: "a",
      text: '{\n  "okf": {\n    "a": 1,\n    "a": 2\n  }\n}',
      value: 3,
    },
    {
      description: "writes into the last okf member",
      expected:
        '{\n  "okf": {\n    "a": 1\n  },\n  "okf": {\n    "a": 3\n  }\n}',
      key: "a",
      text: '{\n  "okf": {\n    "a": 1\n  },\n  "okf": {\n    "a": 2\n  }\n}',
      value: 3,
    },
  ])("$description", ({ expected, key, text, value }) => {
    // Given/When/Then - only that setting's text changed
    expect(writeNestedJsonMember({ key, parent: "okf", text, value })).toBe(
      expected
    );
  });

  test.each([
    { description: "no okf member", text: '{\n  "name": "x"\n}' },
    { description: "an okf that isn't an object", text: '{\n  "okf": []\n}' },
    { description: "an okf with no members", text: '{\n  "okf": {\n  }\n}' },
    {
      description: "a first setting on the brace's line",
      text: '{\n  "okf": { "a": 1,\n    "b": 2\n  }\n}',
    },
    {
      description: "settings no deeper than the closing brace",
      text: '{\n  "okf": {\n  "a": 1\n  }\n}',
    },
    {
      description: "settings indented apart from the closing brace's line",
      text: '{\n\t"okf": {\n    "a": 1\n\t}\n}',
    },
    {
      description: "a closing brace on the last setting's line",
      text: '{\n  "okf": {\n    "a": 1 }\n}',
    },
  ])("can't write in place: $description", ({ text }) => {
    // Given/When/Then - nothing written
    expect(
      writeNestedJsonMember({ key: "a", parent: "okf", text, value: 2 })
    ).toBeUndefined();
  });

  test("reads back as okf with the setting set, the rest of the file kept", () => {
    fc.assert(
      fc.property(
        fc.array(MEMBER, { maxLength: 4, minLength: 1 }),
        fc.boolean(),
        KEY,
        fc.jsonValue({ maxDepth: 2 }),
        (members, hasTrailing, key, value) => {
          /*
           * Given - okf's settings with comments around them, one a line.
           * - The first setting's line starts with white space alone, as
           *   writeNestedJsonMember needs to write in place.
           */
          const settings = members.map((member, index) =>
            index === 0 ? { ...member, before: undefined } : member
          );
          const okf = buildFile({ hasTrailing, members: settings })
            .trimEnd()
            .replaceAll("\n", "\n  ");
          const head = '{\n  "name": "x",\n  "okf": ';
          const tail = ',\n  "private": true\n}\n';
          const text = `${head}${okf}${tail}`;
          const before = parseJsonc(okf);

          // When - setting one of them
          const written = writeNestedJsonMember({
            key,
            parent: "okf",
            text,
            value,
          });

          // Then - okf with that setting set, and every other byte kept
          expect(written?.startsWith(head)).toBe(true);
          expect(written?.endsWith(tail)).toBe(true);

          expect(parseJsonc(written ?? "")).toStrictEqual({
            isOk: true,
            value: JSON.parse(
              JSON.stringify({
                name: "x",
                okf: {
                  ...(before.isOk ? (before.value as object) : {}),
                  [key]: value,
                },
                private: true,
              })
            ) as unknown,
          });
        }
      ),
      RUN_OPTIONS
    );
  });
});
