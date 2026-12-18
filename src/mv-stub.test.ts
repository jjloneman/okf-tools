import { describe, expect, test } from "vitest";

import { MOVE_FROM } from "#test/records";
import { record, useTestRepo } from "#test/repo";

import { planStub, readStubTarget, toStubRecord } from "./mv-stub.ts";
import { readPackageVersion } from "./version.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** The time each stub is stamped with. */
const AT = "2026-12-15T06:00:00Z";

/** The producer each stub names. */
const BY = `okf-tools/${readPackageVersion()}`;

/** Plan the stub of `MOVE_FROM`, moved to `to`. */
function plan(params: {
  /** The record's title, none by default. @example "A" */
  title?: string;

  /** Where the record moves. @example "docs/decisions/c.md" */
  to?: string;

  /** The record's type. @example "Decision" */
  type?: string;
}): ReturnType<typeof planStub> {
  const { title, to = "docs/decisions/c.md", type = "Decision" } = params;

  return planStub({
    at: AT,
    bundleDir: "docs/decisions",
    from: MOVE_FROM,
    repoRoot: repo.root,
    style: undefined,
    summary: { title, type },
    to,
  });
}

/** A stub's whole text, by the lines that differ. */
function stub(params: {
  /** The `superseded_by` line. @example "superseded_by: /c.md" */
  target?: string;

  /** The `title` line, if any. @example 'title: "A (moved)"' */
  title?: string;

  /** The `type` line. @example "type: Decision" */
  type?: string;
}): string {
  const {
    target = "superseded_by: /c.md",
    title,
    type = "type: Decision",
  } = params;

  return [
    "---",
    type,
    ...(title === undefined ? [] : [title]),
    'description: "Moved; superseded_by names where it is now."',
    "status: deprecated",
    target,
    `generated: { by: "${BY}", at: "${AT}" }`,
    "---",
    "",
  ].join("\n");
}

describe("planStub", () => {
  test.each([
    {
      description: "a record with a title",
      expected: stub({ title: 'title: "A (moved)"' }),
      params: { title: "A" },
    },
    {
      description: "a record with no title",
      expected: stub({}),
      params: {},
    },
    {
      description: "a title YAML would misread bare",
      expected: stub({ title: `title: 'Why: "a" [b] # c (moved)'` }),
      params: { title: 'Why: "a" [b] # c' },
    },
    {
      description: "a type YAML would misread bare",
      expected: stub({ type: 'type: "no"' }),
      params: { type: "no" },
    },
    {
      description: "an Attested Computation, as a type that needs no runtime",
      expected: stub({ type: "type: Reference" }),
      params: { type: "Attested Computation" },
    },
    {
      description: "a record moved into a subfolder",
      expected: stub({ target: "superseded_by: /sub/a.md" }),
      params: { to: "docs/decisions/sub/a.md" },
    },
    {
      description: "a path with a space and parentheses",
      expected: stub({ target: "superseded_by: /a%20b%20%28c%29.md" }),
      params: { to: "docs/decisions/a b (c).md" },
    },
  ])("writes the stub for $description", ({ expected, params }) => {
    // When/Then - its whole text, as it will be on disk
    expect(plan(params)).toStrictEqual({ isOk: true, text: expected });
  });

  test.each([
    { description: "the folder", pattern: "docs/decisions/\n" },
    { description: "the file", pattern: "a.md\n" },
  ])(
    "refuses a tracked record when git ignores $description",
    ({ pattern }) => {
      // Given - a record added before a rule that ignores its path
      repo.write(MOVE_FROM, record(["type: Decision"]));
      repo.commitAll("add the record");
      repo.write(".gitignore", pattern);

      // When/Then - no stub, since git wouldn't add it
      expect(plan({})).toMatchObject({
        isOk: false,
        reason:
          "git ignores docs/decisions/a.md, so a clone would never get a stub there; run okf mv without --stub.",
      });
    }
  );
});

describe("readStubTarget", () => {
  test.each([
    { description: "a stub", expected: "/c.md", text: stub({}) },
    {
      description: "a stub with CRLF line breaks and blank lines after it",
      expected: "/c.md",
      text: `${stub({})}\n\n`.replaceAll("\n", "\r\n"),
    },
    {
      description: "a retired record with a body",
      expected: undefined,
      text: `${stub({})}\nWhy it was retired.\n`,
    },
    {
      description: "a retired record with no replacement",
      expected: undefined,
      text: "---\ntype: Decision\nstatus: deprecated\n---\n",
    },
    {
      description: "a draft that names a replacement",
      expected: undefined,
      text: stub({}).replace("status: deprecated", "status: draft"),
    },
    {
      description: "a file with no frontmatter",
      expected: undefined,
      text: "",
    },
  ])("reads $description", ({ expected, text }) => {
    // When/Then - where it says the record went, if it's a stub
    expect(readStubTarget(text)).toBe(expected);
  });
});

describe("toStubRecord", () => {
  test.each([
    { expected: "A (moved)", title: "A" },
    { expected: undefined, title: undefined },
  ])("lists a stub titled $expected", ({ expected, title }) => {
    // When/Then - the line's fields, as the stub's own text has them
    expect(toStubRecord({ from: MOVE_FROM, title })).toStrictEqual({
      description: "Moved; superseded_by names where it is now.",
      path: MOVE_FROM,
      tags: [],
      title: expected,
    });
  });
});
