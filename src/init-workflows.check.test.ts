import { describe, expect, test, vi } from "vitest";

import { useOutput } from "#test/output";
import { unwrap, useTestRepo } from "#test/repo";
import {
  CHECK_PATH,
  failingStamp,
  FAKE_STAMP,
  fakeStamp,
  INVALID_TEXT,
  NO_STAMP,
  NOT_ASKED,
  PAIRED_CHECK_INPUTS,
  renderCheck,
  renderSignOff,
  SIGN_OFF_PATH,
  WORKFLOWS,
} from "#test/workflows";

import type { Outcome } from "./outcome.ts";
import type { ReleaseStamp } from "./release-stamp.ts";

import {
  checkCallers,
  readCallerTargets,
  type WorkflowsAsk,
} from "./init-workflows.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** The lines each test's run prints. */
const { errors, infos, output } = useOutput();

/** Run `checkCallers` on the scratch repo, with a stamp reader spied on. */
function runCheck(params: {
  /** What the flags ask for. @example WORKFLOWS */
  ask: WorkflowsAsk;

  /** The stamp reader, the fake stamp's when left out. @example failingStamp */
  readStamp?: () => Outcome<ReleaseStamp>;
}): {
  /** Whether every caller was current. @example true */
  isCurrent: boolean;

  /** The stamp reader, spied on. @example `vi.fn(fakeStamp)` */
  readStamp: () => Outcome<ReleaseStamp>;
} {
  const readStamp = vi.fn(params.readStamp ?? fakeStamp);
  const isCurrent = checkCallers({
    ask: params.ask,
    output,
    readStamp,
    repoRoot: repo.root,
    targets: unwrap(
      readCallerTargets({ ask: params.ask, repoRoot: repo.root })
    ),
  });

  return { isCurrent, readStamp };
}

