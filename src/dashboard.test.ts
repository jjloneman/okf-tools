import { describe, expect, test } from "vitest";

import {
  DASHBOARD_CONFIG,
  dashboardRecord,
  SIGNERS,
  SOURCE,
} from "#test/dashboard";
import {
  type FakeIssue,
  ISSUES_ENV,
  ISSUES_ROUTE,
  useFakeIssues,
} from "#test/issues";
import { useOutput } from "#test/output";
import { unwrap, useTestRepo, VERIFIED_BY } from "#test/repo";

import { buildBundleContext } from "./cli/context.ts";
import { DASHBOARD_MARKER, DASHBOARD_TITLE } from "./dashboard-text.ts";
import { runDashboard } from "./dashboard.ts";
import { readLocalObjectIds } from "./git-objects.ts";
import { toGitBlobId } from "./github-contents.ts";
import { readDraftLines } from "./sign-off-lines.ts";
import { checkCitedSources } from "./sign-off-sources.ts";

/** The record each test edits. */
const RECORD = "docs/decisions/a.md";

/** The current test's fake GitHub. */
const ISSUES = useFakeIssues();

/** The lines each run prints, and the output that keeps them. */
const { data, errors, infos, output } = useOutput();

/** The current test's scratch repo. */
const { repo } = useTestRepo(DASHBOARD_CONFIG);

/** Commit a record's text, or an edit of it, and give its commit. */
function commitRecord(text: string, filePath = RECORD): string {
  repo.write(filePath, text);
  repo.commitAll("edit a record");

  return repo.git("rev-parse", "HEAD").trim();
}

/** Read the commit a record's line in an issue names. */
function readCommit(issue: FakeIssue, filePath = RECORD): string | undefined {
  return unwrap(readDraftLines(issue.body)).lines.get(filePath)?.commit;
}

/** Run the dashboard on the test's repo against the fake GitHub. */
function runAgainst(
  params: {
    /** The job's environment, over the fake's. @example `{}` */
    env?: Readonly<Record<string, string | undefined>>;

    /** Whether each row has a box. @example true */
    hasBoxes?: boolean;

    /** Whether to print the text alone. @example true */
    isDryRun?: boolean;
  } = {}
): Promise<number> {
  const { env = ISSUES_ENV, hasBoxes = false, isDryRun = false } = params;

  return runDashboard({
    context: unwrap(
      buildBundleContext({ bundles: [], cwd: repo.root, output })
    ),
    displayNames: {},
    env,
    fetch: ISSUES.fetch,
    hasBoxes,
    isDryRun,
    output,
    signers: SIGNERS,
  });
}

