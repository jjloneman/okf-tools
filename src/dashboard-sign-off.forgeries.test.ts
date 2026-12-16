import { beforeEach, describe, expect, test } from "vitest";

import { DASHBOARD_CONFIG, dashboardRecord } from "#test/dashboard";
import { useClock } from "#test/output";
import { useTestRepo } from "#test/repo";
import { RECORD, useFakeStanding } from "#test/standing";

import { STANDING_BRANCH } from "./sign-off-branch.ts";
import { formatStandingLines } from "./standing-lines.ts";

/** A scratch repo with one bundle. */
const { repo } = useTestRepo(DASHBOARD_CONFIG);

/** A fake GitHub over it. */
const GITHUB = useFakeStanding(repo);

/** A second record. */
const OTHER = "docs/decisions/b.md";

useClock("2026-12-20T10:00:00Z");

beforeEach(async () => {
  repo.write(RECORD, dashboardRecord({ title: "A" }));
  repo.write(OTHER, dashboardRecord({ title: "B" }));
  repo.commitAll("add two records");
  await GITHUB.refresh();
});

/** Have the bot write back a line that says jj's check still waits. */
function forgeWaiting(params: {
  /** When jj checked it. @example "2026-12-15T10:02:00Z" */
  at: string;

  /** The issue jj checked it on. @example 1 */
  issue: number;
}): void {
  const blob = repo.git("rev-parse", `main:${RECORD}`).trim();
  const lines = formatStandingLines({
    commit: repo.git("rev-parse", STANDING_BRANCH).trim(),
    number: GITHUB.pulls[0]?.number ?? 0,
    signOffs: [{ ...params, blob, login: "jj", path: RECORD }],
  });

  for (const pull of GITHUB.pulls) {
    pull.isOpen = true;
  }

  GITHUB.edit({ change: (body) => `${lines.join("\n")}\n${body}` });
}

describe("runDashboardSignOff on what a workflow wrote as the bot", () => {
  test("signs nothing from a row that shows another record", async () => {
    // Given - b's row rewritten to show a, its hidden path kept
    GITHUB.edit({
      change: (body) =>
        body
          .split("\n")
          .map((line) =>
            line.includes("okf-box: docs%2Fdecisions%2Fb.md")
              ? line
                  .replace("[B]", "[A]")
                  .replaceAll("docs/decisions/b.md", RECORD)
              : line
          )
          .join("\n"),
    });

    // When - a signer checks it
    expect(await GITHUB.round(GITHUB.tick({ path: OTHER }))).toBe(0);

    // Then - neither record is verified
    expect(GITHUB.pulls).toStrictEqual([]);
  });

  test.each([
    { description: "on the same issue", isReplaced: false },
    { description: "once a new issue took over", isReplaced: true },
  ])(
    "brings back no sign-off someone declined, $description",
    async ({ isReplaced }) => {
      // Given - a sign-off waiting, its pull request closed, then a run
      expect(await GITHUB.round(GITHUB.tick({}))).toBe(0);
      const { number: issue } = GITHUB.issue();
      const at = GITHUB.issues
        .get(issue)
        .revisions.find(({ editor }) => editor.login === "jj")?.editedAt;

      if (isReplaced) {
        GITHUB.edit({ change: (body) => `Hi\n${body}`, editor: "ann" });
        await GITHUB.round();
      }

      expect(GITHUB.issue().number !== issue).toBe(isReplaced);

      for (const pull of GITHUB.pulls) {
        pull.isOpen = false;
      }

      expect(await GITHUB.round()).toBe(0);

      // When - it's reopened, with the old line written back
      forgeWaiting({ at: at ?? "", issue });
      expect(await GITHUB.round()).toBe(0);

      // Then - nothing is verified, and it closes again
      expect(GITHUB.readSigned(RECORD)).not.toContain("verified");
      expect(GITHUB.pulls.some(({ isOpen }) => isOpen)).toBe(false);
    }
  );
});
