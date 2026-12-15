import { describe, expect, test } from "vitest";

import { record } from "#test/records";

import { readCheckedFile, type UnseenCommits } from "./check-file.ts";
import {
  citeRenamedFootnotes,
  type FootnoteVersion,
  isFootnoteFollow,
} from "./footnote-follow.ts";
import { type ParsedFile, readParsed } from "./spec-readers.ts";

/** A row's sources, each `id` with the module in `src/` it cites. */
type Cited = Readonly<Record<string, string>>;

/** One body edit, with the sources before and after it. */
type Row = {
  /** The body after the edit. @example `"One.[^b]\n"` */
  after: string;

  /** The body before it. @example `"One.[^a]\n"` */
  before: string;

  /** What the row shows. @example "a moved label" */
  description: string;

  /** The sources after it. @example `{ b: "b" }` */
  now: Cited;

  /** The sources before it. @example `{ a: "a" }` */
  was: Cited;
};

/**
 * Where the code went: `src/a.ts` split into `src/b.ts` and `src/c.ts`, and
 * `src/old.ts` was renamed to `src/new.ts`.
 */
const COMMITS: UnseenCommits = {
  hasUncommittedStamp: false,
  importOnlyPaths: new Set(),
  importOnlyRenames: new Set(),
  lastSeen: undefined,
  renamedPaths: new Map([["src/old.ts", "src/new.ts"]]),
  restamps: [],
  splitOrigins: new Map([
    ["src/b.ts", ["src/a.ts"]],
    ["src/c.ts", ["src/a.ts"]],
  ]),
  splitPaths: new Set(["src/b.ts", "src/c.ts"]),
  splitTargets: new Map(),
  unseen: new Set(),
};

/** Say whether a row's edit only follows its sources. @param row - It. */
function judge({ after, before, now, was }: Row): boolean {
  return isFootnoteFollow({
    after: version({ body: after, cited: now }),
    before: version({ body: before, cited: was }),
    commits: COMMITS,
  });
}

/** Parse a record's frontmatter. @param lines - Its lines. */
function parse(lines: readonly string[]): ParsedFile {
  const parsed = readParsed(
    readCheckedFile({
      bundleDir: "kb",
      doesExist: () => true,
      filePath: "kb/a.md",
      text: record(["type: Decision", ...lines]),
    })
  );

  if (parsed === undefined) {
    throw new Error("the fabricated frontmatter doesn't parse");
  }

  return parsed;
}

/** Build a version of a record. */
function version(params: {
  /** Its body. @example `"One.[^a]\n"` */
  body: string;

  /** Its sources. @example `{ a: "a" }` */
  cited: Cited;
}): FootnoteVersion {
  const { body, cited } = params;

  return {
    body,
    parsed: parse([
      "sources:",
      ...Object.entries(cited).map(
        ([id, name]) => `  - { id: ${id}, resource: ../src/${name}.ts }`
      ),
    ]),
  };
}

