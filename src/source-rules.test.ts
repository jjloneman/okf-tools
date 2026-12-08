import { describe, expect, test } from "vitest";

import { record } from "#test/repo";
import { concept, GENERATED } from "#test/source-rules";

import { readCheckedFile } from "./check-engine.ts";
import { readSourcePaths, readStamp, SOURCE_RULES } from "./source-rules.ts";

/** A `verified` with two sign-offs. */
const TWO_SIGN_OFFS =
  "verified: [{ by: human:a, at: x }, { by: human:b, at: y }]";

describe("readSourcePaths", () => {
  test.each([
    {
      description: "a path from the record's folder, leaving the bundle",
      expected: ["src/a.ts"],
      resource: "../../src/a.ts",
    },
    {
      description: "a path from the bundle root",
      expected: ["kb/refs/a.md"],
      resource: "/refs/a.md",
    },
    {
      description: "a folder, its trailing slash dropped",
      expected: ["src"],
      resource: "../../src/",
    },
    {
      description: "a percent-encoded path, with a fragment",
      expected: ["kb/notes/my notes.md"],
      resource: "my%20notes.md#part",
    },
    {
      description: "a bad percent escape, kept as written",
      expected: ["kb/notes/100%.md"],
      resource: "100%.md",
    },
    { description: "a URL", expected: [], resource: "https://example.com/a" },
    {
      description: "a scheme-relative URL",
      expected: [],
      resource: "//example.com/a",
    },
    { description: "an anchor", expected: [], resource: "'#part'" },
    {
      description: "a scope descriptor",
      expected: [],
      resource: "all queries in project X",
    },
    {
      description: "a path that leaves the repo",
      expected: [],
      resource: "../../../a.ts",
    },
    { description: "the repo root", expected: [], resource: "../.." },
  ])("reads $description", ({ expected, resource }) => {
    // Given - a record that cites the resource
    const file = readCheckedFile({
      bundleDir: "kb",
      doesExist: () => true,
      filePath: "kb/notes/a.md",
      text: concept([`sources: [{ resource: ${resource} }]`]),
    });

    // When - reading the paths it cites
    const paths = readSourcePaths(file);

    // Then - the path in the repo, or none
    expect(paths).toStrictEqual(expected);
  });

  test.each([
    {
      description: "each path once, a bare mapping as one entry",
      expected: ["src/a.ts"],
      lines: ["sources: { resource: ../../src/a.ts }"],
    },
    {
      description: "nothing from an entry with no text resource",
      expected: ["src/a.ts"],
      lines: [
        "sources:",
        "  - resource: ../../src/a.ts",
        "  - resource: ../../src/a.ts",
        "  - resource: [a]",
        "  - title: A",
        "  - plain",
      ],
    },
    { description: "nothing from no sources", expected: [], lines: [] },
  ])("reads $description", ({ expected, lines }) => {
    // Given - a record with those sources
    const file = readCheckedFile({
      bundleDir: "kb",
      doesExist: () => true,
      filePath: "kb/notes/a.md",
      text: concept(lines),
    });

    // When - reading the paths it cites
    const paths = readSourcePaths(file);

    // Then - each path once
    expect(paths).toStrictEqual(expected);
  });

  test.each([
    {
      description: "an index.md",
      filePath: "kb/notes/index.md",
      text: concept(["sources: [{ resource: a.md }]"]),
    },
    {
      description: "a file with no frontmatter",
      filePath: "kb/notes/a.md",
      text: "# A\n",
    },
  ])("reads nothing from $description", ({ filePath, text }) => {
    // Given - a file that isn't a concept
    const file = readCheckedFile({
      bundleDir: "kb",
      doesExist: () => true,
      filePath,
      text,
    });

    // When - reading the paths it cites
    const paths = readSourcePaths(file);

    // Then - none
    expect(paths).toStrictEqual([]);
  });
});

