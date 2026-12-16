import { describe, expect, test } from "vitest";

import { useOutput } from "#test/output";
import { unwrap, useTestRepo } from "#test/repo";
import {
  CHECK_PATH,
  DASHBOARD,
  DASHBOARD_PATH,
  failingStamp,
  FAKE_STAMP,
  fakeStamp,
  INVALID_TEXT,
  NO_STAMP,
  NOT_ASKED,
  PAIRED_CHECK_INPUTS,
  renderCheck,
  renderDashboard,
  renderSignOff,
  SIGN_OFF_PATH,
  WORKFLOWS,
} from "#test/workflows";

import {
  checkCallers,
  planCallers,
  readCallerTargets,
  type WorkflowsAsk,
} from "./init-workflows.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** The lines each test's run prints. */
const { errors, infos, output } = useOutput();

/** A workflow of the repo's own that calls okf-dashboard.yml. */
const OWN_CALLER =
  "jobs:\n  d:\n    uses: jjloneman/okf-tools/.github/workflows/okf-dashboard.yml@abc\n";

/** Read what both runs take from the scratch repo, with the fake stamp. */
function readParams(
  ask: WorkflowsAsk
): Pick<
  Parameters<typeof planCallers>[0],
  "readStamp" | "repoRoot" | "targets"
> {
  return {
    readStamp: fakeStamp,
    repoRoot: repo.root,
    targets: unwrap(readCallerTargets({ ask, repoRoot: repo.root })),
  };
}

/** Check the scratch repo's callers, as `okf init --check` does. */
function runCheck(ask: WorkflowsAsk): boolean {
  return checkCallers({ ask, output, ...readParams(ask) });
}

/** Plan the scratch repo's callers, as `okf init` does. */
function runPlan(ask: WorkflowsAsk): ReturnType<typeof planCallers> {
  return planCallers({ ask, output, ...readParams(ask) });
}

describe("planCallers for the dashboard", () => {
  test.each([
    { branch: "main", description: "no remote", remoteHead: undefined },
    {
      branch: "release/next",
      description: "the remote's default branch",
      remoteHead: "refs/remotes/origin/release/next",
    },
  ])(
    "writes its caller alone, on a push to $branch, with $description",
    ({ branch, remoteHead }) => {
      // Given - a repo, with or without a remote's default branch
      if (remoteHead !== undefined) {
        repo.git("symbolic-ref", "refs/remotes/origin/HEAD", remoteHead);
      }

      // When - planning with --dashboard
      const plan = runPlan(DASHBOARD);

      // Then - the dashboard caller for that branch, named, and no other
      expect(plan).toStrictEqual({
        isOk: true,
        value: [
          {
            filePath: DASHBOARD_PATH,
            isNew: true,
            text: renderDashboard().replace("- main", `- ${branch}`),
          },
        ],
      });

      expect(infos).toStrictEqual([
        `The dashboard will update on each push to ${branch}; if that isn't the default branch, change it in ${DASHBOARD_PATH}.`,
      ]);
    }
  );

  test("refreshes the caller it wrote with no flag, keeping its branches", () => {
    // Given - a caller from another release, on two branches, with a version
    // and an added trigger
    repo.write(
      DASHBOARD_PATH,
      renderDashboard({ "node-version": "24", "okf-version": "1.0.0" })
        .replace(FAKE_STAMP.commit, "f".repeat(40))
        .replace("- main", "- trunk\n      - next")
        .replace("  workflow_dispatch:", "  issues: {}\n  workflow_dispatch:")
    );

    // When - planning with no flag
    const plan = runPlan(NOT_ASKED);

    // Then - this release's pin and version, the same branches and Node
    // version, and only okf's triggers
    expect(plan).toStrictEqual({
      isOk: true,
      value: [
        {
          filePath: DASHBOARD_PATH,
          isNew: false,
          text: renderDashboard({
            "node-version": "24",
            "okf-version": "1.0.0",
          }).replace("- main", "- trunk\n      - next"),
        },
      ],
    });

    expect(infos).toStrictEqual([]);
  });

  test("names all three callers it leaves as they are with no release stamp", () => {
    // Given - every caller okf init writes, and a build with no stamp
    repo.write(CHECK_PATH, renderCheck(PAIRED_CHECK_INPUTS));
    repo.write(DASHBOARD_PATH, renderDashboard());
    repo.write(SIGN_OFF_PATH, renderSignOff());

    // When - planning with no flag
    const plan = planCallers({
      ask: NOT_ASKED,
      output,
      ...readParams(NOT_ASKED),
      readStamp: failingStamp,
    });

    // Then - nothing written, the three listed as prose
    expect(plan).toStrictEqual({ isOk: true, value: [] });

    expect(infos).toStrictEqual([
      `Left ${CHECK_PATH}, ${SIGN_OFF_PATH}, and ${DASHBOARD_PATH} as they are: ${NO_STAMP}`,
    ]);
  });

  test("refuses --dashboard with no release stamp", () => {
    // Given - a build with no stamp

    // When - planning with --dashboard
    const plan = planCallers({
      ask: DASHBOARD,
      output,
      ...readParams(DASHBOARD),
      readStamp: failingStamp,
    });

    // Then - a refusal
    expect(plan).toStrictEqual({
      isOk: false,
      reason: `${NO_STAMP} Nothing was written.`,
    });
  });

  test.each([
    {
      ask: DASHBOARD,
      description: "a hand-written caller beside its own",
      expected: [
        expect.stringContaining("on each push to main"),
        `.github/workflows/mine.yml also calls okf-dashboard.yml, so both run; remove its job once ${DASHBOARD_PATH} is committed.`,
      ],
    },
    {
      ask: WORKFLOWS,
      description: "nothing of it when it keeps no dashboard caller",
      expected: [],
    },
  ])("names $description", ({ ask, expected }) => {
    // Given - the repo's own workflow calling okf-dashboard.yml
    repo.write(".github/workflows/mine.yml", OWN_CALLER);

    // When - planning
    runPlan(ask);

    // Then - the file named only beside a caller that would run it twice
    expect(infos).toStrictEqual(expected);
  });
});

