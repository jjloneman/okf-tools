import { beforeEach, describe, expect, test } from "vitest";

import { DASHBOARD_CONFIG, dashboardRecord, SOURCE } from "#test/dashboard";
import { useClock } from "#test/output";
import { VERIFIED_BY } from "#test/records";
import { useTestRepo } from "#test/repo";
import { BRANCH_ROUTE, RECORD, useFakeStanding } from "#test/standing";
import { PULL_NUMBER, PULLS_ROUTE } from "#test/standing-repo";

import { formatBox } from "./dashboard-box.ts";
import { STANDING_BRANCH } from "./sign-off-branch.ts";

/** A second record the tests verify. */
const OTHER = "docs/decisions/b.md";

/** The current test's scratch repo. */
const { repo } = useTestRepo(DASHBOARD_CONFIG);

/** The current test's fake GitHub, over that repo. */
const GITHUB = useFakeStanding(repo);

useClock("2026-12-20T10:00:00Z");

/** Commit two records no one verified, and open their dashboard. */
async function openDashboard(): Promise<void> {
  repo.write(RECORD, dashboardRecord({ status: "draft" }));
  repo.write(OTHER, dashboardRecord({ title: "B" }));
  repo.commitAll("add records");
  expect(await GITHUB.round()).toBe(0);
}

describe("runDashboardSignOff", () => {
  test("verifies what two people checked on one pull request, then settles when it merges", async () => {
    // Given - a dashboard of two records, each with a box
    await openDashboard();
    expect(GITHUB.issue().body).toContain("- [ ] <!-- okf-box:");
    expect(GITHUB.writes).toStrictEqual([]);

    // When - one person checks the first
    expect(await GITHUB.round(GITHUB.tick({}))).toBe(0);

    // Then - a pull request holds it, dated when the box was checked
    expect(GITHUB.console.errors).toStrictEqual([]);
    expect(GITHUB.pulls).toHaveLength(1);
    expect(GITHUB.readSigned(RECORD)).toContain("status: stable");

    expect(GITHUB.readSigned(RECORD)).toContain('at: "2026-12-15T10:02:00Z"');

    expect(GITHUB.issue().body).toContain("## 📝 1 record to verify");
    expect(GITHUB.issue().body).toContain(`Merge #${String(PULL_NUMBER)}`);

    // When - another person checks the second
    expect(await GITHUB.round(GITHUB.tick({ login: "ann", path: OTHER }))).toBe(
      0
    );

    // Then - the same pull request holds both, one commit over main
    expect(GITHUB.pulls).toHaveLength(1);
    expect(GITHUB.pulls[0]?.title).toContain("verify 2 decision records");
    expect(GITHUB.readSigned(OTHER)).toContain('by: "human:ann"');
    expect(GITHUB.readSigned(RECORD)).toContain('by: "human:jjloneman"');

    // Then - its text links each record under its signer, at main's commit
    const main = repo.git("rev-parse", "main").trim();

    expect(GITHUB.pulls[0]?.body).toContain(
      `Verified by \`ann\`:\n\n1. [\`${OTHER}\`](https://github.com/o/r/blob/${main}/${OTHER})`
    );

    expect(
      repo.git("rev-list", "--count", "main..okf-sign-off/dashboard").trim()
    ).toBe("1");

    expect(GITHUB.issue().body).toContain(
      "## ⏳ 2 records verified, waiting to merge"
    );

    // When - it merges, which pushes to main
    GITHUB.merge();
    const issue = GITHUB.issue();
    expect(await GITHUB.round()).toBe(0);

    // Then - nothing waits, and the issue closes
    expect(issue.isOpen).toBe(false);
    expect(issue.body).not.toContain("okf-standing");
    expect(GITHUB.pulls).toHaveLength(1);
    expect(GITHUB.issues.comments).toStrictEqual([]);
  });
});

describe("runDashboardSignOff with display names", () => {
  test("writes the signer's name from the default branch into the record", async () => {
    // Given - main maps the signer to a name, and a dashboard of records
    repo.write(
      "package.json",
      JSON.stringify({
        okf: {
          bundles: ["docs/decisions"],
          displayNames: { [VERIFIED_BY]: "Ada Lovelace" },
          signers: { ann: "human:ann", jj: VERIFIED_BY },
          verifiedBy: VERIFIED_BY,
        },
      })
    );

    await openDashboard();

    // When - the signer checks a box
    expect(await GITHUB.round(GITHUB.tick({}))).toBe(0);

    // Then - the signed record holds the name beside the actor
    expect(GITHUB.console.errors).toStrictEqual([]);

    expect(GITHUB.readSigned(RECORD)).toContain(
      'x-okf-display-name: "Ada Lovelace"'
    );
  });
});

