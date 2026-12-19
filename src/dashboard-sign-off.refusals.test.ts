/*
 * Every way to get a record verified that no signer checked, or that they
 * checked on something else since changed: each must leave it unverified.
 */

import { beforeEach, describe, expect, test } from "vitest";

import { DASHBOARD_CONFIG, dashboardRecord, SOURCE } from "#test/dashboard";
import { useClock } from "#test/output";
import { useTestRepo } from "#test/repo";
import { RECORD, useFakeStanding } from "#test/standing";

import { formatBox } from "./dashboard-box.ts";
import { MAX_WAITING } from "./dashboard-judge.ts";
import { STANDING_BRANCH } from "./sign-off-branch.ts";
import { formatDraftLine } from "./sign-off-lines.ts";
import { formatStandingLines } from "./standing-lines.ts";

/** A second record the tests verify. */
const OTHER = "docs/decisions/b.md";

/** A record that cites a file. */
const CITING = "docs/decisions/c.md";

/** The current test's scratch repo. */
const { repo } = useTestRepo(DASHBOARD_CONFIG);

/** The current test's fake GitHub, over that repo. */
const GITHUB = useFakeStanding(repo);

useClock("2026-12-20T10:00:00Z");

beforeEach(async () => {
  repo.write(SOURCE, "export const a = 1;\n");
  repo.write(RECORD, dashboardRecord({ status: "draft" }));
  repo.write(OTHER, dashboardRecord({ title: "B" }));
  repo.write(CITING, dashboardRecord({ cites: true, title: "C" }));
  repo.commitAll("add records");
  await GITHUB.round();
});

/** Change a record on the default branch. */
function changeRecord(filePath: string): void {
  repo.write(filePath, `${repo.read(filePath)}\nMore.\n`);
  repo.commitAll("change a record");
}

/** Check every box on a page. */
function checkAll(body: string): string {
  return body.replaceAll("- [ ] <!-- okf-box:", "- [x] <!-- okf-box:");
}

/** Expect no pull request, and no branch, so nothing to merge. */
function expectNothingSigned(): void {
  expect(GITHUB.pulls).toStrictEqual([]);
  expect(repo.git("branch", "--list", STANDING_BRANCH)).toBe("");
}

/** Read a record's blob on the default branch. */
function readBlob(filePath: string): string {
  return repo.git("rev-parse", `main:${filePath}`).trim();
}

