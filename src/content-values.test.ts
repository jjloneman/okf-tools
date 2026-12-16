import { describe, expect, test } from "vitest";

import { record } from "#test/records";

import { readCheckedFile } from "./check-file.ts";
import {
  type ContentValue,
  listNamedPaths,
  readContent,
  type ReadContentParams,
} from "./content-values.ts";

/** Read `kb/sub/a.md` with some frontmatter lines. */
function read(params: {
  /** The files that exist, or every one when unset. @example `["kb/b.md"]` */
  existing?: readonly string[];

  /** Whether a bare path is read from the bundle's root too. @example true */
  isRootRelative?: boolean;

  /** The lines. @example `["type: Decision"]` */
  lines: readonly string[];
}): ReadContentParams {
  const { existing, isRootRelative = false, lines } = params;

  return {
    file: readCheckedFile({
      bundleDir: "kb",
      doesExist: (filePath) => existing?.includes(filePath) ?? true,
      filePath: "kb/sub/a.md",
      text: record(lines),
    }),
    isRootRelative,
  };
}

/** Read one key's value. @param lines - The frontmatter's lines. */
function readX(lines: readonly string[]): ContentValue | undefined {
  return readContent(read({ lines }))?.get("x");
}

describe("readContent", () => {
  test("reads each value as its kind, leaving out those that say nothing", () => {
    // When - a mapping holds one of each
    const value = readX([
      "x: { blank: ~, list: [1, ~], map: { a: b }, none: [], text: One }",
    ]);

    // Then - the empty ones are gone, but a list keeps its places
    expect(value).toStrictEqual({
      entries: new Map<string, unknown>([
        [
          "list",
          {
            items: [
              {
                kind: "scalar",
                text: "1",
                type: expect.any(String) as unknown,
              },
              { kind: "absent" },
            ],
            kind: "list",
          },
        ],
        [
          "map",
          {
            entries: new Map([
              [
                "a",
                {
                  kind: "scalar",
                  text: "b",
                  type: expect.any(String) as unknown,
                },
              ],
            ]),
            kind: "map",
          },
        ],
        [
          "text",
          { kind: "scalar", text: "One", type: expect.any(String) as unknown },
        ],
      ]),
      kind: "map",
    });
  });

  test("reads an empty block as no keys", () => {
    // Given - a file whose frontmatter holds nothing
    const file = readCheckedFile({
      bundleDir: "kb",
      doesExist: () => true,
      filePath: "kb/a.md",
      text: "---\n\n---\n",
    });

    // When/Then - it's read, with no keys
    expect(readContent({ file, isRootRelative: false })).toStrictEqual(
      new Map()
    );
  });

  test("reads a key that isn't a single value by what it holds", () => {
    // When - a list is a key
    const content = readContent(read({ lines: ["? [a, b]", ": c"] }));

    // Then - it's named by its JSON
    expect([...(content?.keys() ?? [])]).toStrictEqual(['["a","b"]']);
  });

  test.each([
    { description: "broken YAML", lines: ["type: ["] },
    { description: "keys two parsers tell apart", lines: ["1: a", '"1": b'] },
    {
      description: "aliases past the parser's limit",
      lines: [
        "a: &a [x, x, x, x, x, x, x, x, x, x]",
        "b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a, *a]",
        "c: &c [*b, *b, *b, *b, *b, *b, *b, *b, *b, *b]",
        "d: [*c, *c, *c, *c, *c, *c, *c, *c, *c, *c]",
      ],
    },
  ])("can't read $description", ({ lines }) => {
    // When/Then - nothing to compare
    expect(readContent(read({ lines }))).toBeUndefined();
  });
});

describe("listNamedPaths", () => {
  test("lists each file a path field names, once, and nothing else", () => {
    // Given - paths, a repeat, and values that name no file
    const lines = [
      "type: Decision",
      "resource: https://example.com/a",
      "superseded_by: ./b.md#top",
      "sources:",
      "  - { resource: ../../src/a.ts }",
      "  - { resource: /../src/a.ts }",
      "  - { resource: /c%20d/ }",
      "  - { resource: '#top' }",
      "  - { resource: '//example.com/a' }",
      "  - { resource: ~ }",
      "  - { resource: ../../../outside.ts }",
      "  - { resource: ../../.. }",
      "  - { resource: ../../..a/b.ts }",
    ];

    // When/Then - from the repo root, with no suffix or trailing slash, and
    // none outside the repo
    expect([...listNamedPaths(read({ lines }))].sort()).toStrictEqual([
      "..a/b.ts",
      "kb/c d",
      "kb/sub/b.md",
      "src/a.ts",
    ]);
  });

  test.each([
    {
      description: "in its own folder when a file is there",
      existing: ["kb/b.md", "kb/sub/b.md"],
      expected: ["kb/sub/b.md"],
    },
    {
      description: "at its root when its folder has none",
      existing: ["kb/b.md"],
      expected: ["kb/b.md"],
    },
    {
      description: "in both when neither has one",
      existing: [],
      expected: ["kb/b.md", "kb/sub/b.md"],
    },
  ])("lists a v0.2 bundle's bare path $description", (row) => {
    // Given - a bare path, and two that name one file either way
    const lines = [
      "superseded_by: b.md",
      "sources: [{ resource: ./c.md }, { resource: /d.md }]",
    ];

    // When
    const paths = listNamedPaths(
      read({ existing: row.existing, isRootRelative: true, lines })
    );

    // Then - the bare one by what exists, the others as they're written
    expect([...paths].sort()).toStrictEqual(
      [...row.expected, "kb/d.md", "kb/sub/c.md"].sort()
    );
  });

  test("lists none for frontmatter that can't be read", () => {
    // When/Then - nothing
    expect(listNamedPaths(read({ lines: ["type: ["] }))).toStrictEqual([]);
  });
});
