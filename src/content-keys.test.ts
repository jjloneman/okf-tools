import { describe, expect, test } from "vitest";

import { record } from "#test/records";

import { type CheckedFile, readCheckedFile } from "./check-file.ts";
import { type ContentMoves, listChangedKeys } from "./content-keys.ts";

/** A change that counts, and the key it counts under. */
type CountedRow = {
  /** The key. @example "title" */
  key: string;
} & Row;

/** One change to a record's frontmatter, and the keys it counts for. */
type Row = {
  /** The lines after `type`. @example `["title: B"]` */
  after: readonly string[];

  /** The lines before. @example `["title: A"]` */
  before: readonly string[];

  /** What the row shows. @example "a title" */
  description: string;
};

/** A permalink to a file at a commit, up to the commit. */
const BLOB = "https://github.com/o/r/blob";

/** A commit's full hash. */
const OLD_SHA = "1".repeat(40);

/** Another commit's full hash. */
const NEW_SHA = "2".repeat(40);

/** `src/old.ts` was renamed, and `src/a.ts` split into `b.ts` and `c.ts`. */
const MOVES: ContentMoves = {
  heldPaths: new Set(),
  isBaseRootRelative: false,
  isIncomplete: false,
  isRootRelative: false,
  listRenames: (filePath) =>
    ({ "kb/sub/b.md": ["kb/b.md"], "src/new.ts": ["src/old.ts"] })[filePath] ??
    [],
  listSplits: (filePath) =>
    ["src/b.ts", "src/c.ts"].includes(filePath) ? ["src/a.ts"] : [],
};

/** List the keys that changed between two versions of `kb/a.md`. */
function compare(params: {
  /** The lines after `type`. @example `["title: B"]` */
  after: readonly string[];

  /** The lines before. @example `["title: A"]` */
  before: readonly string[];

  /** Where the files went. @example `MOVES` */
  moves?: ContentMoves;
}): string[] | undefined {
  const { after, before, moves = MOVES } = params;

  return listChangedKeys({
    after: read({ lines: after }),
    before: read({ lines: before }),
    moves,
  });
}

/** Read a record with some lines after its `type`. */
function read(params: {
  /** Its bundle. @example "kb" */
  bundleDir?: string;

  /** Its path. @example "kb/a.md" */
  filePath?: string;

  /** The lines. @example `["title: A"]` */
  lines: readonly string[];
}): CheckedFile {
  const { bundleDir = "kb", filePath = "kb/a.md", lines } = params;

  return readCheckedFile({
    bundleDir,
    doesExist: () => true,
    filePath,
    text: record(["type: Decision", ...lines]),
  });
}

/** Write a `sources` list of one entry. @param entry - Its fields. */
function source(entry: string): string[] {
  return ["sources:", `  - { ${entry} }`];
}

