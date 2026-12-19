/*
 * `okf status --by` and `okf diff --by` with an actor written with a name
 * after it, the old form a sign-off refuses: they write no actor, so they
 * still take one, to list or diff what `okf migrate-names` left.
 */

import { describe, expect, test } from "vitest";

import { useCli } from "#test/cli";
import { record } from "#test/repo";

import { EXIT_CODES } from "../exit-codes.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli(
  JSON.stringify({ okf: { bundles: ["docs"], verifiedBy: "human:jjloneman" } })
);

/** A signer's actor written with a name after it. */
const NAMED_ACTOR = "human:ana (Ana Lima)";

/** A record signed off by `NAMED_ACTOR`, as written. */
const SIGNED = record([
  "type: Decision",
  'title: "A"',
  "status: stable",
  'generated: { by: "claude-code/2.1.316", at: "2026-10-01T15:00:00Z" }',
  `verified: { by: "${NAMED_ACTOR}", at: "2026-10-02T13:30:00Z" }`,
]);

describe("an actor written with a name, passed to --by", () => {
  test.each([
    { args: ["status", "--by", NAMED_ACTOR], description: "okf status" },
    {
      args: ["diff", "--by", NAMED_ACTOR, "docs/a.md"],
      description: "okf diff",
    },
  ])("is taken by $description", async ({ args }) => {
    // Given - a committed record signed off in the old form
    repo.write("docs/a.md", SIGNED);
    repo.commitAll("add a");

    // When - running as that signer
    const code = await runOkf({ args });

    // Then - it runs, refusing nothing
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);
    expect(infos.length).toBeGreaterThan(0);
  });
});
