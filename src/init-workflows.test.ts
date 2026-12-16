import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test, vi } from "vitest";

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
  renderSignOff,
  SIGN_OFF,
  SIGN_OFF_INPUTS,
  SIGN_OFF_PATH,
  WORKFLOWS,
} from "#test/workflows";

import type { Outcome } from "./outcome.ts";
import type { ReleaseStamp } from "./release-stamp.ts";

import {
  planCallers,
  readCallerTargets,
  type WorkflowsAsk,
} from "./init-workflows.ts";
import { CHECK_WORKFLOW, SIGN_OFF_WORKFLOW } from "./reusable-workflows.ts";
import { defaultChoices, renderCaller } from "./workflow-callers.ts";

/** What's read of a repo with no caller. */
const ABSENT = {
  check: { kind: "absent" },
  dashboard: { kind: "absent" },
  signOff: { kind: "absent" },
} as const;

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** The lines each test's run prints. */
const { infos, output } = useOutput();

/**
 * Link a caller in the scratch repo to a file in a new folder outside it.
 *
 * @returns the outside file's real path; remove its folder when done.
 */
function linkOutside(filePath: string): string {
  const outside = realpathSync(mkdtempSync(path.join(tmpdir(), "okf-out-")));
  const target = path.join(outside, "caller.yml");

  writeFileSync(target, "name: Outside\n");
  mkdirSync(path.join(repo.root, ".github/workflows"), { recursive: true });
  symlinkSync(target, path.join(repo.root, filePath));

  return target;
}

/** Run `planCallers` on the scratch repo, with a stamp reader spied on. */
function runPlan(params: {
  /** What the flags ask for. @example WORKFLOWS */
  ask: WorkflowsAsk;

  /** The stamp reader, the fake stamp's when left out. @example failingStamp */
  readStamp?: () => Outcome<ReleaseStamp>;
}): {
  /** The plan. @example `{ isOk: true, value: [] }` */
  plan: ReturnType<typeof planCallers>;

  /** The stamp reader, spied on. @example `vi.fn(fakeStamp)` */
  readStamp: () => Outcome<ReleaseStamp>;
} {
  const readStamp = vi.fn(params.readStamp ?? fakeStamp);
  const plan = planCallers({
    ask: params.ask,
    output,
    readStamp,
    repoRoot: repo.root,
    targets: unwrap(
      readCallerTargets({ ask: params.ask, repoRoot: repo.root })
    ),
  });

  return { plan, readStamp };
}