describe("readStamp", () => {
  test.each([
    { description: "no text", text: undefined },
    { description: "no frontmatter", text: "# A\n" },
    { description: "frontmatter YAML can't read", text: "---\na: [b\n---\n" },
    {
      description: "an alias with no anchor",
      text: "---\ntags: [*x]\n---\n",
    },
    {
      description: "an alias that loops back on itself",
      text: "---\ngenerated: &a [*a]\n---\n",
    },
    {
      description: "aliases that expand past the parser's limit",
      text: `---\na: &a [x, x, x, x, x, x, x, x, x, x]\nb: &b [${"*a, ".repeat(10)}*a]\nc: &c [${"*b, ".repeat(10)}*b]\nd: &d [${"*c, ".repeat(10)}*c]\ngenerated: [${"*d, ".repeat(10)}*d]\n---\n`,
    },
  ])("reads nothing from $description", ({ text }) => {
    // Given - a text with nothing to read

    // When - reading its stamp
    const stamp = readStamp(text);

    // Then - nothing
    expect(stamp).toBeUndefined();
  });

  test("reads an empty frontmatter as no generated and no verified", () => {
    // Given - a record whose frontmatter is empty
    const text = "---\n---\n# A\n";

    // When - reading its stamp
    const stamp = readStamp(text);

    // Then - neither
    expect(stamp).toStrictEqual({ generated: "null", signOffs: new Set() });
  });

  test("reads each sign-off as its by and at", () => {
    // Given - a record signed off twice, beside entries missing a by or an
    // at
    const text = record([
      GENERATED,
      "verified:",
      "  - { by: human:a, at: x }",
      "  - { by: human:b }",
      "  - { at: y }",
      "  - { by: '', at: z }",
      "  - { by: [human:c], at: w }",
      "  - human:d",
      "  - { by: human:e, at: v }",
    ]);

    // When - reading its stamp
    const stamp = readStamp(text);

    // Then - the two whole sign-offs
    expect(stamp).toStrictEqual({
      generated: '{"at":"2026-10-01T15:00:00Z","by":"claude-code/1.0"}',
      signOffs: new Set(['["human:a","x"]', '["human:e","v"]']),
    });
  });

  test.each([
    {
      description: "a bare mapping as one sign-off",
      signOffs: ['["human:a","x"]'],
      verified: "verified: { by: human:a, at: x }",
    },
    {
      description: "a scalar as none",
      signOffs: [],
      verified: "verified: yes",
    },
    {
      description: "an empty value as none",
      signOffs: [],
      verified: "verified:",
    },
  ])("reads a verified that's $description", ({ signOffs, verified }) => {
    // Given - a record whose verified is written that way
    const text = record([GENERATED, verified]);

    // When - reading its stamp
    const stamp = readStamp(text);

    // Then - its sign-offs
    expect(stamp?.signOffs).toStrictEqual(new Set(signOffs));
  });

  test.each([
    {
      description: "its tags",
      edited: record([GENERATED, TWO_SIGN_OFFS, "tags: [a]"]),
    },
    {
      description: "generated's layout and key order",
      edited: record([
        "generated:",
        "  at: 2026-10-01T15:00:00Z",
        "  by: claude-code/1.0",
        TWO_SIGN_OFFS,
      ]),
    },
    {
      description: "verified's order, layout and key order",
      edited: record([
        GENERATED,
        "verified:",
        "  - at: y",
        "    by: human:b",
        "  - { at: x, by: human:a }",
      ]),
    },
    {
      description: "a sign-off written twice",
      edited: record([
        GENERATED,
        "verified: [{ by: human:a, at: x }, { by: human:b, at: y }, { by: human:a, at: x }]",
      ]),
    },
  ])("reads a record the same with a change to $description", ({ edited }) => {
    // Given - a record, and the same record edited
    const text = record([GENERATED, TWO_SIGN_OFFS]);

    // When - reading both stamps
    const stamps = [readStamp(text), readStamp(edited)];

    // Then - the same
    expect(stamps[1]).toStrictEqual(stamps[0]);
  });

  test.each([
    {
      description: "re-stamped",
      edited: record([GENERATED.replace("2026-10-01", "2026-10-02")]),
    },
    {
      description: "signed off",
      edited: record([GENERATED, "verified: [{ by: human:a, at: x }]"]),
    },
  ])("reads a record $description differently", ({ edited }) => {
    // Given - a record, and the same record changed
    const text = record([GENERATED]);

    // When - reading both stamps
    const stamps = [readStamp(text), readStamp(edited)];

    // Then - different
    expect(stamps[1]).not.toStrictEqual(stamps[0]);
  });
});

describe("SOURCE_RULES", () => {
  test("lists each rule once, in code order", () => {
    // Given - the codes
    const codes = SOURCE_RULES.map((rule) => rule.code);

    // Then - unique and sorted
    expect(codes).toStrictEqual([...new Set(codes)].sort());
  });
});
