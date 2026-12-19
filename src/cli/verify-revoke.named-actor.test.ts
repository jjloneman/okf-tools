/*
 * `okf verify --revoke --by` with an actor written with a name after it, the
 * old form a sign-off refuses: a revocation writes no actor, so it still takes
 * one, to revoke what `okf migrate-names` left.
 */

import { mkdirSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";

import { forInvocation, INVOCATIONS, useCli } from "#test/cli";
import { HEAD_LINES } from "#test/records";
import { record } from "#test/repo";

/** The current test's scratch repo, and the lines each run prints. */
const { repo } = useCli();

describe.each(INVOCATIONS)("as $command", (invocation) => {
  const { runIn } = forInvocation({ invocation, repo });

  describe("run --yes --revoke", () => {
    beforeEach(() => {
      mkdirSync(path.join(repo.root, "docs/references"), { recursive: true });
    });

    test("revokes a sign-off whose actor is written with a name", async () => {
      // Given - a record signed off in the old form, and by the signer
      repo.write(
        "docs/decisions/b.md",
        record([
          ...HEAD_LINES,
          "status: stable",
          "verified:",
          '  - { by: "human:ana (Ana Lima)", at: 2026-10-02T12:00:00Z }',
          "  - { by: human:jjloneman, at: 2026-10-02T13:30:00Z }",
        ])
      );

      repo.commitAll("add b");

      // When - revoking it, named as written
      const code = await runIn([
        "--yes",
        "--revoke",
        "--by",
        "human:ana (Ana Lima)",
        "docs/decisions/b.md",
      ]);

      // Then - only that entry gone
      expect(code).toBe(0);

      expect(repo.read("docs/decisions/b.md")).toBe(
        record([
          ...HEAD_LINES,
          "status: stable",
          "verified:",
          "  - { by: human:jjloneman, at: 2026-10-02T13:30:00Z }",
        ])
      );
    });
  });
});