describe("runDashboard", () => {
  test("opens one issue, leaves it while nothing changes, closes it, then opens it again", async () => {
    // Given - a record no one verified, and the bot's version pull request
    ISSUES.open({ body: DASHBOARD_MARKER, isPullRequest: true });
    commitRecord(dashboardRecord({ status: "draft" }));

    // When - running twice, with a commit that touches no record between
    expect(await runAgainst()).toBe(0);
    repo.write("README.md", "# R\n");
    repo.commitAll("edit the readme");
    expect(await runAgainst()).toBe(0);

    // Then - one issue, written once
    const issue = ISSUES.get(2);

    expect(ISSUES.writes).toStrictEqual([`POST ${ISSUES_ROUTE}`]);
    expect(issue).toMatchObject({ isOpen: true, title: DASHBOARD_TITLE });
    expect(issue.body).toContain("## 📝 1 record to verify");

    expect(infos).toStrictEqual([
      "Opened the dashboard; 1 record needs verifying. https://github.com/o/r/issues/2",
      "Nothing to update; 1 record needs verifying. https://github.com/o/r/issues/2",
    ]);

    // When - the record is verified
    commitRecord(dashboardRecord({ by: [VERIFIED_BY] }));
    expect(await runAgainst()).toBe(0);

    // Then - the issue says so and closes, in one request
    expect(issue).toMatchObject({ isOpen: false, stateReason: "completed" });
    expect(issue.body).toContain("## ✅ Every record is verified");
    expect(ISSUES.writes).toHaveLength(2);

    // When - two records wait
    commitRecord(dashboardRecord({}), "docs/decisions/b.md");
    commitRecord(dashboardRecord({}), "docs/decisions/c.md");
    expect(await runAgainst()).toBe(0);

    // Then - the same issue opens again
    expect(ISSUES.list).toHaveLength(2);
    expect(issue).toMatchObject({ isOpen: true, stateReason: undefined });

    expect(infos.slice(2)).toStrictEqual([
      "Updated the dashboard; no record needs verifying. https://github.com/o/r/issues/2",
      "Updated the dashboard; 2 records need verifying. https://github.com/o/r/issues/2",
    ]);
  });

  test("adds boxes for a dry run, then takes them off when they're turned off", async () => {
    // Given - a record that needs verifying
    commitRecord(dashboardRecord({}));

    // When - printing the text, then opening the issue, with boxes
    expect(await runAgainst({ hasBoxes: true, isDryRun: true })).toBe(0);
    expect(await runAgainst({ hasBoxes: true })).toBe(0);

    // Then - each has one
    expect(data.join("\n")).toContain("- [ ] <!-- okf-box:");
    expect(ISSUES.get(1).body).toContain("- [ ] <!-- okf-box:");

    // When - a run follows with boxes off
    expect(await runAgainst()).toBe(0);

    // Then - the same issue has none
    expect(ISSUES.get(1).body).not.toContain("okf-box");
    expect(ISSUES.list).toHaveLength(1);
  });

  test("keeps no check from an issue a person edited", async () => {
    // Given - an issue with boxes, and a person's edit of more than a box
    commitRecord(dashboardRecord({}));
    expect(await runAgainst({ hasBoxes: true })).toBe(0);

    ISSUES.edit({
      body: ISSUES.get(1).body.replace("- [ ]", "- [x]").concat("\nHi"),
      editor: "jj",
      number: 1,
    });

    // When - a run follows with nothing from the sign-off job
    expect(await runAgainst({ hasBoxes: true })).toBe(0);

    // Then - a new issue, its box unchecked
    expect(ISSUES.get(2).body).toContain("- [ ] <!-- okf-box:");
  });

  test("opens no issue while nothing waits", async () => {
    // Given - a verified record
    commitRecord(dashboardRecord({ by: [VERIFIED_BY] }));

    // When - running
    const code = await runAgainst();

    // Then - nothing written
    expect(code).toBe(0);
    expect(ISSUES.writes).toStrictEqual([]);

    expect(infos).toStrictEqual([
      "Nothing to update; no record needs verifying.",
    ]);
  });

  test("keeps the issue open while a record can't be read", async () => {
    // Given - a record that waits, then one broken in its place
    commitRecord(dashboardRecord({}));
    await runAgainst();
    commitRecord("---\ntype: [\n---\n\n# A\n");

    // When - running
    expect(await runAgainst()).toBe(0);

    // Then - it names what it couldn't read
    expect(ISSUES.get(1).isOpen).toBe(true);
    expect(ISSUES.get(1).body).toContain("- `docs/decisions/a.md: ");

    expect(infos.at(-1)).toBe(
      "Updated the dashboard; no record needs verifying, and 1 couldn't be read. https://github.com/o/r/issues/1"
    );
  });

  test("keeps each line's commit until its record or a cited file changes", async () => {
    // Given - a record that cites a file, listed at its first commit
    const text = dashboardRecord({ cites: true });

    repo.write(SOURCE, "export const a = 1;\n");

    const first = commitRecord(text);

    await runAgainst();

    // When - another record joins the list
    commitRecord(dashboardRecord({}), "docs/decisions/b.md");
    await runAgainst();

    // Then - the first one's line still names its commit
    const issue = ISSUES.get(1);

    expect(readCommit(issue)).toBe(first);

    // When - the cited file changes
    repo.write(SOURCE, "export const a = 2;\n");
    repo.commitAll("change the cited file");
    await runAgainst();

    // Then - its line names the commit that did
    const second = repo.git("rev-parse", "HEAD").trim();

    expect(readCommit(issue)).toBe(second);

    // When - the record itself changes
    const third = commitRecord(text.replace("Body", "New body"));

    await runAgainst();

    // Then - its line names that commit, and the other's still its own
    expect(readCommit(issue)).toBe(third);
    expect(readCommit(issue, "docs/decisions/b.md")).not.toBe(third);
  });

  test("writes only lines okf sign-off's cited-file check takes", async () => {
    // Given - a record listed, then its cited file and another record changed
    const text = dashboardRecord({ cites: true });

    repo.write(SOURCE, "export const a = 1;\n");
    commitRecord(text);
    await runAgainst();
    repo.write(SOURCE, "export const a = 2;\n");

    const head = commitRecord(dashboardRecord({}), "docs/decisions/b.md");

    await runAgainst();

    // When - checking its lines at the commit listed, as a sign-off does
    const { lines } = unwrap(readDraftLines(ISSUES.get(1).body));
    const checked = await checkCitedSources({
      bundleDirs: ["docs/decisions"],
      client: {
        readObjectIds: (expressions) =>
          Promise.resolve({
            isOk: true,
            value: readLocalObjectIds({ expressions, repoRoot: repo.root }),
          }),
      },
      files: new Map(
        [...lines.keys()].map((filePath) => {
          const bytes = Buffer.from(repo.read(filePath));

          return [filePath, { bytes, sha: toGitBlobId(bytes), type: "file" }];
        })
      ),
      head,
      retry: "try again",
      targets: [...lines.values()],
    });

    // Then - it refuses none
    expect(checked).toStrictEqual({
      refused: [],
      unchanged: [RECORD, "docs/decisions/b.md"],
    });
  });

  test("replaces an issue a person edited, trusting none of its lines", async () => {
    // Given - a listed record, and a person's edit that keeps its line
    commitRecord(dashboardRecord({}));
    await runAgainst();

    const { body } = ISSUES.get(1);

    ISSUES.edit({ body: `mine\n${body}`, editor: "ann", number: 1 });
    repo.write("README.md", "# R\n");
    repo.commitAll("edit the readme");
    ISSUES.writes.length = 0;

    // When - running
    expect(await runAgainst()).toBe(0);

    // Then - a new issue first, then the old one closed with no list
    expect(ISSUES.writes).toStrictEqual([
      `POST ${ISSUES_ROUTE}`,
      `PATCH ${ISSUES_ROUTE}/1`,
    ]);

    expect(ISSUES.get(1)).toMatchObject({
      body: "This list moved to #2.",
      isOpen: false,
      stateReason: "not_planned",
    });

    // And - its lines start at the commit it lists
    expect(readCommit(ISSUES.get(2))).toBe(
      repo.git("rev-parse", "HEAD").trim()
    );

    expect(infos.at(-1)).toBe(
      "Moved the dashboard to a new issue; 1 record needs verifying. https://github.com/o/r/issues/2"
    );
  });

  test.each([
    { body: `list\n${DASHBOARD_MARKER}\nmy note`, edit: "adds a note below" },
    { body: "mine", edit: "replaces the whole text" },
  ])(
    "replaces an issue whose marker is gone once a person $edit",
    async ({ body }) => {
      // Given - a listed record, and the edit
      commitRecord(dashboardRecord({}));
      await runAgainst();
      ISSUES.edit({ body, editor: "ann", number: 1 });

      // When - running twice
      await runAgainst();
      await runAgainst();

      // Then - one new issue, and the old one closed, pointing to it
      expect(ISSUES.list).toHaveLength(2);
      expect(ISSUES.get(2)).toMatchObject({ isOpen: true });

      expect(ISSUES.get(1)).toMatchObject({
        body: "This list moved to #2.",
        isOpen: false,
        stateReason: "not_planned",
      });
    }
  );

  test("retires an edited issue with nothing to list", async () => {
    // Given - an edited issue, and every record verified since
    commitRecord(dashboardRecord({}));
    await runAgainst();

    ISSUES.edit({
      body: `mine\n${ISSUES.get(1).body}`,
      editor: "ann",
      number: 1,
    });

    commitRecord(dashboardRecord({ by: [VERIFIED_BY] }));

    // When - running twice
    await runAgainst();
    await runAgainst();

    // Then - it closes with no marker, and no run takes it up again
    expect(ISSUES.get(1)).toMatchObject({
      isOpen: false,
      stateReason: "completed",
    });

    expect(ISSUES.get(1).body).not.toContain(DASHBOARD_MARKER);

    expect(infos.slice(1)).toStrictEqual([
      "Closed the dashboard; no record needs verifying.",
      "Nothing to update; no record needs verifying.",
    ]);
  });

  test("keeps the newest of two a failed run left", async () => {
    // Given - the list, and an older copy of it still marked
    ISSUES.open({ body: `old\n${DASHBOARD_MARKER}` });
    ISSUES.open({ body: `new\n${DASHBOARD_MARKER}` });
    commitRecord(dashboardRecord({}));

    // When - running
    expect(await runAgainst()).toBe(0);

    // Then - the newest holds the list, and the older points to it
    expect(ISSUES.get(2).body).toContain("1 record to verify");

    expect(ISSUES.get(1)).toMatchObject({
      body: "This list moved to #2.",
      isOpen: false,
    });
  });

  test.each([
    { description: "listing the issues", route: `GET ${ISSUES_ROUTE}` },
    { description: "reading the history", route: "POST /graphql" },
    { description: "editing the issue", route: `PATCH ${ISSUES_ROUTE}/2` },
    { description: "closing the older one", route: `PATCH ${ISSUES_ROUTE}/1` },
  ])("fails with why when GitHub refuses $description", async ({ route }) => {
    // Given - two marked issues, and GitHub refusing one call
    ISSUES.open({ body: `old\n${DASHBOARD_MARKER}` });
    ISSUES.open({ body: `new\n${DASHBOARD_MARKER}` });
    commitRecord(dashboardRecord({}));
    ISSUES.failing.set(route, 403);

    // When - running
    const code = await runAgainst();

    // Then - the call that failed
    expect(code).toBe(1);

    expect(errors).toStrictEqual([
      expect.stringMatching(/^Couldn't update the dashboard: .*403/u),
    ]);
  });

  test("fails outside GitHub Actions, and for a repo it can't read", async () => {
    // Given - no token, then an uncommitted record
    commitRecord(dashboardRecord({}));

    // When - running each
    const noToken = await runAgainst({ env: {} });

    repo.write("docs/decisions/b.md", dashboardRecord({}));

    const dirty = await runAgainst();

    // Then - what each needs
    expect([noToken, dirty]).toStrictEqual([1, 1]);

    expect(errors).toStrictEqual([
      "Couldn't update the dashboard: GITHUB_TOKEN and GITHUB_REPOSITORY must be set",
      expect.stringContaining("uncommitted changes"),
    ]);
  });

  test.each([
    {
      description: "outside Actions",
      env: {},
      url: "https://github.com/OWNER/REPO/blob/",
    },
    {
      description: "on another server",
      env: { ...ISSUES_ENV, GITHUB_SERVER_URL: "https://git.example.com/" },
      url: "https://git.example.com/o/r/blob/",
    },
  ])(
    "prints the text and writes nothing in a dry run $description",
    async ({ env, url }) => {
      // Given - a record that waits
      commitRecord(dashboardRecord({}));

      // When - running dry
      const code = await runAgainst({ env, isDryRun: true });

      // Then - the issue's text alone
      expect(code).toBe(0);
      expect(ISSUES.writes).toStrictEqual([]);
      expect(data).toHaveLength(1);
      expect(data[0]).toContain(url);
      expect(infos).toStrictEqual([]);
    }
  );
});