describe("listChangedKeys", () => {
  test.each([
    { key: "attester", value: "human:a" },
    { key: "computation", value: "./run.sql" },
    { key: "description", value: "One sentence." },
    { key: "executor", value: "./run.sh" },
    { key: "parameters", value: "{ day: 1 }" },
    { key: "resource", value: "https://example.com/a" },
    { key: "runtime", value: "sql" },
    { key: "sources", value: "[{ id: a, resource: ../src/a.ts }]" },
    { key: "superseded_by", value: "./b.md" },
    { key: "title", value: "A" },
    { key: "usage_window", value: "P30D" },
    { key: "x-acme-owner", value: "ada" },
  ])("counts $key added, removed or changed", ({ key, value }) => {
    // Given - a record with the key, one without it, and one that changed it
    const held = [`${key}: ${value}`];
    const changed = [`${key}: other`];

    // When/Then - each change names the key
    expect(compare({ after: held, before: [] })).toStrictEqual([key]);
    expect(compare({ after: [], before: held })).toStrictEqual([key]);
    expect(compare({ after: changed, before: held })).toStrictEqual([key]);
  });

  test("counts a changed type, and sorts the keys it names", () => {
    // When - the type and the title change
    const keys = listChangedKeys({
      after: readCheckedFile({
        bundleDir: "kb",
        doesExist: () => true,
        filePath: "kb/a.md",
        text: record(["type: Guide", "title: B"]),
      }),
      before: read({ lines: ["title: A"] }),
    });

    // Then - both, in order
    expect(keys).toStrictEqual(["title", "type"]);
  });

  test.each([
    { after: "tags: [a, b]", before: "tags: [a]" },
    {
      after: "generated: { by: b/1, at: 2026-10-02T00:00:00Z }",
      before: "generated: { by: a/1, at: 2026-10-01T00:00:00Z }",
    },
    { after: "verified: [{ by: human:a, at: 2026-10-01 }]", before: "x: ~" },
    { after: "x-okf-restamp-reason: merged", before: "x: ~" },
    { after: "stale_after: 2027-01-01", before: "stale_after: 2026-12-01" },
    { after: "status: draft", before: "status: stable" },
    { after: "status: stable", before: "x: ~" },
    { after: "x: ~", before: "status: draft" },
  ])("passes $before to $after", ({ after, before }) => {
    // When/Then - the key says nothing of the record's content
    expect(compare({ after: [after], before: [before] })).toStrictEqual([]);
  });

  test.each([
    { after: "status: deprecated", before: "status: stable" },
    { after: "status: stable", before: "status: deprecated" },
    { after: "x: ~", before: "status: deprecated" },
  ])("counts $before to $after", ({ after, before }) => {
    // When/Then - a deprecation is content
    expect(compare({ after: [after], before: [before] })).toStrictEqual([
      "status",
    ]);
  });

  test.each<Row>([
    {
      after: ["title: 'A'", "description: >-", "  One", "  line."],
      before: ['title: "A"', "description: One line."],
      description: "quoting and layout",
    },
    {
      after: ["description: D", "title: A"],
      before: ["title: A", "description: D"],
      description: "the order of the keys",
    },
    {
      after: ["parameters: { b: 2, a: 1 }"],
      before: ["parameters:", "  a: 1", "  b: 2"],
      description: "a mapping's layout and order",
    },
    {
      after: ["description: ~", 'title: ""', "resource:", "sources: []"],
      before: [],
      description: "a null or empty value for none",
    },
    {
      after: ["x-a: &a One", "x-b: *a"],
      before: ["x-a: One", "x-b: One"],
      description: "an alias for its value",
    },
    {
      after: ["superseded_by: ./c.md"],
      before: ["superseded_by: /c.md"],
      description: "a path written another way",
    },
    {
      after: ["superseded_by: c%20d.md"],
      before: ["superseded_by: c d.md"],
      description: "a path encoded",
    },
    {
      after: ["superseded_by: sub/b.md"],
      before: ["superseded_by: b.md"],
      description: "a path to a record that moved",
    },
    {
      after: ["sources:", "  - { id: b }", "  - { id: a }"],
      before: ["sources:", "  - { id: a }", "  - { id: b }"],
      description: "the order of the sources",
    },
    {
      after: ["sources: { id: a, resource: ../src/a.ts }"],
      before: source("id: a, resource: ../src/a.ts"),
      description: "a bare source for a list of one",
    },
    {
      after: source("id: a, resource: ../src/new.ts"),
      before: source("id: a, resource: ../src/old.ts"),
      description: "a source that follows a renamed file",
    },
    {
      after: source('id: a, resource: ../src/new.ts, title: "src/new.ts, x"'),
      before: source('id: a, resource: ../src/old.ts, title: "src/old.ts, x"'),
      description: "a followed source whose title names its path",
    },
    {
      after: source("id: b, resource: ../src/b.ts, title: B"),
      before: source("id: a, resource: ../src/a.ts, title: A"),
      description: "a source that follows a split",
    },
    {
      after: [
        "sources:",
        "  - { id: a, resource: ../src/a.ts }",
        "  - { id: b, resource: ../src/b.ts }",
        "  - { id: c, resource: ../src/c.ts }",
      ],
      before: source("id: a, resource: ../src/a.ts"),
      description: "a source added for each module of a split",
    },
    {
      after: source(`id: a, resource: "${BLOB}/${NEW_SHA}/SPEC.md#L1"`),
      before: source(`id: a, resource: "${BLOB}/${OLD_SHA}/SPEC.md#L1"`),
      description: "a permalink re-pinned to another commit",
    },
  ])("passes $description", ({ after, before }) => {
    // When/Then - the record says the same
    expect(compare({ after, before })).toStrictEqual([]);
  });

  test.each<CountedRow>([
    {
      after: ['x-size: "31"'],
      before: ["x-size: 31"],
      description: "a number that becomes text",
      key: "x-size",
    },
    {
      after: ["x-list: [b, a]"],
      before: ["x-list: [a, b]"],
      description: "the order of a list that isn't sources",
      key: "x-list",
    },
    {
      after: ["x-list: [a]"],
      before: ["x-list: [a, b]"],
      description: "a shorter list",
      key: "x-list",
    },
    {
      after: ["superseded_by: b.md#two"],
      before: ["superseded_by: b.md#one"],
      description: "a path's anchor",
      key: "superseded_by",
    },
    {
      after: ["superseded_by: c.md"],
      before: ["superseded_by: b.md"],
      description: "a path to another record",
      key: "superseded_by",
    },
    {
      after: ["superseded_by: src/new.ts"],
      before: ["superseded_by: /../src/old.ts"],
      description: "a bare path, read from its own folder alone",
      key: "superseded_by",
    },
    {
      after: ["x-path: ../src/new.ts"],
      before: ["x-path: ../src/old.ts"],
      description: "a renamed path in a key that holds none",
      key: "x-path",
    },
    {
      after: source("id: a, resource: ../src/a.ts, usage_count: 4"),
      before: source("id: a, resource: ../src/a.ts, usage_count: 3"),
      description: "a source's count",
      key: "sources",
    },
    {
      after: source("id: a, resource: ../src/a.ts"),
      before: [
        "sources:",
        "  - { id: a, resource: ../src/a.ts }",
        "  - { id: a, resource: ../src/a.ts }",
      ],
      description: "a source cited twice, once taken out",
      key: "sources",
    },
    {
      after: source("id: a, resource: ../src/new.ts, title: Other"),
      before: source("id: a, resource: ../src/old.ts, title: src/old.ts"),
      description: "a followed source whose title was rewritten",
      key: "sources",
    },
    {
      after: source("id: a, resource: ../src/new.ts"),
      before: source("id: a, resource: ../src/old.ts, title: src/old.ts"),
      description: "a followed source whose title was taken out",
      key: "sources",
    },
    {
      after: source("id: b, resource: ../src/new.ts"),
      before: source("id: a, resource: ../src/old.ts"),
      description: "a followed rename whose id changed",
      key: "sources",
    },
    {
      after: source('id: a, resource: "../src/new.ts#L2"'),
      before: source('id: a, resource: "../src/old.ts#L1"'),
      description: "a followed rename whose anchor changed",
      key: "sources",
    },
    {
      after: source("id: a, resource: ../src/x.ts"),
      before: source("id: a, resource: ../src/old.ts"),
      description: "a source pointed at an unrelated file",
      key: "sources",
    },
    {
      after: source("id: b, resource: ../src/b.ts, usage_count: 1"),
      before: source("id: a, resource: ../src/a.ts"),
      description: "a split source with another field changed",
      key: "sources",
    },
    {
      after: [
        "sources:",
        "  - { id: b, resource: ../src/b.ts }",
        "  - { id: x, resource: ../src/x.ts }",
      ],
      before: source("id: a, resource: ../src/a.ts"),
      description: "a source added beside a split's",
      key: "sources",
    },
    {
      after: source("id: b, resource: ../src/b.ts"),
      before: [
        "sources:",
        "  - { id: a, resource: ../src/a.ts }",
        "  - { id: x, resource: ../src/x.ts }",
      ],
      description: "a source taken out beside a split's",
      key: "sources",
    },
    {
      after: source(`id: a, resource: "${BLOB}/${NEW_SHA}/OTHER.md"`),
      before: source(`id: a, resource: "${BLOB}/${OLD_SHA}/SPEC.md"`),
      description: "a permalink to another file",
      key: "sources",
    },
    {
      after: source(
        `id: a, resource: "https://github.com/o/s/blob/${NEW_SHA}/SPEC.md"`
      ),
      before: source(`id: a, resource: "${BLOB}/${OLD_SHA}/SPEC.md"`),
      description: "a permalink to another repo",
      key: "sources",
    },
    {
      after: source(`id: a, resource: "${BLOB}/${NEW_SHA}/SPEC.md", title: B`),
      before: source(`id: a, resource: "${BLOB}/${OLD_SHA}/SPEC.md", title: A`),
      description: "a re-pinned source whose title changed",
      key: "sources",
    },
    {
      after: source(`id: a, resource: "${BLOB}/main/SPEC.md"`),
      before: source(`id: a, resource: "${BLOB}/${OLD_SHA}/SPEC.md"`),
      description: "a permalink unpinned to a branch",
      key: "sources",
    },
    {
      after: [`resource: ${BLOB}/${NEW_SHA}/SPEC.md`],
      before: [`resource: ${BLOB}/${OLD_SHA}/SPEC.md`],
      description: "a re-pinned permalink outside sources",
      key: "resource",
    },
    {
      after: ["sources: [a]"],
      before: source("id: a"),
      description: "a source that's no mapping",
      key: "sources",
    },
    {
      after: ["x-size: 0x1F"],
      before: ["x-size: 31"],
      description: "a number written another way, as okf-tools keeps its text",
      key: "x-size",
    },
  ])("counts $description", ({ after, before, key }) => {
    // When/Then - the key is named
    expect(compare({ after, before })).toStrictEqual([key]);
  });

  test("reads each version's paths from its own folder and bundle", () => {
    // Given - a record moved a folder deeper, and one between bundles
    const before = read({
      lines: ["superseded_by: /b.md", ...source("resource: ../src/a.ts")],
    });
    const deeper = read({
      filePath: "kb/sub/a.md",
      lines: ["superseded_by: ../b.md", ...source("resource: ../../src/a.ts")],
    });
    const elsewhere = read({
      bundleDir: "docs",
      filePath: "docs/a.md",
      lines: ["superseded_by: ../kb/b.md", ...source("resource: ../src/a.ts")],
    });

    // When/Then - the same files, so nothing changed
    expect(listChangedKeys({ after: deeper, before })).toStrictEqual([]);
    expect(listChangedKeys({ after: elsewhere, before })).toStrictEqual([]);

    // And - text left as it was names another file from its new bundle
    expect(
      listChangedKeys({
        after: read({
          bundleDir: "docs",
          filePath: "docs/a.md",
          lines: ["superseded_by: /b.md"],
        }),
        before: read({ lines: ["superseded_by: /b.md"] }),
      })
    ).toStrictEqual(["superseded_by"]);
  });

  test.each([
    {
      description: "its root in a v0.2 bundle",
      expected: [],
      heldPaths: ["kb/b.md"],
      isBaseRootRelative: true,
    },
    {
      description: "its own folder in a v0.2 bundle, when a file is there",
      expected: ["superseded_by"],
      heldPaths: ["kb/b.md", "kb/sub/b.md"],
      isBaseRootRelative: true,
    },
    {
      description: "its own folder alone in a v0.3 bundle",
      expected: ["superseded_by"],
      heldPaths: ["kb/b.md"],
      isBaseRootRelative: false,
    },
  ])(
    "reads a bare path from $description",
    ({ expected, heldPaths, isBaseRootRelative }) => {
      // Given - a record whose bare path named one at its bundle's root
      const params = {
        after: read({
          filePath: "kb/sub/a.md",
          lines: ["superseded_by: ../b.md"],
        }),
        before: read({
          filePath: "kb/sub/a.md",
          lines: ["superseded_by: b.md"],
        }),
      };

      // When - it's rewritten as okf migrate does
      const keys = listChangedKeys({
        ...params,
        moves: {
          ...MOVES,
          heldPaths: new Set(heldPaths),
          isBaseRootRelative,
        },
      });

      // Then - the same file only where the bundle read it so
      expect(keys).toStrictEqual(expected);
    }
  );

  test("passes unclear frontmatter that changed only its line breaks", () => {
    // Given - a record two parsers read differently, checked out with CRLF
    const before = read({ lines: ["1: a", '"1": b'] });
    const after = { ...before, text: before.text.replaceAll("\n", "\r\n") };

    // When/Then - the same text either way round
    expect(listChangedKeys({ after, before })).toStrictEqual([]);
    expect(listChangedKeys({ after: before, before: after })).toStrictEqual([]);
  });

  test("can't compare frontmatter that isn't clear, unless its text is the same", () => {
    // Given - a record two parsers read differently, and one that's broken
    const unclear = read({ lines: ["1: a", '"1": b'] });
    const moved = read({ filePath: "kb/b.md", lines: ["1: a", '"1": b'] });
    const clear = read({ lines: ["title: A"] });

    // When/Then - neither direction can be compared, but a moved copy can
    expect(listChangedKeys({ after: unclear, before: clear })).toBeUndefined();
    expect(listChangedKeys({ after: clear, before: unclear })).toBeUndefined();

    expect(listChangedKeys({ after: moved, before: unclear })).toStrictEqual(
      []
    );
  });
});
