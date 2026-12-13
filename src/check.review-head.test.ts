import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { useCheck } from "#test/check";
import { ROOT_INDEX } from "#test/records";
import { record, VERIFIED_BY } from "#test/repo";

import { EXIT_CODES } from "./exit-codes.ts";

/** The current test's scratch repo and `okf check` runner. */
const { check, repo } = useCheck();

describe("runCheck's --review-file with a pull request's head", () => {
  test.each([
    { description: "held by the head", headRef: "HEAD", isInHead: true },
    { description: "missing from it", headRef: "HEAD~1", isInHead: false },
  ])("marks a T007 commit $description", ({ headRef, isInHead }) => {
    // Given - a signed-off record, then its cited file changed
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/a.ts", "a\n");

    repo.write(
      "kb/a.md",
      record([
        "type: Decision",
        "status: stable",
        "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
        `verified: { by: ${VERIFIED_BY}, at: 2026-10-02T13:30:00Z }`,
        "sources: [{ resource: ../src/a.ts }]",
      ])
    );

    repo.commitAll("add the record");
    repo.write("src/a.ts", "a2\n");
    repo.commitAll("change a");
    const reviewFile = path.join(repo.root, "drafts.json");

    // When - checking for a head that holds the change, or one before it
    const code = check({
      reviewFile,
      reviewHead: repo.git("rev-parse", headRef).trim(),
    });

    // Then - its T007 says whether that head holds the change
    expect(code).toBe(EXIT_CODES.ok);

    expect(JSON.parse(readFileSync(reviewFile, "utf8"))).toMatchObject([
      {
        code: "T007",
        sourceChange: {
          commit: repo.git("rev-parse", "HEAD").trim(),
          isInHead,
        },
      },
    ]);
  });
});