describe("planCallers", () => {
  test("writes nothing, and reads no stamp, when nothing asks for a caller", () => {
    // Given - no flag, and no caller

    // When - planning
    const { plan, readStamp } = runPlan({ ask: NOT_ASKED });

    // Then - no writes, and the stamp left unread
    expect(plan).toStrictEqual({ isOk: true, value: [] });
    expect(readStamp).not.toHaveBeenCalled();
    expect(infos).toStrictEqual([]);
  });

  test("writes the default check caller for --workflows", () => {
    // Given - no caller

    // When - planning with --workflows
    const { plan } = runPlan({ ask: WORKFLOWS });

    // Then - the default check caller, new
    expect(plan).toStrictEqual({
      isOk: true,
      value: [{ filePath: CHECK_PATH, isNew: true, text: renderCheck() }],
    });

    expect(infos).toStrictEqual([]);
  });

  test("writes both callers for --sign-off-environment", () => {
    // Given - no caller

    // When - planning with --sign-off-environment
    const { plan } = runPlan({ ask: SIGN_OFF });

    // Then - a check caller offering the checkbox, and the sign-off caller
    expect(plan).toStrictEqual({
      isOk: true,
      value: [
        {
          filePath: CHECK_PATH,
          isNew: true,
          text: renderCheck(PAIRED_CHECK_INPUTS),
        },
        { filePath: SIGN_OFF_PATH, isNew: true, text: renderSignOff() },
      ],
    });

    expect(infos).toStrictEqual([]);
  });

  test("turns the checkbox on in a check caller when adding the sign-off caller", () => {
    // Given - the default check caller, with the checkbox off
    repo.write(CHECK_PATH, renderCheck());

    // When - planning with --sign-off-environment
    const { plan } = runPlan({ ask: SIGN_OFF });

    // Then - the check caller updated, saying so, and the sign-off caller new
    expect(plan).toStrictEqual({
      isOk: true,
      value: [
        {
          filePath: CHECK_PATH,
          isNew: false,
          text: renderCheck(PAIRED_CHECK_INPUTS),
        },
        { filePath: SIGN_OFF_PATH, isNew: true, text: renderSignOff() },
      ],
    });

    expect(infos).toStrictEqual([
      `Turned on review-comments and sign-off-checkbox in ${CHECK_PATH}, which the sign-off caller needs.`,
    ]);
  });

  test("leaves a check caller that offers the checkbox when adding the sign-off caller", () => {
    // Given - a check caller with the checkbox on already
    repo.write(CHECK_PATH, renderCheck(PAIRED_CHECK_INPUTS));

    // When - planning with --sign-off-environment
    const { plan } = runPlan({ ask: SIGN_OFF });

    // Then - only the sign-off caller written
    expect(plan).toStrictEqual({
      isOk: true,
      value: [{ filePath: SIGN_OFF_PATH, isNew: true, text: renderSignOff() }],
    });

    expect(infos).toStrictEqual([`${CHECK_PATH} is up to date.`]);
  });

  test("refreshes callers it wrote, keeping their choices, with no flag", () => {
    // Given - both callers, pinned to an older release, with their own names
    // and inputs
    const old = { commit: "f".repeat(40), version: "0.0.1" };
    const checkChoices = {
      ...defaultChoices({
        inputs: { ...PAIRED_CHECK_INPUTS, strict: true },
        workflow: CHECK_WORKFLOW,
      }),
      jobName: "Records",
      triggers: { push: { branches: ["main"] } },
    };

    const signOffChoices = {
      ...defaultChoices({
        inputs: { checkbox: true, environment: "mine" },
        workflow: SIGN_OFF_WORKFLOW,
      }),
      workflowName: "Sign",
    };

    repo.write(
      CHECK_PATH,
      renderCaller({
        choices: checkChoices,
        stamp: old,
        workflow: CHECK_WORKFLOW,
      })
    );

    repo.write(
      SIGN_OFF_PATH,
      renderCaller({
        choices: signOffChoices,
        stamp: old,
        workflow: SIGN_OFF_WORKFLOW,
      })
    );

    // When - planning with no flag
    const { plan } = runPlan({ ask: NOT_ASKED });

    // Then - both rewritten for the installed release, choices kept
    expect(plan).toStrictEqual({
      isOk: true,
      value: [
        {
          filePath: CHECK_PATH,
          isNew: false,
          text: renderCaller({
            choices: checkChoices,
            stamp: FAKE_STAMP,
            workflow: CHECK_WORKFLOW,
          }),
        },
        {
          filePath: SIGN_OFF_PATH,
          isNew: false,
          text: renderCaller({
            choices: signOffChoices,
            stamp: FAKE_STAMP,
            workflow: SIGN_OFF_WORKFLOW,
          }),
        },
      ],
    });
  });

  test("sets a new environment in the sign-off caller it wrote", () => {
    // Given - both callers, current
    repo.write(CHECK_PATH, renderCheck(PAIRED_CHECK_INPUTS));
    repo.write(SIGN_OFF_PATH, renderSignOff());

    // When - planning with another environment
    const { plan } = runPlan({
      ask: { ...SIGN_OFF, signOffEnvironment: "other" },
    });

    // Then - the sign-off caller rewritten for it
    expect(plan).toStrictEqual({
      isOk: true,
      value: [
        {
          filePath: SIGN_OFF_PATH,
          isNew: false,
          text: renderSignOff({ ...SIGN_OFF_INPUTS, environment: "other" }),
        },
      ],
    });
  });

  test("writes nothing for current callers, saying so", () => {
    // Given - both callers, current, one with Windows line breaks
    repo.write(CHECK_PATH, renderCheck(PAIRED_CHECK_INPUTS));
    repo.write(SIGN_OFF_PATH, renderSignOff().replaceAll("\n", "\r\n"));

    // When - planning with no flag
    const { plan } = runPlan({ ask: NOT_ASKED });

    // Then - no writes
    expect(plan).toStrictEqual({ isOk: true, value: [] });

    expect(infos).toStrictEqual([
      `${CHECK_PATH} is up to date.`,
      `${SIGN_OFF_PATH} is up to date.`,
    ]);
  });

  test.each([
    {
      ask: WORKFLOWS,
      description: "a check caller it didn't write",
      filePath: CHECK_PATH,
      reason: `${CHECK_PATH} wasn't written by okf init, so it's left alone; move it, then run okf init again to write it. Nothing was written.`,
      text: "name: Mine\n",
    },
    {
      ask: NOT_ASKED,
      description: "a check caller it can't read back",
      filePath: CHECK_PATH,
      reason: `${CHECK_PATH} should hold one job, which calls okf-check.yml; fix it by hand, then run okf init again. Nothing was written.`,
      text: INVALID_TEXT,
    },
    {
      ask: SIGN_OFF,
      description: "a sign-off caller it didn't write",
      filePath: SIGN_OFF_PATH,
      reason: `${SIGN_OFF_PATH} wasn't written by okf init, so it's left alone; move it, then run okf init again to write it. Nothing was written.`,
      text: "name: Mine\n",
    },
  ])("refuses $description", ({ ask, filePath, reason, text }) => {
    // Given - the caller
    repo.write(filePath, text);

    // When - planning
    const { plan, readStamp } = runPlan({ ask });

    // Then - a refusal, before reading the stamp
    expect(plan).toStrictEqual({ isOk: false, reason });
    expect(readStamp).not.toHaveBeenCalled();
  });

  test("refuses a flag with no release stamp", () => {
    // Given - no caller, and no stamp

    // When - planning with --workflows
    const { plan } = runPlan({ ask: WORKFLOWS, readStamp: failingStamp });

    // Then - the stamp's refusal
    expect(plan).toStrictEqual({
      isOk: false,
      reason: `${NO_STAMP} Nothing was written.`,
    });
  });

  test("leaves the callers it wrote as they are with no release stamp", () => {
    // Given - both callers, and no stamp
    repo.write(CHECK_PATH, renderCheck(PAIRED_CHECK_INPUTS));
    repo.write(SIGN_OFF_PATH, renderSignOff());

    // When - planning with no flag
    const { plan } = runPlan({ ask: NOT_ASKED, readStamp: failingStamp });

    // Then - nothing written, saying why
    expect(plan).toStrictEqual({ isOk: true, value: [] });

    expect(infos).toStrictEqual([
      `Left ${CHECK_PATH} and ${SIGN_OFF_PATH} as they are: ${NO_STAMP}`,
    ]);
  });

  test.each([
    {
      description: "one input",
      line: `Dropped \`thread-replies\` from ${CHECK_PATH}: okf-tools ${FAKE_STAMP.version}'s okf-check.yml doesn't declare it.`,
      names: ["thread-replies"],
    },
    {
      description: "two inputs",
      line: `Dropped \`a\` and \`b\` from ${CHECK_PATH}: okf-tools ${FAKE_STAMP.version}'s okf-check.yml doesn't declare it.`,
      names: ["a", "b"],
    },
    {
      description: "three inputs",
      line: `Dropped \`a\`, \`b\`, and \`c\` from ${CHECK_PATH}: okf-tools ${FAKE_STAMP.version}'s okf-check.yml doesn't declare it.`,
      names: ["a", "b", "c"],
    },
  ])("says when a refresh drops $description", ({ line, names }) => {
    // Given - a check caller passing inputs the release doesn't declare
    const extra = names.map((name) => `\n      ${name}: true`).join("");

    repo.write(CHECK_PATH, `${renderCheck().trimEnd()}${extra}\n`);

    // When - planning with no flag
    const { plan } = runPlan({ ask: NOT_ASKED });

    // Then - the inputs dropped, saying so
    expect(plan).toStrictEqual({
      isOk: true,
      value: [{ filePath: CHECK_PATH, isNew: false, text: renderCheck() }],
    });

    expect(infos).toStrictEqual([line]);
  });

  test("names another workflow file that calls okf-check.yml", () => {
    // Given - a CI workflow with its own okf-check.yml job
    repo.write(
      ".github/workflows/ci.yml",
      "jobs:\n  okf:\n    uses: jjloneman/okf-tools/.github/workflows/okf-check.yml@abc\n"
    );

    // When - planning with --workflows
    runPlan({ ask: WORKFLOWS });

    // Then - the file named
    expect(infos).toStrictEqual([
      `.github/workflows/ci.yml also calls okf-check.yml, so both run; remove its job once ${CHECK_PATH} is committed.`,
    ]);
  });
});

