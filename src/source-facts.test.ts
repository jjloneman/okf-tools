import { describe, expect, test } from "vitest";

import { record } from "#test/repo";

import { readCheckedFile } from "./check-file.ts";
import {
  buildSourceChangeFacts,
  isReviewFinding,
  readSourceChangeFacts,
} from "./source-facts.ts";
import { type ParsedFile, readParsed } from "./spec-readers.ts";

/** A fabricated commit that changed a cited file. */
const COMMIT = "a".repeat(40);

/** A record's `generated`, before every sign-off below. */
const GENERATED =
  "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }";

/** Parse `kb/notes/a.md` with the given frontmatter lines. */
function parse(lines: readonly string[]): ParsedFile {
  const parsed = readParsed(
    readCheckedFile({
      bundleDir: "kb",
      doesExist: () => true,
      filePath: "kb/notes/a.md",
      text: record(["type: Decision", GENERATED, ...lines]),
    })
  );

  if (parsed === undefined) {
    throw new Error("the fixture didn't parse");
  }

  return parsed;
}

describe("buildSourceChangeFacts", () => {
  test("names the latest current sign-off of a signed-off record", () => {
    // Given - a stable record signed off twice since it was written
    const parsed = parse([
      "status: stable",
      "verified:",
      "  - { by: human:ann, at: 2026-10-03T00:00:00Z }",
      "  - { by: human:jj, at: 2026-10-02T00:00:00Z }",
    ]);

    // When - building the facts
    const facts = buildSourceChangeFacts({ commit: COMMIT, parsed });

    // Then - the commit, and the newer sign-off
    expect(facts).toStrictEqual({
      commit: COMMIT,
      signedOffAt: "2026-10-03T00:00:00Z",
      signedOffBy: "human:ann",
    });
  });

  test("names the display name the latest sign-off holds", () => {
    // Given - a stable record whose newer event holds a name, the older none
    const parsed = parse([
      "status: stable",
      "verified:",
      '  - { by: human:jj, at: 2026-10-03T00:00:00Z, x-okf-display-name: "Ada Lovelace" }',
      "  - { by: human:ann, at: 2026-10-02T00:00:00Z }",
    ]);

    // When - building the facts
    const facts = buildSourceChangeFacts({ commit: COMMIT, parsed });

    // Then - the name beside the actor
    expect(facts).toStrictEqual({
      commit: COMMIT,
      signedOffAt: "2026-10-03T00:00:00Z",
      signedOffBy: "human:jj",
      signedOffByDisplayName: "Ada Lovelace",
    });
  });

  test.each([
    {
      description: "a draft, even one signed off",
      lines: [
        "status: draft",
        "verified: { by: human:jj, at: 2026-10-02T00:00:00Z }",
      ],
    },
    { description: "a record never signed off", lines: ["status: stable"] },
  ])("names no sign-off for $description", ({ lines }) => {
    // When - building the facts
    const facts = buildSourceChangeFacts({
      commit: COMMIT,
      parsed: parse(lines),
    });

    // Then - the commit alone
    expect(facts).toStrictEqual({ commit: COMMIT });
  });
});

describe("isReviewFinding", () => {
  test.each([
    { description: "a draft's T001", finding: { code: "T001" }, isKept: true },
    {
      description: "a T007 for a committed change",
      finding: { code: "T007", sourceChange: { commit: COMMIT } },
      isKept: true,
    },
    {
      description: "a T007 for an uncommitted change",
      finding: { code: "T007" },
      isKept: false,
    },
    {
      description: "another rule's finding",
      finding: { code: "T008", sourceChange: { commit: COMMIT } },
      isKept: false,
    },
  ])("says whether $description is kept", ({ finding, isKept }) => {
    // When/Then - the verdict
    expect(isReviewFinding(finding)).toBe(isKept);
  });
});

describe("readSourceChangeFacts", () => {
  test.each([
    {
      description: "a commit and a whole sign-off",
      expected: {
        commit: COMMIT,
        signedOffAt: "2026-10-02T00:00:00Z",
        signedOffBy: "human:jj",
      },
      value: {
        commit: COMMIT,
        signedOffAt: "2026-10-02T00:00:00Z",
        signedOffBy: "human:jj",
      },
    },
    {
      description: "a sign-off with a display name",
      expected: {
        commit: COMMIT,
        signedOffAt: "2026-10-02T00:00:00Z",
        signedOffBy: "human:jj",
        signedOffByDisplayName: "Ada Lovelace",
      },
      value: {
        commit: COMMIT,
        signedOffAt: "2026-10-02T00:00:00Z",
        signedOffBy: "human:jj",
        signedOffByDisplayName: "Ada Lovelace",
      },
    },
    {
      description: "a sign-off, dropping a blank display name",
      expected: {
        commit: COMMIT,
        signedOffAt: "2026-10-02T00:00:00Z",
        signedOffBy: "human:jj",
      },
      value: {
        commit: COMMIT,
        signedOffAt: "2026-10-02T00:00:00Z",
        signedOffBy: "human:jj",
        signedOffByDisplayName: " ",
      },
    },
    {
      description: "a commit the head doesn't hold",
      expected: { commit: COMMIT, isInHead: false },
      value: { commit: COMMIT, isInHead: false },
    },
    {
      description: "an isInHead that isn't a boolean, as unknown",
      expected: { commit: COMMIT },
      value: { commit: COMMIT, isInHead: "no" },
    },
    {
      description: "a SHA-256 commit alone",
      expected: { commit: "b".repeat(64) },
      value: { commit: "b".repeat(64) },
    },
    {
      description: "a sign-off with no actor",
      expected: { commit: COMMIT },
      value: { commit: COMMIT, signedOffAt: "2026-10-02T00:00:00Z" },
    },
    {
      description: "a short commit",
      expected: undefined,
      value: { commit: "aaaaaaa" },
    },
    { description: "no commit", expected: undefined, value: {} },
    {
      description: "a value that isn't an object",
      expected: undefined,
      value: 7,
    },
  ])("reads $description", ({ expected, value }) => {
    // When/Then - the facts, or none
    expect(readSourceChangeFacts(value)).toStrictEqual(expected);
  });
});
