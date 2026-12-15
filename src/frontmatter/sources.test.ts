import { describe, expect, test } from "vitest";

import type { SourceRename } from "../path-spellings.ts";

import { citeRenamedSources } from "./sources.ts";

/** The one rename most tests ask for. */
const RENAMES: ReadonlyMap<string, SourceRename> = new Map([
  [
    "../src/a.ts",
    { path: "src/a.ts", renamedTo: "src/b.ts", resource: "../src/b.ts" },
  ],
]);

/** The stamps of a signed-off record, which no rename may change. */
const STAMPS: readonly string[] = [
  "status: stable",
  "generated: { by: a/1, at: 2026-10-01T00:00:00Z }",
  "verified: { by: human:a, at: 2026-10-02T00:00:00Z }",
];

/** Wrap frontmatter lines and a body into a record. */
function recordOf(lines: readonly string[]): string {
  return `---\n${lines.join("\n")}\n---\n# A\n`;
}

describe("citeRenamedSources", () => {
  test.each([
    {
      description: "a block list, keeping the other entries",
      expected: [
        "sources:",
        "  - { id: a, resource: ../src/b.ts }",
        "  - { id: c, resource: ../src/c.ts }",
      ],
      lines: [
        "sources:",
        "  - { id: a, resource: ../src/a.ts }",
        "  - { id: c, resource: ../src/c.ts }",
      ],
    },
    {
      description: "a flow list",
      expected: ["sources: [{ resource: ../src/b.ts }]"],
      lines: ["sources: [{ resource: ../src/a.ts }]"],
    },
    {
      description: "a bare mapping",
      expected: ["sources:", "  resource: ../src/b.ts"],
      lines: ["sources:", "  resource: ../src/a.ts"],
    },
    {
      description: "double quotes",
      expected: ['sources: [{ resource: "../src/b.ts" }]'],
      lines: ['sources: [{ resource: "../src/a.ts" }]'],
    },
    {
      description: "single quotes",
      expected: ["sources: [{ resource: '../src/b.ts' }]"],
      lines: ["sources: [{ resource: '../src/a.ts' }]"],
    },
    {
      description: "an entry twice, and one that isn't a mapping",
      expected: [
        "sources:",
        "  - resource: ../src/b.ts",
        "  - resource: ../src/b.ts",
        "  - resource: [x]",
        "  - plain",
      ],
      lines: [
        "sources:",
        "  - resource: ../src/a.ts",
        "  - resource: ../src/a.ts",
        "  - resource: [x]",
        "  - plain",
      ],
    },
  ])("renames a resource in $description", ({ expected, lines }) => {
    // Given - a signed-off record citing a renamed path
    const stamps = [
      "status: stable",
      "generated: { by: a/1, at: 2026-10-01T00:00:00Z }",
      "verified: { by: human:a, at: 2026-10-02T00:00:00Z }",
    ];

    // When - pointing it at the new path
    const cited = citeRenamedSources({
      renames: RENAMES,
      text: recordOf([...stamps, ...lines]),
    });

    // Then - only the resource changed, the stamps and status kept
    expect(cited).toStrictEqual({
      isOk: true,
      text: recordOf([...stamps, ...expected]),
    });
  });

  test.each([
    {
      description: "a plain title",
      expected: [
        "  - { resource: ../src/b.ts, title: src/b.ts for the a file }",
      ],
      lines: ["  - { resource: ../src/a.ts, title: src/a.ts for the a file }"],
    },
    {
      description: "a double-quoted title with an escape",
      expected: [
        '  - { resource: ../src/b.ts, title: "src/b.ts, the \\"a\\"" }',
      ],
      lines: ['  - { resource: ../src/a.ts, title: "src/a.ts, the \\"a\\"" }'],
    },
    {
      description: "a single-quoted title",
      expected: ["  - { resource: ../src/b.ts, title: 'it''s src/b.ts' }"],
      lines: ["  - { resource: ../src/a.ts, title: 'it''s src/a.ts' }"],
    },
    {
      description: "a folded block title ending a sentence",
      expected: [
        "  - resource: ../src/b.ts",
        "    title: >-",
        "      the a file,",
        "      src/b.ts.",
      ],
      lines: [
        "  - resource: ../src/a.ts",
        "    title: >-",
        "      the a file,",
        "      src/a.ts.",
      ],
    },
    {
      description: "a title naming it twice, once as the resource",
      expected: [
        "  - { resource: ../src/b.ts, title: src/b.ts (../src/b.ts) }",
      ],
      lines: ["  - { resource: ../src/a.ts, title: src/a.ts (../src/a.ts) }"],
    },
    {
      description: "a title naming it at a commit or a version",
      expected: [
        "  - { resource: ../src/b.ts, title: HEAD~1:src/a.ts or src/a.ts@1.0 }",
      ],
      lines: [
        "  - { resource: ../src/a.ts, title: HEAD~1:src/a.ts or src/a.ts@1.0 }",
      ],
    },
    {
      description: "a title naming it after a letter of another script",
      expected: ["  - { resource: ../src/b.ts, title: ésrc/a.ts }"],
      lines: ["  - { resource: ../src/a.ts, title: ésrc/a.ts }"],
    },
    {
      description: "a title naming longer paths only",
      expected: [
        "  - { resource: ../src/b.ts, title: src/a.tsx or x/src/a.ts or src/a.ts.bak }",
      ],
      lines: [
        "  - { resource: ../src/a.ts, title: src/a.tsx or x/src/a.ts or src/a.ts.bak }",
      ],
    },
    {
      description: "a title with an anchor",
      expected: [
        "  - { resource: ../src/b.ts, title: &t src/a.ts }",
        "x-t: *t",
      ],
      lines: ["  - { resource: ../src/a.ts, title: &t src/a.ts }", "x-t: *t"],
    },
    {
      description: "a title an alias names",
      expected: ["  - { resource: ../src/b.ts, title: *t }"],
      lines: ["  - { resource: ../src/a.ts, title: *t }"],
    },
    {
      description: "a title that's a list",
      expected: ["  - { resource: ../src/b.ts, title: [src/a.ts] }"],
      lines: ["  - { resource: ../src/a.ts, title: [src/a.ts] }"],
    },
    {
      description: "a title that names it with an escape too",
      expected: [
        '  - { resource: ../src/b.ts, title: "src\\/a.ts or src/a.ts" }',
      ],
      lines: ['  - { resource: ../src/a.ts, title: "src\\/a.ts or src/a.ts" }'],
    },
  ])(
    "rewrites the old path in $description, or leaves it",
    ({ expected, lines }) => {
      // Given - a signed-off record whose renamed source has a title
      const anchor = lines.some((line) => line.includes("*t }"))
        ? ["x-t: &t src/a.ts"]
        : [];

      // When - pointing it at the new path
      const cited = citeRenamedSources({
        renames: RENAMES,
        text: recordOf([...STAMPS, ...anchor, "sources:", ...lines]),
      });

      // Then - the resource changed, and the title where it names the path
      expect(cited).toStrictEqual({
        isOk: true,
        text: recordOf([...STAMPS, ...anchor, "sources:", ...expected]),
      });
    }
  );

  test.each([
    {
      description: "the path and the resource that are the same",
      expected: "[{ resource: lib/b.ts#x, title: lib/b.ts#x and lib/b.ts }]",
      lines: "[{ resource: lib/a.ts#x, title: lib/a.ts#x and lib/a.ts }]",
      rename: {
        path: "lib/a.ts",
        renamedTo: "lib/b.ts",
        resource: "lib/b.ts#x",
      },
      resource: "lib/a.ts#x",
    },
    {
      description: "a file moved to the root",
      expected: "[{ resource: ../b.ts, title: b.ts or ../b.ts }]",
      lines: "[{ resource: ../src/a.ts, title: src/a.ts or ../src/a.ts }]",
      rename: { path: "src/a.ts", renamedTo: "b.ts", resource: "../b.ts" },
      resource: "../src/a.ts",
    },
    {
      description: "a file name with no folder",
      expected: "[{ resource: ../NOTICE, title: The LICENSE file }]",
      lines: "[{ resource: ../LICENSE, title: The LICENSE file }]",
      rename: { path: "LICENSE", renamedTo: "NOTICE", resource: "../NOTICE" },
      resource: "../LICENSE",
    },
  ])(
    "matches only a path with a folder in $description",
    ({ expected, lines, rename, resource }) => {
      // Given/When - a renamed source whose title names it
      const cited = citeRenamedSources({
        renames: new Map([[resource, rename]]),
        text: recordOf([`sources: ${lines}`]),
      });

      // Then - each spelling with a folder rewritten, each once
      expect(cited).toStrictEqual({
        isOk: true,
        text: recordOf([`sources: ${expected}`]),
      });
    }
  );

  test("rewrites one title when another can't be rewritten", () => {
    // Given - two renamed sources, one titled with an escaped path
    const renames = new Map([
      ...RENAMES,
      [
        "../src/c.ts",
        { path: "src/c.ts", renamedTo: "src/d.ts", resource: "../src/d.ts" },
      ],
    ]);
    const entry = (resource: string, title: string): string =>
      `  - { resource: ${resource}, title: ${title} }`;

    // When - pointing both at their new paths
    const cited = citeRenamedSources({
      renames,
      text: recordOf([
        "sources:",
        entry("../src/a.ts", '"src\\/a.ts or src/a.ts"'),
        entry("../src/c.ts", "src/c.ts for c"),
      ]),
    });

    // Then - both resources rewritten, and only the title that can be
    expect(cited).toStrictEqual({
      isOk: true,
      text: recordOf([
        "sources:",
        entry("../src/b.ts", '"src\\/a.ts or src/a.ts"'),
        entry("../src/d.ts", "src/d.ts for c"),
      ]),
    });
  });

  test("leaves a record with nothing to rename as it is", () => {
    // Given - a record citing a path that wasn't renamed
    const text = recordOf(["sources: [{ resource: ../src/c.ts }]"]);

    // When - renaming nothing
    const cited = citeRenamedSources({ renames: new Map(), text });

    // Then - the same text
    expect(cited).toStrictEqual({ isOk: true, text });
  });

  test("refuses a record with no frontmatter", () => {
    // Given/When - a body alone
    const cited = citeRenamedSources({ renames: RENAMES, text: "# A\n" });

    // Then - refused as every edit refuses it
    expect(cited).toMatchObject({ isOk: false, kind: "noFrontmatter" });
  });

  test.each([
    {
      description: "an anchor on the resource",
      lines: ["sources: [{ resource: &r ../src/a.ts }]", "x-r: *r"],
      reason:
        "the `resource` ../src/a.ts carries an anchor or isn't on one line",
    },
    {
      description: "an anchor on its entry",
      lines: ["sources: [&e { resource: ../src/a.ts }]", "x-e: *e"],
      reason:
        "the `resource` ../src/a.ts carries an anchor or isn't on one line",
    },
    {
      description: "an anchor on the list",
      lines: ["sources: &s [{ resource: ../src/a.ts }]", "x-s: *s"],
      reason:
        "the `resource` ../src/a.ts carries an anchor or isn't on one line",
    },
    {
      description: "a block scalar",
      lines: ["sources:", "  - resource: |-", "      ../src/a.ts"],
      reason:
        "the `resource` ../src/a.ts carries an anchor or isn't on one line",
    },
    {
      description: "an entry an alias names",
      lines: ["x-e: &e { resource: ../src/a.ts }", "sources: [*e]"],
      reason:
        "the `resource` ../src/a.ts isn't a value written in a `sources` entry",
    },
  ])("refuses $description", ({ lines, reason }) => {
    // Given - a record whose resource can't be renamed alone
    const text = recordOf(lines);

    // When - renaming it
    const cited = citeRenamedSources({ renames: RENAMES, text });

    // Then - refused, naming why
    expect(cited).toStrictEqual({
      isOk: false,
      kind: "unsupportedLayout",
      reason: `${reason}; cite the new path by hand`,
    });
  });

  test.each([
    {
      description: "isn't valid YAML",
      reason: "the new `resource` wouldn't be valid YAML",
      renamed: "a: b",
    },
    {
      description: "reads as something else",
      reason: "the new `resource` would be read as something else",
      renamed: "b #c",
    },
  ])("refuses a new value that $description", ({ reason, renamed }) => {
    // Given - a record citing a renamed path
    const text = recordOf(["sources:", "  - resource: ../src/a.ts"]);

    // When - writing a value plain YAML can't hold as it is
    const cited = citeRenamedSources({
      renames: new Map([
        [
          "../src/a.ts",
          { path: "src/a.ts", renamedTo: "src/b.ts", resource: renamed },
        ],
      ]),
      text,
    });

    // Then - refused
    expect(cited).toStrictEqual({
      isOk: false,
      kind: "unsupportedLayout",
      reason: `${reason}; cite the new path by hand`,
    });
  });

  test("refuses a record with too many aliases to compare", () => {
    // Given - a record whose aliases expand past the parser's limit
    const aliases = Array.from({ length: 101 }, () => "*a").join(", ");
    const text = recordOf([
      "x-a: &a [x]",
      `x-b: [${aliases}]`,
      "sources: [{ resource: ../src/a.ts }]",
    ]);

    // When - renaming its resource
    const cited = citeRenamedSources({ renames: RENAMES, text });

    // Then - refused, since what it means can't be read
    expect(cited).toStrictEqual({
      isOk: false,
      kind: "unsupportedLayout",
      reason:
        "the frontmatter has too many aliases to check the edit; cite the new path by hand",
    });
  });
});
