import { describe, expect, test } from "vitest";

import { BLOB, DRAFT, HEAD_COMMIT } from "#test/review";

import { readMarker, withCommit, wordComment } from "./review-wording.ts";

describe("readMarker and withCommit", () => {
  /** Another fabricated commit, to tell two apart. */
  const OTHER_COMMIT = "f".repeat(40);

  /**
   * The marker pattern okf-tools read before the commit line, copied, so a
   * change that an older okf couldn't read fails here.
   */
  const OLDER_MARKER =
    /<!-- okf-check: (?<path>\S+) (?<code>\S+) (?<blob>[0-9a-f]+) -->$/u;

  test.each([
    { description: "a plain path", path: "kb/a.md" },
    { description: "a path with a space", path: "kb/a b.md" },
    { description: "a path with a percent sign", path: "kb/100%.md" },
    { description: "a nested path", path: "docs/decisions/x/y.md" },
  ])("reads back the commit and the marker for $description", ({ path }) => {
    // Given - a comment worded for a commit
    const body = wordComment({
      blob: BLOB,
      commit: HEAD_COMMIT,
      finding: { ...DRAFT, path },
    });

    // When - reading its marker
    const marker = readMarker(body);

    // Then - the record, code, blob and commit, and an older okf reads it too
    expect(marker).toStrictEqual({
      blob: BLOB,
      code: "T001",
      commit: HEAD_COMMIT,
      path: encodeURIComponent(path),
    });

    expect({ ...OLDER_MARKER.exec(body)?.groups }).toStrictEqual({
      blob: BLOB,
      code: "T001",
      path: encodeURIComponent(path),
    });
  });

  test("reads no commit from a comment an older okf wrote", () => {
    // Given - a comment with no commit line
    const body = withoutCommitLine(
      wordComment({ blob: BLOB, commit: HEAD_COMMIT, finding: DRAFT })
    );

    // When/Then - the marker alone
    expect({ ...readMarker(body) }).toStrictEqual({
      blob: BLOB,
      code: "T001",
      path: "kb%2Fa.md",
    });
  });

  test.each([
    {
      body: `<!-- okf-commit: ${HEAD_COMMIT} -->\n\n<!-- okf-check: kb%2Fa.md T001 ${BLOB} -->`,
      description: "a line not right before the marker",
    },
    {
      body: `x\n<!-- okf-commit: main -->\n<!-- okf-check: kb%2Fa.md T001 ${BLOB} -->`,
      description: "a line naming a branch, not a full commit ID",
    },
  ])("reads no commit from $description", ({ body }) => {
    // When/Then - no commit
    expect(readMarker(body)?.commit).toBeUndefined();
  });

  test("adds the commit line an older comment lacks, as wordComment writes it", () => {
    // Given - the same comment without its commit line
    const worded = wordComment({
      blob: BLOB,
      commit: HEAD_COMMIT,
      finding: DRAFT,
    });

    // When - adding the commit
    const body = withCommit({
      body: withoutCommitLine(worded),
      commit: HEAD_COMMIT,
    });

    // Then - the comment as it's worded now
    expect(body).toBe(worded);
  });

  test.each([
    {
      body: wordComment({ blob: BLOB, commit: HEAD_COMMIT, finding: DRAFT }),
      description: "a comment that names a commit already",
    },
    { body: "no marker here", description: "a comment with no marker" },
  ])("leaves $description as it is", ({ body }) => {
    // When/Then - unchanged, the commit it names kept
    expect(withCommit({ body, commit: OTHER_COMMIT })).toBe(body);
  });
});

/** A comment's text with its commit line taken out, as an older okf wrote it. */
function withoutCommitLine(body: string): string {
  return body.replace(/\n<!-- okf-commit: [0-9a-f]+ -->/u, "");
}