describe("isFootnoteFollow", () => {
  test.each<Row>([
    {
      after: "One.[^b]\n\n[^b]: `src/b.ts`, counting.\n",
      before: "One.[^a]\n\n[^a]: `src/a.ts`, counting.\n",
      description: "a label and its definition",
      now: { b: "b" },
      was: { a: "a" },
    },
    {
      after: "One.[^b] Two.[^b]\n",
      before: "One.[^a] Two.[^a]\n",
      description: "a label every claim that shared it moved from",
      now: { a: "a", b: "b" },
      was: { a: "a" },
    },
    {
      after: "One.[^new]\n\n[^x]: X.\n\n[^new]: ../src/new.ts\n",
      before: "One.[^old]\n\n[^old]: ../src/old.ts\n\n[^x]: X.\n",
      description: "a renamed file's label, its definition in another place",
      now: { new: "new" },
      was: { old: "old" },
    },
    {
      after: "One.[^a]\n\n[^a]: src/new.ts, in full at [it](../src/new.ts).\n",
      before: "One.[^a]\n\n[^a]: src/old.ts, in full at [it](../src/old.ts).\n",
      description: "a definition whose entry kept its id",
      now: { a: "new" },
      was: { a: "old" },
    },
    {
      after: "One.[^a]\n\n[^a]: src/new.ts\n",
      before: "One.[^a]\n\n[^a]: src/old.ts\n",
      description: "a definition whose entry was repaired before it",
      now: { a: "new" },
      was: { a: "new" },
    },
    {
      after: "One.[^b] Two.[^b]\n\n[^b]: src/b.ts\n",
      before: "One.[^a] Two.[^b]\n\n[^a]: src/a.ts\n\n[^b]: src/b.ts\n",
      description: "a label to one already used",
      now: { b: "b" },
      was: { a: "a", b: "b" },
    },
    {
      after: "One.[^b]\n\n[^a]: src/a.ts\n",
      before: "One.[^a]\n\n[^a]: src/a.ts\n",
      description: "a label alone, its old definition left",
      now: { a: "a", b: "b" },
      was: { a: "a" },
    },
    {
      // A known limit: T007 can't tell which module of a split a claim names.
      after: "One, which `c.ts` holds.[^b]\n",
      before: "One, which `c.ts` holds.[^a]\n",
      description: "a label to another module of the same split",
      now: { b: "b", c: "c" },
      was: { a: "a" },
    },
  ])("follows $description", (row) => {
    // Given - a split or a rename, and a footnote edit it explains

    // When - the two bodies are compared
    const isFollowing = judge(row);

    // Then - the edit is link repair
    expect(isFollowing).toBe(true);
  });

  test.each<Row>([
    {
      after: "One.[^x]\n",
      before: "One.[^a]\n",
      description: "a label moved to an unrelated source",
      now: { a: "a", x: "x" },
      was: { a: "a" },
    },
    {
      after: "One more.[^b]\n",
      before: "One.[^a]\n",
      description: "a claim whose words change with its label",
      now: { b: "b" },
      was: { a: "a" },
    },
    {
      after: "One.[^a]\n\n[^a]: src/a.ts, reworded.\n",
      before: "One.[^a]\n\n[^a]: src/a.ts, counting.\n",
      description: "a definition that keeps its path and changes its text",
      now: { a: "a" },
      was: { a: "a" },
    },
    {
      after: "One.[^a]\n\n[^a]: src/new.ts, reworded.\n",
      before: "One.[^a]\n\n[^a]: src/old.ts, counting.\n",
      description: "a definition whose text changes with its path",
      now: { a: "new" },
      was: { a: "old" },
    },
    {
      after: "One.[^b]\n\n[^b]: src/b.ts, reworded.\n",
      before: "One.[^a]\n\n[^a]: src/a.ts, counting.\n",
      description: "a new definition with other words than the old",
      now: { b: "b" },
      was: { a: "a" },
    },
    {
      after: "One.[^b]\n\n[^b]: src/b.ts\n",
      before: "One.[^a]\n",
      description: "a new definition the old label had none of",
      now: { b: "b" },
      was: { a: "a" },
    },
    {
      after: "One.[^b]\n",
      before: "One.[^a]\n\n[^a]: src/a.ts, counting.\n",
      description: "a definition dropped with none in its place",
      now: { b: "b" },
      was: { a: "a" },
    },
    {
      after: "One.[^b] Two.[^b]\n\n[^b]: src/b.ts\n",
      before:
        "One.[^a] Two.[^b]\n\n[^a]: src/a.ts, run once.\n\n[^b]: src/b.ts\n",
      description: "a definition dropped for one that lacks its words",
      now: { b: "b" },
      was: { a: "a", b: "b" },
    },
    {
      after: "One.[^b] Two.[^b]\n\n[^b]: src/b.ts\n",
      before:
        "One.[^a] Two.[^x]\n\n[^a]: src/a.ts\n\n[^x]: src/a.ts, run once.\n",
      description: "two labels merged when only one's definition is kept",
      now: { b: "b" },
      was: { a: "a", x: "a" },
    },
    {
      after: "One.[^b] Two.[^a]\n",
      before: "One.[^a] Two.[^a]\n",
      description: "a label two claims share when one claim moves",
      now: { a: "a", b: "b" },
      was: { a: "a" },
    },
    {
      after: "One.[^a][^b]\n",
      before: "One.[^a]\n",
      description: "a label added beside another",
      now: { a: "a", b: "b" },
      was: { a: "a" },
    },
    {
      after: "One.\n",
      before: "One.[^a]\n",
      description: "a label taken out",
      now: { a: "a" },
      was: { a: "a" },
    },
    {
      after: "One.[^b]\n",
      before: "One.[^a]\n",
      description: "a label with no entry of its own",
      now: {},
      was: { a: "a" },
    },
    {
      after: "One.[^b]\n",
      before: "One.[^a]\n",
      description: "a label that had no entry",
      now: { b: "b" },
      was: {},
    },
    {
      after: "One.[^a]\n\n[^a]: src/x.ts\n",
      before: "One.[^a]\n\n[^a]: src/a.ts\n",
      description: "a definition whose entry was pointed at another file",
      now: { a: "x" },
      was: { a: "a" },
    },
    {
      after: "One.[^a]\n\n[^a]: src/b.ts\n",
      before: "One.[^a]\n\n[^a]: src/a.ts\n",
      description: "a definition whose label joins no entry",
      now: {},
      was: {},
    },
    {
      after: "One.[^a]\n",
      before: "One.[^b]\n",
      description: "a label moved back against the split",
      now: { a: "a" },
      was: { b: "b" },
    },
    {
      after: "One.[^b]\n\n[^b]: src/b.ts\n\n    More.\n",
      before: "One.[^a]\n\n[^a]: src/a.ts\n\n    More.\n",
      description: "a moved definition that a later paragraph continues",
      now: { b: "b" },
      was: { a: "a" },
    },
    {
      after: "One.[^b]\n\n[^b]: src/b.ts\n[^b]: src/b.ts\n",
      before: "One.[^a]\n\n[^a]: src/a.ts\n[^a]: src/a.ts\n",
      description: "a label defined twice",
      now: { b: "b" },
      was: { a: "a" },
    },
    {
      after: "One.[^a]\n\n[^x]: X.\n\n[^a]: src/new.ts\n",
      before: "One.[^a]\n\n[^a]: src/old.ts\n\n[^x]: X.\n",
      description: "a kept definition that moves past another",
      now: { a: "new" },
      was: { a: "old" },
    },
  ])("counts $description", (row) => {
    // Given - a split and a rename, and an edit neither explains

    // When - the two bodies are compared
    const isFollowing = judge(row);

    // Then - the edit still counts as a change
    expect(isFollowing).toBe(false);
  });

  test("follows no label two entries share", () => {
    // Given - an id the record now gives two entries
    const after = {
      body: "One.[^b]\n",
      parsed: parse([
        "sources:",
        "  - { id: b, resource: ../src/b.ts }",
        "  - { id: b, resource: https://example.com/b }",
      ]),
    };
    const before = version({ body: "One.[^a]\n", cited: { a: "a" } });

    // When - a claim's label moves to it
    const isFollowing = isFootnoteFollow({ after, before, commits: COMMITS });

    // Then - nothing says which entry it joins, so it counts
    expect(isFollowing).toBe(false);
  });
});