describe("readCallerTargets", () => {
  test("reads each caller as absent in a repo with none", () => {
    // Given - no caller

    // When - reading them
    const targets = readCallerTargets({ ask: WORKFLOWS, repoRoot: repo.root });

    // Then - each absent
    expect(targets).toStrictEqual({
      isOk: true,
      value: ABSENT,
    });
  });

  test.each([
    {
      ask: WORKFLOWS,
      description: "the check caller",
      filePath: CHECK_PATH,
    },
    {
      ask: WORKFLOWS,
      description: "the sign-off caller",
      filePath: SIGN_OFF_PATH,
    },
    {
      ask: DASHBOARD,
      description: "the dashboard caller",
      filePath: DASHBOARD_PATH,
    },
  ])(
    "refuses $description linked from outside the repo when asked",
    ({ ask, filePath }) => {
      // Given - the caller linked to a file outside the repo
      const target = linkOutside(filePath);

      try {
        // When - reading them for a flag that asks for a caller
        const targets = readCallerTargets({
          ask,
          repoRoot: repo.root,
        });

        // Then - a refusal naming the link
        expect(targets).toStrictEqual({
          isOk: false,
          reason: `${filePath} leads through a symlink to ${target}, outside the repo; okf init writes only inside it.`,
        });
      } finally {
        rmSync(path.dirname(target), { force: true, recursive: true });
      }
    }
  );

  test.each([
    {
      description: "the check caller",
      expected: { ...ABSENT, check: { kind: "foreign" } },
      filePath: CHECK_PATH,
    },
    {
      description: "the dashboard caller",
      expected: { ...ABSENT, dashboard: { kind: "foreign" } },
      filePath: DASHBOARD_PATH,
    },
    {
      description: "the sign-off caller",
      expected: { ...ABSENT, signOff: { kind: "foreign" } },
      filePath: SIGN_OFF_PATH,
    },
  ])(
    "reads $description linked from outside as foreign, unasked",
    ({ expected, filePath }) => {
      // Given - the caller linked to a file outside the repo
      const target = linkOutside(filePath);

      try {
        // When - reading them with no flag asking for a caller
        const targets = readCallerTargets({
          ask: NOT_ASKED,
          repoRoot: repo.root,
        });

        // Then - the linked one read as foreign, which okf init leaves
        // alone, so the run goes on without it
        expect(targets).toStrictEqual({ isOk: true, value: expected });
      } finally {
        rmSync(path.dirname(target), { force: true, recursive: true });
      }
    }
  );

  test("reads the check caller when only the sign-off path leads outside, unasked", () => {
    // Given - the check caller okf init wrote, and the sign-off path linked
    // outside the repo
    repo.write(CHECK_PATH, renderCheck());

    const target = linkOutside(SIGN_OFF_PATH);

    try {
      // When - reading them with no flag asking for a caller
      const targets = readCallerTargets({
        ask: NOT_ASKED,
        repoRoot: repo.root,
      });

      // Then - the check caller read, and the sign-off caller foreign
      expect(targets).toMatchObject({
        isOk: true,
        value: { check: { kind: "okf" }, signOff: { kind: "foreign" } },
      });
    } finally {
      rmSync(path.dirname(target), { force: true, recursive: true });
    }
  });

  test("refuses the check path leading outside beside a sign-off caller okf init wrote", () => {
    // Given - the sign-off caller okf init wrote, and the check path linked
    // outside the repo
    repo.write(SIGN_OFF_PATH, renderSignOff());

    const target = linkOutside(CHECK_PATH);

    try {
      // When - reading them with no flag, since a refresh writes both
      const targets = readCallerTargets({
        ask: NOT_ASKED,
        repoRoot: repo.root,
      });

      // Then - a refusal naming the link
      expect(targets).toStrictEqual({
        isOk: false,
        reason: `${CHECK_PATH} leads through a symlink to ${target}, outside the repo; okf init writes only inside it.`,
      });
    } finally {
      rmSync(path.dirname(target), { force: true, recursive: true });
    }
  });
});