describe("runDashboardSignOff on a check no signer made", () => {
  test("ignores boxes the bot's own edit checked", async () => {
    // Given - a workflow that edits the issue as the bot
    const event = GITHUB.edit({ change: checkAll });

    // When - a run judges it
    expect(await GITHUB.round(event)).toBe(0);

    // Then - nothing is signed
    expectNothingSigned();
  });

  test("ignores an app named like a signer", async () => {
    // Given - an app whose login GitHub gives as a signer's
    const event = GITHUB.tick({ isApp: true });

    // When - a run judges it
    expect(await GITHUB.round(event)).toBe(0);

    // Then - nothing is signed
    expectNothingSigned();
  });

  test("ignores a check in an issue someone else has edited", async () => {
    // Given - a person's edit of a line, then a signer's check
    GITHUB.edit({
      change: (body) => body.replace("## 📝", "## ✏️"),
      editor: "eve",
    });

    const event = GITHUB.tick({});

    // When - a run judges it
    expect(await GITHUB.round(event)).toBe(0);

    // Then - nothing is signed
    expectNothingSigned();
  });

  test.each([
    { access: "read", login: "ann", why: "has only read access" },
    { access: "admin", login: "eve", why: "isn't a signer" },
  ])(
    "takes the check off with no comment when the person $why",
    async ({ access, login }) => {
      // Given - their access, and their check
      GITHUB.permissions.set(login, access);
      const event = GITHUB.tick({ login });

      // When - a run judges it
      expect(await GITHUB.round(event)).toBe(0);

      // Then - nothing is signed, the box is unchecked, the log says why
      expectNothingSigned();
      expect(GITHUB.issue().body).not.toContain("- [x]");
      expect(GITHUB.issues.comments).toStrictEqual([]);
      expect(GITHUB.console.infos.join("\n")).toContain(login);
    }
  );

  test("ignores a forged line that says a signer verified a record", async () => {
    // Given - one record truly verified, so a pull request is open
    expect(await GITHUB.round(GITHUB.tick({ path: OTHER }))).toBe(0);

    // When - a workflow adds a line for another, at a time jj did check a box
    GITHUB.edit({
      change: (body) => {
        const line = /<!-- okf-standing-record: .* -->/u.exec(body)?.[0] ?? "";

        return body.replace(
          line,
          `${line}\n${line
            .replace(encodeURIComponent(OTHER), encodeURIComponent(RECORD))
            .replace(readBlob(OTHER), readBlob(RECORD))}`
        );
      },
    });

    expect(await GITHUB.round()).toBe(0);

    // Then - only the true one stays on the pull request
    expect(GITHUB.readSigned(RECORD)).not.toContain("verified");
    expect(GITHUB.readSigned(OTHER)).toContain("human:jjloneman");

    expect(GITHUB.issue().body).toContain(
      formatBox({ isTicked: false, path: RECORD })
    );

    expect(GITHUB.issue().body).not.toContain(
      `okf-standing-record: ${encodeURIComponent(RECORD)}`
    );
  });

  test("keeps what waits when someone else deletes its line", async () => {
    // Given - a record a signer verified
    expect(await GITHUB.round(GITHUB.tick({}))).toBe(0);

    // When - another person deletes its line from the issue
    const event = GITHUB.edit({
      change: (body) => body.replace(/<!-- okf-standing-record: .* -->\n/u, ""),
      editor: "eve",
    });

    expect(await GITHUB.round(event)).toBe(0);

    // Then - it still waits, on the issue that takes over too
    expect(GITHUB.pulls[0]?.isOpen).toBe(true);
    expect(GITHUB.readSigned(RECORD)).toContain("human:jjloneman");
    expect(GITHUB.issue().body).toContain("<!-- okf-standing-record: ");
  });

  test("keeps the line someone deleted when only the refresh runs", async () => {
    // Given - a record a signer verified, its line then deleted by another
    expect(await GITHUB.round(GITHUB.tick({}))).toBe(0);

    GITHUB.edit({
      change: (body) => body.replace(/<!-- okf-standing-record: .* -->\n/u, ""),
      editor: "eve",
    });

    // When - the sign-off job handed nothing over
    expect(await GITHUB.refresh()).toBe(0);

    // Then - the new issue has the line
    expect(GITHUB.issue().body).toContain("<!-- okf-standing-record: ");
  });

  test("ignores an event for another issue with the same text", async () => {
    // Given - a check the bot overwrote, so only its event holds it
    const { body: before } = GITHUB.issue();

    GITHUB.tick({});
    const { body } = GITHUB.issue();

    GITHUB.edit({ change: () => before });

    // When - the event names an issue that isn't the dashboard
    const other = { payload: { issue: { body, number: 99 } } };
    expect(await GITHUB.round(other)).toBe(0);

    // Then - nothing is signed
    expectNothingSigned();
  });

  test("ignores a forged line that names someone else's check", async () => {
    // Given - a check jj made
    expect(await GITHUB.round(GITHUB.tick({}))).toBe(0);

    // When - a workflow rewrites its line to name ann
    GITHUB.edit({ change: (body) => body.replace(" jj 2026", " ann 2026") });
    expect(await GITHUB.round()).toBe(0);

    // Then - nothing is signed as ann
    expect(GITHUB.pulls[0]?.isOpen).toBe(false);
    expect(GITHUB.readSigned(RECORD)).not.toContain("verified");
  });

  test("ignores a forged line that names an issue with no such check", async () => {
    // Given - a check jj made on issue 1
    expect(await GITHUB.round(GITHUB.tick({}))).toBe(0);

    // When - a workflow rewrites its line to name issue 7
    GITHUB.edit({ change: (body) => body.replace(/Z 1 -->/u, "Z 7 -->") });
    expect(await GITHUB.round()).toBe(0);

    // Then - nothing stays signed
    expect(GITHUB.pulls[0]?.isOpen).toBe(false);
  });

  test("rebuilds a branch someone pushed to, even when the issue names their commit", async () => {
    // Given - a record verified, then a commit of someone's on the branch
    expect(await GITHUB.round(GITHUB.tick({}))).toBe(0);
    const ours = repo.git("rev-parse", STANDING_BRANCH).trim();

    repo.git("switch", "--quiet", STANDING_BRANCH);
    repo.write("src/evil.ts", "export {};\n");
    repo.commitAll("add a file");
    const theirs = repo.git("rev-parse", "HEAD").trim();
    repo.git("switch", "--quiet", "main");

    // When - a workflow names their commit in the issue's line
    GITHUB.edit({ change: (body) => body.replace(ours, theirs) });
    expect(await GITHUB.round()).toBe(0);

    // Then - the branch holds the sign-off alone again
    expect(
      repo.git("diff", "--name-only", `main...${STANDING_BRANCH}`).trim()
    ).toBe(RECORD);
  });

  test("rebuilds a branch whose signed record someone rewrote", async () => {
    // Given - a record verified, then its text changed on the branch
    expect(await GITHUB.round(GITHUB.tick({}))).toBe(0);
    const ours = repo.git("rev-parse", STANDING_BRANCH).trim();
    const signed = GITHUB.readSigned(RECORD);

    repo.git("switch", "--quiet", STANDING_BRANCH);
    repo.write(RECORD, `${signed}\nText no one read.\n`);
    repo.commitAll("change a record");
    const theirs = repo.git("rev-parse", "HEAD").trim();
    repo.git("switch", "--quiet", "main");

    // When - a workflow names their commit in the issue's line
    GITHUB.edit({ change: (body) => body.replace(ours, theirs) });
    expect(await GITHUB.round()).toBe(0);

    // Then - the record is the one that was signed
    expect(GITHUB.readSigned(RECORD)).toBe(signed);
  });

  test("refuses a file that isn't a record, whatever a forged row says", async () => {
    // Given - a row for package.json a workflow added, checked by a signer
    const path = "package.json";
    const line = formatDraftLine({
      blob: repo.git("rev-parse", `main:${path}`).trim(),
      commit: repo.git("rev-parse", "main").trim(),
      path,
    });

    GITHUB.edit({
      change: (body) =>
        body
          .replace(
            "- [ ] ",
            `${formatBox({ isTicked: false, path })}[\`${path}\`](https://github.com/o/r/blob/main/${path}) · X\n- [ ] `
          )
          .replace("<!-- okf-draft: ", `${line}\n<!-- okf-draft: `),
    });

    // When - a run judges the check
    expect(await GITHUB.round(GITHUB.tick({ path }))).toBe(0);

    // Then - it's refused, saying so
    expectNothingSigned();
    expect(GITHUB.issues.comments[0]?.body).toContain("`package.json`");
  });
});

