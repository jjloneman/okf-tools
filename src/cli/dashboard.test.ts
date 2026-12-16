import { describe, expect, test } from "vitest";

import { useCli } from "#test/cli";
import {
  commitEveryState,
  DASHBOARD_CONFIG,
  dashboardRecord,
} from "#test/dashboard";

/** The current test's scratch repo, and the lines `okf` prints in it. */
const { errors, infos, repo, runOkf } = useCli(DASHBOARD_CONFIG);

describe("okf dashboard", () => {
  test("prints the issue's text with --dry-run, with no prefix", async () => {
    // Given - a record in every state
    commitEveryState(repo);

    // When - running dry
    const code = await runOkf({ args: ["dashboard", "--dry-run"] });

    // Then - each that waits, by either signer
    const text = infos.join("\n");

    expect(code).toBe(0);
    expect(errors).toStrictEqual([]);
    expect(text).toMatch(/^## 📝 8 records to verify/u);
    expect(text).toContain("/docs/decisions/%C3%A9%20space.md)");
    expect(text).toContain("then `src/a.ts` changed.");
    expect(text).not.toContain("docs/decisions/excluded.md");
    expect(text).not.toContain("docs/decisions/second.md");
  });

  test.each([
    {
      config: { bundles: ["docs/decisions"] },
      description: "no signer",
      reason: "set `okf.verifiedBy` or `okf.signers`",
    },
    {
      config: { bundles: ["docs/decisions"], signers: { ann: "ann" } },
      description: "a signer that isn't an actor",
      reason: "`okf.signers` in package.json must map",
    },
    {
      config: { bundles: ["docs/decisions"], verifiedBy: "ann" },
      description: "an okf.verifiedBy that isn't an actor",
      reason: '"ann"',
    },
    {
      config: { verifiedBy: "human:ann" },
      description: "no bundle",
      reason: "No bundles: set `okf.bundles` in ",
    },
  ])(
    "says what a config with $description lacks",
    async ({ config, reason }) => {
      // Given - a record, and the config
      repo.write("docs/decisions/a.md", dashboardRecord({}));
      repo.write("package.json", JSON.stringify({ okf: config }));
      repo.commitAll("add a record");

      // When - running dry
      const code = await runOkf({ args: ["dashboard", "--dry-run"] });

      // Then - what to set
      expect(code).toBe(1);
      expect(errors.join("\n")).toContain(reason);
    }
  );

  test("reads the signers from okf.signers alone", async () => {
    // Given - no okf.verifiedBy, and a record the one signer verified
    repo.write("docs/decisions/a.md", dashboardRecord({ by: ["human:ann"] }));

    repo.write(
      "package.json",
      JSON.stringify({
        okf: { bundles: ["docs/decisions"], signers: { ann: "human:ann" } },
      })
    );

    repo.commitAll("add a record");

    // When - running dry
    await runOkf({ args: ["dashboard", "--dry-run"] });

    // Then - nothing waits
    expect(infos.join("\n")).toContain("## ✅ Every record is verified");
  });
});
