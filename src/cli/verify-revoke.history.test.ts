/*
 * `okf verify --revoke` on a record whose sign-offs include the signer's
 * history: events older than `generated.at` stay, so a record holding only
 * those has nothing to revoke, even on a re-run.
 */

import { mkdirSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";

import { forInvocation, INVOCATIONS, useCli } from "#test/cli";
import { record } from "#test/repo";

/** The current test's scratch repo, and the lines each run prints. */
const { infos, repo } = useCli();

/** A record changed after the signer's only sign-off. */
const HISTORY_ONLY = record([
  "type: Decision",
  'title: "A"',
  "status: draft",
  "generated: { by: claude-code/2.1.316, at: 2026-10-05T00:00:00Z }",
  "verified: { by: human:jjloneman, at: 2026-10-02T13:30:00Z }",
]);

describe.each(INVOCATIONS)("as $command", (invocation) => {
  const { runIn } = forInvocation({ invocation, repo });

  describe("run --yes --revoke", () => {
    beforeEach(() => {
      mkdirSync(path.join(repo.root, "docs/references"), { recursive: true });
    });

    test("skips a record holding only the signer's history", async () => {
      // Given - a committed record whose only sign-off predates its change
      repo.write("docs/decisions/a.md", HISTORY_ONLY);
      repo.commitAll("add a");

      // When - revoking it
      const code = await runIn(["--yes", "--revoke", "docs/decisions/a.md"]);

      // Then - skipped, the history kept, nothing committed
      expect({ code, infos }).toStrictEqual({
        code: 2,
        infos: [
          `${invocation.prefix} skipped docs/decisions/a.md: no current sign-off by human:jjloneman; earlier ones stay as history`,
          `${invocation.prefix} Nothing to revoke.`,
        ],
      });

      expect(repo.read("docs/decisions/a.md")).toBe(HISTORY_ONLY);
    });

    test("commits a revocation that left only history, on the re-run", async () => {
      // Given - a current sign-off after the history, revoked on disk but
      // not committed
      const signed = HISTORY_ONLY.replace(
        "verified: { by: human:jjloneman, at: 2026-10-02T13:30:00Z }",
        [
          "verified:",
          "  - { by: human:jjloneman, at: 2026-10-02T13:30:00Z }",
          "  - { by: human:jjloneman, at: 2026-10-06T00:00:00Z }",
        ].join("\n")
      ).replace("status: draft", "status: stable");

      repo.write("docs/decisions/a.md", signed);
      repo.commitAll("add a");

      repo.write(
        "docs/decisions/a.md",
        HISTORY_ONLY.replace(
          "verified: { by: human:jjloneman, at: 2026-10-02T13:30:00Z }",
          [
            "verified:",
            "  - { by: human:jjloneman, at: 2026-10-02T13:30:00Z }",
          ].join("\n")
        )
      );

      // When - running the revocation
      const code = await runIn(["--yes", "--revoke", "docs/decisions/a.md"]);

      // Then - the revocation on disk committed, its history kept
      expect(code).toBe(0);

      expect(infos[0]).toBe(
        `${invocation.prefix} committing docs/decisions/a.md: sign-off already revoked, not yet committed`
      );

      expect(repo.git("status", "--porcelain")).toBe("");
    });

    test("skips a copy re-stamped since its committed sign-off", async () => {
      // Given - a committed sign-off, then the record re-stamped on disk,
      // which turns the sign-off into history without taking it out
      const signed = HISTORY_ONLY.replace(
        "generated: { by: claude-code/2.1.316, at: 2026-10-05T00:00:00Z }",
        "generated: { by: claude-code/2.1.316, at: 2026-10-01T00:00:00Z }"
      );

      repo.write("docs/decisions/a.md", signed);
      repo.commitAll("add a");
      repo.write("docs/decisions/a.md", HISTORY_ONLY);

      // When - revoking it
      const code = await runIn(["--yes", "--revoke", "docs/decisions/a.md"]);

      // Then - skipped, with nothing committed and the re-stamp left as is
      expect({ code, infos }).toStrictEqual({
        code: 2,
        infos: [
          `${invocation.prefix} skipped docs/decisions/a.md: no current sign-off by human:jjloneman; earlier ones stay as history`,
          `${invocation.prefix} Nothing to revoke.`,
        ],
      });

      expect(repo.git("log", "-1", "--format=%s")).toBe("add a\n");
      expect(repo.read("docs/decisions/a.md")).toBe(HISTORY_ONLY);
    });
  });
});
