import { describe, expect, test, vi } from "vitest";

import { useCli } from "#test/cli";
import { record, VERIFIED_BY } from "#test/repo";

import type { StatusReport } from "./status.ts";

import { EXIT_CODES } from "./exit-codes.ts";

// Stands in for git failing to read a record as the base holds it, which no
// real test machine shows; every other call runs git for real.
vi.mock(import("node:child_process"), async (importOriginal) => {
  const original = await importOriginal();

  return {
    ...original,
    execFileSync: ((...args: Parameters<typeof original.execFileSync>) => {
      const gitArgs = args[1] ?? [];

      if (
        gitArgs.includes("ls-tree") &&
        gitArgs.includes("docs/decisions/a.md")
      ) {
        throw new Error("ls-tree failed");
      }

      return original.execFileSync(...args);
    }) as typeof original.execFileSync,
  };
});

/** The current test's scratch repo, with one bundle and its signer. */
const { infos, repo, runOkf } = useCli(
  JSON.stringify({
    okf: { bundles: ["docs/decisions"], verifiedBy: VERIFIED_BY },
  })
);

describe("okf status when git can't read a record at the base", () => {
  test("says the record couldn't be judged for renew", async () => {
    // Given - a signed-off record, then an uncommitted edit to it, so its
    // base text is read
    const text = record([
      "type: Decision",
      "sources: [{ resource: ../../src/a.ts }]",
      "status: stable",
      "generated: { by: claude-code/model, at: 2026-10-01T10:00:00Z }",
      `verified: { by: ${VERIFIED_BY}, at: 2026-10-02T10:00:00Z }`,
    ]);

    repo.write("src/a.ts", "a\n");
    repo.write("docs/decisions/a.md", text);
    repo.commitAll("sign off");
    repo.write("docs/decisions/a.md", `${text}\n`);

    // When - reading the report
    const code = await runOkf({ args: ["status", "--format", "json"] });

    // Then - its failure named
    expect(code).toBe(EXIT_CODES.ok);

    const report = JSON.parse(infos.join("")) as StatusReport;

    expect(report.renewalFailures).toStrictEqual([
      expect.stringMatching(/^Couldn't read docs\/decisions\/a\.md at /u),
    ]);
  });
});