describe("runDashboardSignOff between runs", () => {
  beforeEach(openDashboard);

  test("writes nothing on a push that changes no record waiting", async () => {
    // Given - a record waiting, and a push beside it
    expect(await GITHUB.round(GITHUB.tick({}))).toBe(0);
    const commit = repo.git("rev-parse", STANDING_BRANCH);

    GITHUB.writes.length = 0;
    repo.write("src/z.ts", "export {};\n");
    repo.commitAll("add a file");

    // When - a run follows it
    expect(await GITHUB.round()).toBe(0);

    // Then - the pull request is left alone, and the dashboard still lists it
    expect(GITHUB.writes).toStrictEqual([]);
    expect(repo.git("rev-parse", STANDING_BRANCH)).toBe(commit);
    expect(GITHUB.issue().body).toContain(`Merge #${String(PULL_NUMBER)}`);
  });

  test("takes a check a refresh overwrote from its own event", async () => {
    // Given - a check, then a refresh that was already writing
    const event = GITHUB.tick({});

    GITHUB.edit({ change: (body) => body.replace("- [x]", "- [ ]") });

    // When - the check's run starts
    expect(await GITHUB.round(event)).toBe(0);

    // Then - it's verified
    expect(GITHUB.readSigned(RECORD)).toContain("human:jjloneman");
  });

  test("judges a check a cancelled run left, on the next push", async () => {
    // Given - a check whose run never started
    GITHUB.tick({});

    // When - a push's run ends
    expect(await GITHUB.round()).toBe(0);

    // Then - it's verified
    expect(GITHUB.readSigned(RECORD)).toContain("human:jjloneman");
  });

  test("leaves a check another run verified before its own run starts", async () => {
    // Given - a check that a push's run verifies first
    const event = GITHUB.tick({});

    expect(await GITHUB.round()).toBe(0);
    const writes = [...GITHUB.writes];

    // When - the check's own run ends
    expect(await GITHUB.round(event)).toBe(0);

    // Then - it still waits, with nothing written and no one told
    expect(GITHUB.pulls[0]?.isOpen).toBe(true);
    expect(GITHUB.writes).toStrictEqual(writes);
    expect(GITHUB.issues.comments).toStrictEqual([]);
  });

  test("puts the records back when someone closes the pull request", async () => {
    // Given - a record waiting on a pull request someone closes
    expect(await GITHUB.round(GITHUB.tick({}))).toBe(0);

    for (const pull of GITHUB.pulls) {
      pull.isOpen = false;
    }

    // When - the next run ends
    expect(await GITHUB.round()).toBe(0);

    // Then - its box is back, and no new pull request opens
    expect(GITHUB.issue().body).toContain(
      formatBox({ isTicked: false, path: RECORD })
    );

    expect(GITHUB.pulls).toHaveLength(1);

    // When - the signer checks it again
    expect(await GITHUB.round(GITHUB.tick({}))).toBe(0);

    // Then - one opens from the same branch
    expect(GITHUB.pulls[1]?.isOpen).toBe(true);
  });

  test("keeps what waits when a new issue takes over", async () => {
    // Given - a record waiting, then an edit that loses the issue its trust
    expect(await GITHUB.round(GITHUB.tick({}))).toBe(0);
    GITHUB.edit({ change: (body) => `Hi\n${body}`, editor: "ann" });
    expect(await GITHUB.round()).toBe(0);
    expect(GITHUB.issues.list).toHaveLength(2);

    // When - another record is checked on the new one
    expect(await GITHUB.round(GITHUB.tick({ path: OTHER }))).toBe(0);

    // Then - both wait on the same pull request
    expect(GITHUB.pulls).toHaveLength(1);
    expect(GITHUB.readSigned(RECORD)).toContain("verified");
    expect(GITHUB.readSigned(OTHER)).toContain("verified");
  });

  test("signs nothing when the record changed, was checked, and came back", async () => {
    // Given - a record waiting, then changed while the sign-off job was down
    expect(await GITHUB.round(GITHUB.tick({}))).toBe(0);
    const text = repo.read(RECORD);

    repo.write(RECORD, `${text}\nMore.\n`);
    repo.commitAll("change it");
    expect(await GITHUB.refresh()).toBe(0);

    // When - ann checks the new text, and a push brings the old one back
    const event = GITHUB.tick({ login: "ann" });

    repo.write(RECORD, text);
    repo.commitAll("change it back");
    expect(await GITHUB.round(event)).toBe(0);

    // Then - jj's check was spent once it was listed again, and ann's was of
    // another text
    expect(GITHUB.readSigned(RECORD)).not.toContain("verified");
    expect(GITHUB.pulls[0]?.isOpen).toBe(false);
  });

  test("renews a sign-off whose cited file changed", async () => {
    // Given - a record jj verified before its cited file changed
    const path = "docs/decisions/c.md";

    repo.write(SOURCE, "export const a = 1;\n");
    repo.write(path, dashboardRecord({ by: [VERIFIED_BY], cites: true }));
    repo.commitAll("add a verified record");
    repo.write(SOURCE, "export const a = 2;\n");
    repo.commitAll("change its cited file");
    expect(await GITHUB.round()).toBe(0);

    // When - jj checks its box
    expect(await GITHUB.round(GITHUB.tick({ path }))).toBe(0);

    // Then - its sign-off is dated then
    expect(GITHUB.readSigned(path)).toContain(
      GITHUB.issues.time.now.slice(0, 10)
    );

    expect(GITHUB.issues.comments).toStrictEqual([]);
  });

  test("runs with no output file", async () => {
    // Given/When - a run whose job has none
    const { code } = await GITHUB.signOff({ env: { GITHUB_OUTPUT: "" } });

    // Then - it ends well
    expect(code).toBe(0);
  });
});