describe("checkCallers for the dashboard", () => {
  test("passes a current caller beside a current check caller", () => {
    // Given - both, the dashboard's on a branch git doesn't name
    repo.write(CHECK_PATH, renderCheck());
    repo.write(DASHBOARD_PATH, renderDashboard().replace("- main", "- trunk"));

    // When - checking with no flag
    const isCurrent = runCheck(NOT_ASKED);

    // Then - current, saying so
    expect(isCurrent).toBe(true);
    expect(errors).toStrictEqual([]);

    expect(infos).toStrictEqual([
      `${CHECK_PATH} is up to date.`,
      `${DASHBOARD_PATH} is up to date.`,
    ]);
  });

  test.each([
    {
      ask: DASHBOARD,
      description: "a missing caller --dashboard asks for",
      error: `${DASHBOARD_PATH} doesn't exist; run okf init --dashboard to write it.`,
      text: undefined,
    },
    {
      ask: NOT_ASKED,
      description: "a caller that names no branch",
      error: `${DASHBOARD_PATH} names no branch under \`on.push.branches\`, so no push starts it; fix it by hand, then run okf init again.`,
      text: renderDashboard().replace("\n      - main", " []"),
    },
    {
      ask: NOT_ASKED,
      description: "a caller it can't read back",
      error: `${DASHBOARD_PATH} should hold one job, which calls okf-dashboard.yml; fix it by hand, then run okf init again.`,
      text: INVALID_TEXT,
    },
    {
      ask: NOT_ASKED,
      description: "a caller that can't write issues",
      error: `${DASHBOARD_PATH} grants less than okf-tools ${FAKE_STAMP.version}'s okf-dashboard.yml needs (issues: write), so GitHub fails the run; run okf init to refresh it.`,
      text: renderDashboard().replace("issues: write", "issues: read"),
    },
  ])("fails $description", ({ ask, error, text }) => {
    // Given - the caller, if any
    if (text !== undefined) {
      repo.write(DASHBOARD_PATH, text);
    }

    // When - checking
    const isCurrent = runCheck(ask);

    // Then - not current, with why
    expect(isCurrent).toBe(false);
    expect(errors).toStrictEqual([error]);
  });
});