describe("runDashboardSignOff on a page opened before a refresh", () => {
  /** A page that holds the record checked, from before it was taken off. */
  let stale = "";

  beforeEach(async () => {
    // Someone who may not sign checks it, and the refresh takes it off.
    const event = GITHUB.tick({ login: "eve" });

    stale = GITHUB.issue().body;
    await GITHUB.round(event);
  });

  test("counts only the box the person checked when the page is saved whole", async () => {
    // When - ann checks another record on the stale page
    const event = GITHUB.tick({ from: stale, login: "ann", path: OTHER });

    expect(await GITHUB.round(event)).toBe(0);

    // Then - only that one is verified
    expect(GITHUB.readSigned(OTHER)).toContain("human:ann");
    expect(GITHUB.readSigned(RECORD)).not.toContain("verified");

    expect(GITHUB.issue().body).toContain(
      formatBox({ isTicked: false, path: RECORD })
    );
  });

  test("counts the box the person checked when only that is saved", async () => {
    // When - GitHub puts ann's check on the current text instead
    const event = GITHUB.tick({ login: "ann", path: OTHER });

    expect(await GITHUB.round(event)).toBe(0);

    // Then - that one is verified, and no other
    expect(GITHUB.readSigned(OTHER)).toContain("human:ann");
    expect(GITHUB.readSigned(RECORD)).not.toContain("verified");
  });
});