describe("runDashboardSignOff on a failure", () => {
  beforeEach(openDashboard);

  test.each([
    { env: { GITHUB_EVENT_PATH: "/nowhere" }, text: "GITHUB_EVENT_PATH" },
    { env: { GITHUB_TOKEN: "" }, text: "GITHUB_TOKEN" },
    { env: { OKF_ACTIONS_TOKEN: undefined }, text: "OKF_ACTIONS_TOKEN" },
    { env: { GITHUB_REF: "refs/heads/topic" }, text: "refs/heads/topic" },
    { env: { GITHUB_REF: undefined }, text: "no ref" },
  ])("refuses to run with $env", async ({ env, text }) => {
    // Given/When - a check, and a run with that environment
    const { code } = await GITHUB.signOff({ ...GITHUB.tick({}), env });

    // Then - it fails before it reads or signs anything
    expect(code).toBe(1);
    expect(GITHUB.console.errors.join("\n")).toContain(text);
    expect(GITHUB.writes).toStrictEqual([]);
  });

  test("refuses an event with no default branch", async () => {
    // Given/When - one that names none
    const { code } = await GITHUB.signOff({ payload: { repository: {} } });

    // Then - it fails
    expect(code).toBe(1);
  });

  test.each([{ route: "GET /repos/o/r/issues" }, { route: "CommentHistory" }])(
    "fails with no comment when $route does",
    async ({ route }) => {
      // Given - a check, and a call GitHub refuses
      const event = GITHUB.tick({});

      GITHUB.failing.set(route, 502);

      // When/Then - the run fails
      expect((await GITHUB.signOff(event)).code).toBe(1);
      expect(GITHUB.issues.comments).toStrictEqual([]);
    }
  );

  test.each([
    { route: `GET ${PULLS_ROUTE}` },
    { route: "GET /repos/o/r/git/ref/heads%2Fokf-sign-off%2Fdashboard" },
    { route: "GET /repos/o/r/git/ref/heads%2Fmain" },
    { route: "GET /repos/o/r/collaborators/jj/permission" },
    { route: "GET /repos/o/r/contents/package.json" },
    { route: "GET /repos/o/r/contents/docs%2Fdecisions%2Fa.md" },
    { route: "FileModes" },
    { route: "POST /repos/o/r/git/trees" },
    { route: "POST /repos/o/r/git/commits" },
    { route: "POST /repos/o/r/git/refs" },
    { route: `POST ${PULLS_ROUTE}` },
  ])(
    "says so on the issue when $route fails, then signs",
    async ({ route }) => {
      // Given - a check, and a call GitHub refuses
      const event = GITHUB.tick({});

      GITHUB.failing.set(route, 502);

      // When - the run fails
      const { code, outputs } = await GITHUB.signOff(event);

      // Then - it says so, and the refresh keeps the box checked
      expect(code).toBe(1);
      expect(GITHUB.issues.comments).toHaveLength(1);
      expect(GITHUB.issues.comments[0]?.body).toContain("didn't finish");
      expect(await GITHUB.refresh(outputs)).toBe(0);

      expect(GITHUB.issue().body).toContain(
        formatBox({ isTicked: true, path: RECORD })
      );

      // When - the next run gets through
      GITHUB.failing.clear();
      expect(await GITHUB.round()).toBe(0);

      // Then - the record is verified
      expect(GITHUB.readSigned(RECORD)).toContain("human:jjloneman");
      expect(GITHUB.pulls.filter(({ isOpen }) => isOpen)).toHaveLength(1);
    }
  );

  test.each([
    {
      description: "names no bundle",
      okf: { bundles: [] },
      text: "names no bundles",
    },
    {
      description: "excludes a glob too long to compile",
      okf: { bundles: ["docs/decisions"], exclude: ["a".repeat(70_000)] },
      text: "Couldn't verify the records",
    },
  ])(
    "fails when the default branch's config $description",
    async ({ okf, text }) => {
      // Given - a check, then a push that changes the config
      const event = GITHUB.tick({});

      repo.write(
        "package.json",
        JSON.stringify({ okf: { ...okf, signers: { jj: VERIFIED_BY } } })
      );

      repo.commitAll("change the config");

      // When/Then - the run fails, saying why on the issue
      expect((await GITHUB.signOff(event)).code).toBe(1);
      expect(GITHUB.issues.comments[0]?.body).toContain(text);
    }
  );

  test("fails when the files a record cites can't be read", async () => {
    // Given - a citing record checked, and the read GitHub refuses
    const path = "docs/decisions/c.md";

    repo.write(SOURCE, "export const a = 1;\n");
    repo.write(path, dashboardRecord({ cites: true }));
    repo.commitAll("add a citing record");
    expect(await GITHUB.round()).toBe(0);
    const event = GITHUB.tick({ path });

    GITHUB.failing.set("ObjectIds", 502);

    // When/Then - the run fails, and signs nothing
    expect((await GITHUB.signOff(event)).code).toBe(1);
    expect(GITHUB.pulls).toStrictEqual([]);
  });

  test.each([
    { route: `PATCH ${BRANCH_ROUTE}` },
    { route: `PATCH ${PULLS_ROUTE}/${String(PULL_NUMBER)}` },
  ])(
    "keeps the sign-offs when $route fails on a later check",
    async ({ route }) => {
      // Given - a record waiting, another checked, and a call that fails
      expect(await GITHUB.round(GITHUB.tick({}))).toBe(0);
      const event = GITHUB.tick({ path: OTHER });

      GITHUB.failing.set(route, 502);
      expect(await GITHUB.round(event)).toBe(1);
      GITHUB.failing.clear();

      // When - the next run gets through
      expect(await GITHUB.round()).toBe(0);

      // Then - both are verified
      expect(GITHUB.readSigned(RECORD)).toContain("verified");
      expect(GITHUB.readSigned(OTHER)).toContain("verified");
      expect(GITHUB.pulls[0]?.title).toContain("2 decision records");
    }
  );

  test.each([
    { route: `PATCH ${BRANCH_ROUTE}` },
    { route: `PATCH ${PULLS_ROUTE}/${String(PULL_NUMBER)}` },
  ])("fails when $route does as the last sign-off goes", async ({ route }) => {
    // Given - a record waiting, then changed
    expect(await GITHUB.round(GITHUB.tick({}))).toBe(0);
    repo.write(RECORD, `${repo.read(RECORD)}\nMore.\n`);
    repo.commitAll("change it");
    GITHUB.failing.set(route, 502);

    // When/Then - the run fails, with no comment, since no one checked a box
    expect(await GITHUB.round()).toBe(1);
    expect(GITHUB.issues.comments).toStrictEqual([]);
  });

  test("fails when the branch's changes can't be read", async () => {
    // Given - a record waiting, and the read GitHub refuses
    expect(await GITHUB.round(GITHUB.tick({}))).toBe(0);
    const [main, branch] = repo
      .git("rev-parse", "main", STANDING_BRANCH)
      .trim()
      .split("\n");

    GITHUB.failing.set(
      `GET /repos/o/r/compare/${String(main)}...${String(branch)}`,
      502
    );

    // When/Then - the run fails
    expect(await GITHUB.round()).toBe(1);
  });

  test("fails when an earlier issue's history can't be read", async () => {
    // Given - what waits came from an issue since replaced
    expect(await GITHUB.round(GITHUB.tick({}))).toBe(0);
    GITHUB.edit({ change: (body) => `Hi\n${body}`, editor: "ann" });
    expect(await GITHUB.round()).toBe(0);
    GITHUB.issues.unreadable.add(1);

    // When/Then - the run fails, and the pull request stays as it was
    expect((await GITHUB.signOff()).code).toBe(1);
    expect(GITHUB.pulls[0]?.isOpen).toBe(true);
  });

  test("says so when it can't comment, and still ends well", async () => {
    // Given - a check it refuses, and a comment GitHub refuses
    const event = GITHUB.tick({});

    repo.write(RECORD, `${repo.read(RECORD)}\nMore.\n`);
    repo.commitAll("change it");
    GITHUB.failing.set("POST /repos/o/r/issues/1/comments", 403);

    // When/Then - the run says it
    expect((await GITHUB.signOff(event)).code).toBe(0);
    expect(GITHUB.console.errors.join("\n")).toContain("Couldn't comment");
  });
});