describe("checkCallers", () => {
  test("passes, reading no stamp, when nothing asks for a caller", () => {
    // Given - no flag, and no caller

    // When - checking
    const { isCurrent, readStamp } = runCheck({ ask: NOT_ASKED });

    // Then - current, with nothing said
    expect(isCurrent).toBe(true);
    expect(readStamp).not.toHaveBeenCalled();
    expect([...errors, ...infos]).toStrictEqual([]);
  });

  test("passes current callers, one with Windows line breaks", () => {
    // Given - both callers, current, and another workflow calling
    // okf-check.yml
    repo.write(
      CHECK_PATH,
      renderCheck(PAIRED_CHECK_INPUTS).replaceAll("\n", "\r\n")
    );

    repo.write(SIGN_OFF_PATH, renderSignOff());

    repo.write(
      ".github/workflows/ci.yml",
      "uses: jjloneman/okf-tools/.github/workflows/okf-check.yml@abc\n"
    );

    // When - checking with no flag
    const { isCurrent } = runCheck({ ask: NOT_ASKED });

    // Then - current, saying so
    expect(isCurrent).toBe(true);
    expect(errors).toStrictEqual([]);

    expect(infos).toStrictEqual([
      `${CHECK_PATH} is up to date.`,
      `${SIGN_OFF_PATH} is up to date.`,
      `.github/workflows/ci.yml also calls okf-check.yml, so both run; remove its job once ${CHECK_PATH} is committed.`,
    ]);
  });

  test.each([
    {
      ask: WORKFLOWS,
      description: "a missing check caller --workflows asks for",
      error: `${CHECK_PATH} doesn't exist; run okf init --workflows to write it.`,
      text: undefined,
    },
    {
      ask: WORKFLOWS,
      description: "a check caller it didn't write",
      error: `${CHECK_PATH} wasn't written by okf init, so it's left alone; move it, then run okf init again to write it.`,
      text: "name: Mine\n",
    },
    {
      ask: NOT_ASKED,
      description: "a check caller it can't read back",
      error: `${CHECK_PATH} should hold one job, which calls okf-check.yml; fix it by hand, then run okf init again.`,
      text: INVALID_TEXT,
    },
    {
      ask: NOT_ASKED,
      description: "a check caller pinned to another commit",
      error: `${CHECK_PATH} isn't pinned to okf-tools ${FAKE_STAMP.version}'s release commit, ${FAKE_STAMP.commit}; run okf init to refresh it.`,
      text: renderCheck().replace(FAKE_STAMP.commit, "f".repeat(40)),
    },
    {
      ask: NOT_ASKED,
      description: "a check caller passing an input the release dropped",
      error: `${CHECK_PATH} passes \`thread-replies\`, which okf-tools ${FAKE_STAMP.version}'s okf-check.yml doesn't declare, so GitHub fails the run; run okf init to drop it.`,
      text: `${renderCheck()}      thread-replies: true\n`,
    },
    {
      ask: NOT_ASKED,
      description: "a check caller granting too little",
      error: `${CHECK_PATH} grants less than okf-tools ${FAKE_STAMP.version}'s okf-check.yml needs (pull-requests: write), so GitHub fails the run; run okf init to refresh it.`,
      text: renderCheck().replace(
        "pull-requests: write",
        "pull-requests: read"
      ),
    },
    {
      ask: NOT_ASKED,
      description: "a check caller edited by hand",
      error: `${CHECK_PATH} is out of date; run okf init to refresh it.`,
      text: renderCheck().replace("# branch is never", "# branch is not"),
    },
  ])("fails $description", ({ ask, error, text }) => {
    // Given - the check caller, if any
    if (text !== undefined) {
      repo.write(CHECK_PATH, text);
    }

    // When - checking
    const { isCurrent } = runCheck({ ask });

    // Then - not current, saying why
    expect(isCurrent).toBe(false);
    expect(errors).toStrictEqual([error]);
  });

  test("fails a caller when there's no release stamp to check it by", () => {
    // Given - the check caller, and no stamp
    repo.write(CHECK_PATH, renderCheck());

    // When - checking
    const { isCurrent } = runCheck({
      ask: NOT_ASKED,
      readStamp: failingStamp,
    });

    // Then - not current, saying why
    expect(isCurrent).toBe(false);

    expect(errors).toStrictEqual([
      `${CHECK_PATH} can't be checked: ${NO_STAMP}`,
    ]);
  });

  test("fails a sign-off caller with no check caller", () => {
    // Given - the sign-off caller alone
    repo.write(SIGN_OFF_PATH, renderSignOff());

    // When - checking with no flag
    const { isCurrent } = runCheck({ ask: NOT_ASKED });

    // Then - the check caller reported missing
    expect(isCurrent).toBe(false);

    expect(errors).toStrictEqual([
      `${CHECK_PATH} doesn't exist; run okf init --workflows to write it.`,
    ]);

    expect(infos).toStrictEqual([`${SIGN_OFF_PATH} is up to date.`]);
  });

  test("fails a sign-off caller it can't read back", () => {
    // Given - a current check caller, and an unreadable sign-off caller
    repo.write(CHECK_PATH, renderCheck());
    repo.write(SIGN_OFF_PATH, INVALID_TEXT);

    // When - checking with no flag
    const { isCurrent } = runCheck({ ask: NOT_ASKED });

    // Then - the sign-off caller reported
    expect(isCurrent).toBe(false);

    expect(errors).toStrictEqual([
      `${SIGN_OFF_PATH} should hold one job, which calls okf-sign-off.yml; fix it by hand, then run okf init again.`,
    ]);
  });

  test.each([
    { description: "no sign-off caller", signOff: undefined },
    {
      description: "a sign-off caller without the checkbox",
      signOff: renderSignOff({ commands: true, environment: "okf-sign-off" }),
    },
  ])(
    "fails a check caller offering the checkbox with $description",
    ({ signOff }) => {
      // Given - a current check caller offering the checkbox
      repo.write(CHECK_PATH, renderCheck(PAIRED_CHECK_INPUTS));

      if (signOff !== undefined) {
        repo.write(SIGN_OFF_PATH, signOff);
      }

      // When - checking with no flag
      const { isCurrent } = runCheck({ ask: NOT_ASKED });

      // Then - not current, saying the box does nothing
      expect(isCurrent).toBe(false);

      expect(errors).toStrictEqual([
        `${CHECK_PATH} turns sign-off-checkbox on, but no caller of okf-sign-off.yml turns checkbox on, so the box does nothing; turn both on, or both off.`,
      ]);
    }
  );

  test("passes a check caller offering the checkbox beside a hand-written sign-off caller", () => {
    // Given - a current check caller offering the checkbox, and a workflow
    // okf init didn't write that calls okf-sign-off.yml
    repo.write(CHECK_PATH, renderCheck(PAIRED_CHECK_INPUTS));

    repo.write(
      ".github/workflows/sign-off.yml",
      "jobs:\n  sign-off:\n    uses: jjloneman/okf-tools/.github/workflows/okf-sign-off.yml@abc\n"
    );

    // When - checking with no flag
    const { isCurrent } = runCheck({ ask: NOT_ASKED });

    // Then - current, since that workflow answers the box
    expect(isCurrent).toBe(true);
    expect(errors).toStrictEqual([]);

    expect(infos).toStrictEqual([
      `${CHECK_PATH} is up to date.`,
      `.github/workflows/sign-off.yml also calls okf-sign-off.yml, so both run; remove its job once ${SIGN_OFF_PATH} is committed.`,
    ]);
  });

  test("passes a check caller offering the checkbox beside a hand-written sign-off caller file", () => {
    // Given - a current check caller offering the checkbox, and a sign-off
    // caller path okf init didn't write
    repo.write(CHECK_PATH, renderCheck(PAIRED_CHECK_INPUTS));
    repo.write(SIGN_OFF_PATH, "name: Mine\n");

    // When - checking with no flag
    const { isCurrent } = runCheck({ ask: NOT_ASKED });

    // Then - current, since that file is the repo's to keep right
    expect(isCurrent).toBe(true);
    expect(errors).toStrictEqual([]);
    expect(infos).toStrictEqual([`${CHECK_PATH} is up to date.`]);
  });
});