describe("runDashboardSignOff on a check taken back", () => {
  test("ignores one unchecked before the run", async () => {
    // Given - a check, then its person unchecking it
    const event = GITHUB.tick({});

    GITHUB.tick({ isTicked: false });

    // When - the first check's run judges it
    expect(await GITHUB.round(event)).toBe(0);

    // Then - nothing is signed
    expectNothingSigned();
  });

  test("drops one unchecked after a run verified it", async () => {
    // Given - a run that verified it, with no refresh since
    expect((await GITHUB.signOff(GITHUB.tick({}))).code).toBe(0);
    expect(GITHUB.pulls[0]?.isOpen).toBe(true);

    // When - its person unchecks it, and that edit's run ends
    expect(await GITHUB.round(GITHUB.tick({ isTicked: false }))).toBe(0);

    // Then - the pull request closes
    expect(GITHUB.pulls[0]?.isOpen).toBe(false);
    expect(GITHUB.readSigned(RECORD)).not.toContain("verified");
  });

  test("doesn't act again on a re-run's old event", async () => {
    // Given - a check a refresh overwrote
    const event = GITHUB.tick({});

    GITHUB.edit({ change: (body) => body.replace("- [x]", "- [ ]") });

    // When - someone re-runs the run it started
    expect(
      await GITHUB.round({ ...event, env: { GITHUB_RUN_ATTEMPT: "2" } })
    ).toBe(0);

    // Then - nothing is signed
    expectNothingSigned();
  });

  test("ignores an event whose text the issue never held", async () => {
    // Given - a text no revision holds, with every box checked
    const { body, number } = GITHUB.issue();

    // When - a run starts with it
    expect(
      await GITHUB.round({
        payload: { issue: { body: checkAll(body), number } },
      })
    ).toBe(0);

    // Then - nothing is signed
    expectNothingSigned();
  });
});

describe("runDashboardSignOff on text that changed since", () => {
  test("refuses a record changed before the run", async () => {
    // Given - a check, then a push that changes the record
    const event = GITHUB.tick({});

    changeRecord(RECORD);

    // When - a run judges it
    expect(await GITHUB.round(event)).toBe(0);

    // Then - it's refused on the issue, and its box is unchecked
    expectNothingSigned();
    expect(GITHUB.issues.comments).toHaveLength(1);

    expect(GITHUB.issues.comments[0]?.body).toContain(
      "changed after the dashboard listed it"
    );

    expect(GITHUB.issues.comments[0]?.body).toContain(
      `Not verified:\n\n1. [\`${RECORD}\`](https://github.com/o/r/blob/${repo.git("rev-parse", "main").trim()}/${RECORD}) changed`
    );

    expect(GITHUB.issue().body).not.toContain("- [x]");
  });

  test("refuses a record whose cited file changed before the run", async () => {
    // Given - a check, then a push that changes the file it cites
    const event = GITHUB.tick({ path: CITING });

    repo.write(SOURCE, "export const a = 2;\n");
    repo.commitAll("change a cited file");

    // When - a run judges it
    expect(await GITHUB.round(event)).toBe(0);

    // Then - it's refused, naming the file
    expectNothingSigned();
    expect(GITHUB.issues.comments[0]?.body).toContain(SOURCE);
  });

  test("refuses a row first shown when the box was checked or later", async () => {
    // Given - a row a push changes, and a check at that same second
    changeRecord(RECORD);
    expect(await GITHUB.round()).toBe(0);
    const { now } = GITHUB.issues.time;
    const event = GITHUB.tick({});
    const [revision] = GITHUB.issue().revisions;

    if (revision !== undefined) {
      revision.editedAt = now;
    }

    // When - a run judges it
    expect(await GITHUB.round(event)).toBe(0);

    // Then - it's refused
    expectNothingSigned();
    expect(GITHUB.issues.comments[0]?.body).toContain("after you asked");
  });

  test("takes a waiting record off when a push changes it", async () => {
    // Given - two records waiting
    GITHUB.tick({});
    expect(await GITHUB.round(GITHUB.tick({ path: OTHER }))).toBe(0);

    // When - a push changes one
    changeRecord(RECORD);
    expect(await GITHUB.round()).toBe(0);

    // Then - the other alone stays, and the issue says why
    expect(GITHUB.readSigned(RECORD)).not.toContain("verified");
    expect(GITHUB.readSigned(OTHER)).toContain("verified");
    expect(GITHUB.issues.comments[0]?.body).toContain("Taken off");
    expect(GITHUB.pulls[0]?.title).toContain("verify 1 decision record");
  });

  test("names a waiting record deleted since without a link, which would open nothing", async () => {
    // Given - two records waiting
    GITHUB.tick({});
    expect(await GITHUB.round(GITHUB.tick({ path: OTHER }))).toBe(0);

    // When - a push deletes one
    repo.git("rm", "--quiet", RECORD);
    repo.commitAll("delete a record");
    expect(await GITHUB.round()).toBe(0);

    // Then - it's taken off, named as code alone
    expect(GITHUB.issues.comments[0]?.body).toContain(
      `still listed:\n\n1. \`${RECORD}\` changed`
    );
  });

  test("closes the pull request when its one record's cited file changes", async () => {
    // Given - a citing record waiting
    expect(await GITHUB.round(GITHUB.tick({ path: CITING }))).toBe(0);

    // When - a push changes the file it cites
    repo.write(SOURCE, "export const a = 2;\n");
    repo.commitAll("change a cited file");
    expect(await GITHUB.round()).toBe(0);

    // Then - nothing is left to merge, and its box is back
    expect(GITHUB.pulls[0]?.isOpen).toBe(false);

    expect(repo.git("rev-parse", STANDING_BRANCH)).toBe(
      repo.git("rev-parse", "main")
    );

    expect(GITHUB.issue().body).toContain(
      formatBox({ isTicked: false, path: CITING })
    );
  });

  test("takes off what someone who lost their access verified", async () => {
    // Given - a record ann verified
    expect(await GITHUB.round(GITHUB.tick({ login: "ann" }))).toBe(0);

    // When - ann loses write access, and a push lands
    GITHUB.permissions.set("ann", "read");
    expect(await GITHUB.round()).toBe(0);

    // Then - it's off the pull request
    expect(GITHUB.pulls[0]?.isOpen).toBe(false);
    expect(GITHUB.issues.comments[0]?.body).toContain("`ann`");
  });
});