describe("citeRenamedFootnotes", () => {
  test.each([
    {
      body: "Read `src/old.ts`.[^a]\n\n[^a]: `src/old.ts`, at ../src/old.ts.\n",
      description: "wherever its definition names it whole",
      expected:
        "Read `src/old.ts`.[^a]\n\n[^a]: `src/new.ts`, at ../src/new.ts.\n",
    },
    {
      body: "One.[^a]\n\n[^a]: src/old.tsx and lib/src/old.ts\n",
      description: "but not inside a longer path",
      expected: "One.[^a]\n\n[^a]: src/old.tsx and lib/src/old.ts\n",
    },
    {
      body: "One.[^a]\n\n[^a]: src/old.ts\n[^a]: src/old.ts\n",
      description: "but not for a label defined twice",
      expected: "One.[^a]\n\n[^a]: src/old.ts\n[^a]: src/old.ts\n",
    },
    {
      body: "One.[^x][^z]\n\n[^x]: src/old.ts\n[^z]: src/old.ts\n",
      description: "but not for another source's, or one with no entry",
      expected: "One.[^x][^z]\n\n[^x]: src/old.ts\n[^z]: src/old.ts\n",
    },
  ])("rewrites a renamed path $description", ({ body, expected }) => {
    // Given - a record whose entry `a` cites a renamed file
    const { parsed } = version({ body, cited: { a: "old", x: "x" } });

    // When - its footnotes are cited where the file is now
    const text = citeRenamedFootnotes({
      parsed,
      renames: new Map([
        [
          "../src/old.ts",
          {
            path: "src/old.ts",
            renamedTo: "src/new.ts",
            resource: "../src/new.ts",
          },
        ],
      ]),
      text: `---\ntype: Decision\n---\n${body}`,
    });

    // Then - only that definition's path changed
    expect(text).toBe(`---\ntype: Decision\n---\n${expected}`);
  });
});