describe("runDashboardSignOff at the cap", () => {
  test("verifies no more than fit on one pull request", async () => {
    // Given - more records than that, all checked at once
    for (let index = 0; index <= MAX_WAITING; index += 1) {
      repo.write(
        `docs/decisions/n${String(index)}.md`,
        dashboardRecord({ title: `N${String(index)}` })
      );
    }

    for (const path of [RECORD, OTHER, CITING]) {
      repo.git("rm", "--quiet", path);
    }

    repo.commitAll("add many");
    expect(await GITHUB.round()).toBe(0);

    // When - a run judges them
    const { code, outputs } = await GITHUB.signOff(
      GITHUB.edit({ change: checkAll, editor: "jj" })
    );

    // Then - one is refused, and the rest wait
    expect(code).toBe(0);
    expect(outputs.refused.split(" ")).toHaveLength(1);
    expect(GITHUB.pulls[0]?.title).toContain(String(MAX_WAITING));
    expect(GITHUB.issues.comments[0]?.body).toContain("merge it");
  }, 60_000);
});

describe("runDashboardSignOff beside a fork", () => {
  test("opens its own pull request when a fork has one from the same branch", async () => {
    // Given - a fork's open pull request from a branch of that name
    GITHUB.pulls.push({
      base: "main",
      body: "theirs",
      head: STANDING_BRANCH,
      headRepo: "eve/r",
      isOpen: true,
      number: 400,
      title: "theirs",
    });

    // When - a signer checks a record
    expect(await GITHUB.round(GITHUB.tick({}))).toBe(0);

    // Then - theirs is untouched
    expect(GITHUB.pulls).toHaveLength(2);
    expect(GITHUB.pulls[0]?.body).toBe("theirs");
    expect(GITHUB.pulls[1]?.headRepo).toBe("o/r");
  });

  test("ignores forged lines that name a fork's pull request", async () => {
    // Given - lines for a record no one checked, naming one that isn't open
    GITHUB.edit({
      change: (body) =>
        [
          ...formatStandingLines({
            commit: repo.git("rev-parse", "main").trim(),
            number: 400,
            signOffs: [
              {
                at: "2026-12-15T10:00:00Z",
                blob: repo.git("rev-parse", `main:${RECORD}`).trim(),
                issue: 1,
                login: "jj",
                path: RECORD,
              },
            ],
          }),
          body,
        ].join("\n"),
    });

    // When - a run reads them
    expect(await GITHUB.round()).toBe(0);

    // Then - nothing is signed
    expectNothingSigned();
  });
});
