/*
 * The rows of `okf init --list` about GitHub Actions: whether CI checks the
 * records, whether pull requests get the sign-off comment, whether a signer
 * can sign off from GitHub, and whether an issue lists what needs verifying.
 *
 * - A caller `okf init` wrote is judged as `okf init --check` judges it; one
 *   written by hand counts as in use, since its pin is the repo's to keep.
 */

import type { PartReading } from "./init-list-types.ts";
import type { CallerRead } from "./workflow-callers.ts";

import { findCallerProblem } from "./caller-file.ts";
import {
  describeBundleFlags,
  describeInit,
  hasSigner,
  nameSetting,
  type RepoFacts,
  SIGNER_PLACEHOLDER,
} from "./init-list-facts.ts";
import { type CallerTargets, findUnpairedCheckbox } from "./init-workflows.ts";
import { isPlainObject } from "./json.ts";
import { PACKAGE_JSON } from "./okf-block.ts";
import { findOtherCallers, WORKFLOWS_DIR } from "./other-callers.ts";
import {
  CHECK_WORKFLOW,
  DASHBOARD_WORKFLOW,
  type ReusableWorkflow,
  SIGN_OFF_WORKFLOW,
} from "./reusable-workflows.ts";

/**
 * The README section on the GitHub App the sign-off workflow needs, its
 * heading's variation selector encoded so a terminal keeps the whole link.
 */
export const SIGN_OFF_GUIDE =
  "https://github.com/jjloneman/okf-tools#%EF%B8%8F-signing-off-from-github";

/** The input that turns the sign-off comment on. */
const COMMENT_INPUT = "review-comments";

/** The command in a caller's problem, which the row prints as its own step. */
const REFRESH_ADVICE = /; run okf init[^;]*$/u;

/** Judge whether a workflow runs `okf check`. */
export function readCheckInCi(facts: RepoFacts): PartReading {
  const callers = readCallers(facts);

  if (!callers.isOk) {
    return callers.reading;
  }

  const own = judgeCaller({
    caller: callers.targets.check,
    facts,
    workflow: CHECK_WORKFLOW,
  });

  if (own !== undefined) {
    return own;
  }

  const calls = listCallFiles({ facts, workflow: CHECK_WORKFLOW });
  const { checks } = facts.ci;

  if (calls.length > 0 || checks.length > 0) {
    return {
      detail: [
        ...calls.map((name) => `${name} calls ${CHECK_WORKFLOW.file}`),
        ...checks.map((name) => `${toFileName(name)} runs okf check`),
      ].join(", "),
      next: [],
      state: "in-use",
    };
  }

  return {
    detail: `no check found in ${WORKFLOWS_DIR}`,
    next: describeCallerSteps({
      caller: callers.targets.check,
      facts,
      flags: ["--workflows"],
      workflow: CHECK_WORKFLOW,
    }),
    state: "missing",
  };
}

/**
 * Judge whether an issue lists the records that need verifying.
 *
 * - `okf dashboard` fails when neither `okf.verifiedBy` nor `okf.signers`
 *   names anyone, so a workflow with no signer is never in use.
 */
export function readDashboard(facts: RepoFacts): PartReading {
  const callers = readCallers(facts);

  if (!callers.isOk) {
    return callers.reading;
  }

  const caller = callers.targets.dashboard;
  const own = judgeCaller({ caller, facts, workflow: DASHBOARD_WORKFLOW });
  const calls = listCallFiles({ facts, workflow: DASHBOARD_WORKFLOW });

  if (own?.state === "outdated") {
    return own;
  }

  if (own === undefined && calls.length === 0) {
    return {
      detail: "lists the records to verify in one issue",
      next: describeCallerSteps({
        caller,
        facts,
        flags: ["--dashboard"],
        workflow: DASHBOARD_WORKFLOW,
      }),
      state: "missing",
    };
  }

  if (facts.signers.length === 0 && !hasSigner(facts)) {
    // With no bundle configured, the command already names the signer.
    const flags =
      describeBundleFlags(facts).length > 0 ? [] : ["--by", SIGNER_PLACEHOLDER];

    return {
      detail: `${nameSetting({ facts, key: "verifiedBy" })} and ${nameSetting({ facts, key: "signers" })} name no one, so its runs fail`,
      next: [describeInit({ facts, flags })],
      state: "outdated",
    };
  }

  return {
    detail:
      own?.detail ?? `${calls.join(", ")} calls ${DASHBOARD_WORKFLOW.file}`,
    next: [],
    state: "in-use",
  };
}

/** Judge whether the check workflow posts the sign-off comment. */
export function readSignOffComment(facts: RepoFacts): PartReading {
  const callers = readCallers(facts);

  if (!callers.isOk) {
    return callers.reading;
  }

  const { targets } = callers;
  const unpaired = findUnpairedCheckbox({
    others: findOtherCallers(facts.repoRoot),
    targets,
  });

  if (unpaired !== undefined) {
    return { detail: unpaired, next: [], state: "outdated" };
  }

  const calls = facts.ci.calls.filter(
    ({ workflow }) => workflow === CHECK_WORKFLOW
  );
  const posting = calls.find(({ inputs }) => isCommentOn(inputs));

  if (posting !== undefined) {
    return {
      detail: `${toFileName(posting.filePath)} sets ${COMMENT_INPUT}`,
      next: [],
      state: "in-use",
    };
  }

  const [call] = calls;

  return call === undefined
    ? {
        detail: "lists a pull request's drafts in one comment",
        next: describeCallerSteps({
          caller: targets.check,
          facts,
          flags: ["--workflows"],
          workflow: CHECK_WORKFLOW,
        }),
        state: "missing",
      }
    : {
        detail: `${toFileName(call.filePath)} leaves ${COMMENT_INPUT} off`,
        next: [`set ${COMMENT_INPUT}: true under with: in ${call.filePath}`],
        state: "missing",
      };
}

/** Judge whether a signer can sign off from a pull request. */
export function readSignOffFromGitHub(facts: RepoFacts): PartReading {
  const callers = readCallers(facts);

  if (!callers.isOk) {
    return callers.reading;
  }

  const own = judgeCaller({
    caller: callers.targets.signOff,
    facts,
    workflow: SIGN_OFF_WORKFLOW,
  });
  const calls = listCallFiles({ facts, workflow: SIGN_OFF_WORKFLOW });

  if (own?.state === "outdated") {
    return own;
  }

  if (own === undefined && calls.length === 0) {
    return {
      detail: "needs a GitHub App first",
      next: [
        `set the app up: ${SIGN_OFF_GUIDE}`,
        ...describeCallerSteps({
          caller: callers.targets.signOff,
          facts,
          flags: ["--sign-off-environment", "okf-sign-off"],
          workflow: SIGN_OFF_WORKFLOW,
        }),
      ],
      state: "missing",
    };
  }

  if (facts.signers.length === 0) {
    const target = facts.configTarget;
    const place = target === PACKAGE_JSON ? `okf in ${target}` : target;

    return {
      detail: `${nameSetting({ facts, key: "signers" })} in ${target} lists no one, so no one can sign`,
      next: [
        `add "signers": { "YOUR-LOGIN": "${SIGNER_PLACEHOLDER}" } to ${place}`,
      ],
      state: "outdated",
    };
  }

  return {
    detail: `${own?.detail ?? `${calls.join(", ")} calls ${SIGN_OFF_WORKFLOW.file}`}; signers: ${facts.signers.join(", ")}`,
    next: [],
    state: "in-use",
  };
}

/**
 * List the steps that write a caller: the command, after moving a file it
 * would refuse.
 */
function describeCallerSteps(params: {
  /** The caller as read. @example `{ kind: "absent" }` */
  caller: CallerRead;

  /** What the repo holds. @example readRepoFacts(…) */
  facts: RepoFacts;

  /** The flags that ask for the caller. @example `["--workflows"]` */
  flags: readonly string[];

  /** The workflow the caller calls. @example CHECK_WORKFLOW */
  workflow: ReusableWorkflow;
}): string[] {
  const { caller, facts, flags, workflow } = params;

  return [
    ...(caller.kind === "foreign"
      ? [`move ${workflow.callerPath}, which okf init didn't write`]
      : []),
    describeInit({ facts, flags }),
  ];
}

/** Whether a job's inputs turn the sign-off comment on. */
function isCommentOn(inputs: unknown): boolean {
  const value = isPlainObject(inputs) ? inputs[COMMENT_INPUT] : undefined;

  // An expression, such as `${{ … }}`, is on for some runs.
  return value === true || typeof value === "string";
}

/**
 * Judge a caller `okf init` wrote, as `okf init --check` does.
 *
 * - With no release stamp, as in a build from source, the pin can't be
 *   checked, so the row says so rather than calling it out of date.
 *
 * @returns the row, or `undefined` when `okf init` didn't write one.
 */
function judgeCaller(params: {
  /** The caller as read. @example `{ kind: "absent" }` */
  caller: CallerRead;

  /** What the repo holds. @example readRepoFacts(…) */
  facts: RepoFacts;

  /** The workflow the caller calls. @example CHECK_WORKFLOW */
  workflow: ReusableWorkflow;
}): PartReading | undefined {
  const { caller, facts, workflow } = params;
  const name = toFileName(workflow.callerPath);

  if (caller.kind === "absent" || caller.kind === "foreign") {
    return undefined;
  }

  if (caller.kind === "invalid") {
    return {
      detail: `${name} ${caller.problem}`,
      next: [`fix ${workflow.callerPath} by hand`, describeInit({ facts })],
      state: "outdated",
    };
  }

  if (!facts.stamp.isOk) {
    return {
      detail: `${name}; its pin wasn't checked, since this okf-tools isn't a published release`,
      next: [],
      state: "in-use",
    };
  }

  const problem = findCallerProblem({ caller, stamp: facts.stamp, workflow });

  return problem === undefined
    ? { detail: name, next: [], state: "in-use" }
    : {
        detail: `${name} ${problem.replace(REFRESH_ADVICE, "").replace(/\.$/u, "")}`,
        next: [describeInit({ facts })],
        state: "outdated",
      };
}

/** List the names of the files with a job that calls a workflow. */
function listCallFiles(params: {
  /** What the repo holds. @example readRepoFacts(…) */
  facts: RepoFacts;

  /** The workflow the jobs call. @example CHECK_WORKFLOW */
  workflow: ReusableWorkflow;
}): string[] {
  const { facts, workflow } = params;

  return [
    ...new Set(
      facts.ci.calls
        .filter((call) => call.workflow === workflow)
        .map(({ filePath }) => toFileName(filePath))
    ),
  ];
}

/** Take the callers as read, or the row that says why they can't be. */
function readCallers(facts: RepoFacts):
  | {
      /** Whether they were read; `false` here. @example false */
      isOk: false;

      /** The row. @example `{ detail: "…", next: [], state: "outdated" }` */
      reading: PartReading;
    }
  | {
      /** Whether they were read; `true` here. @example true */
      isOk: true;

      /** The callers. @example `{ check: { kind: "absent" }, … }` */
      targets: CallerTargets;
    } {
  return facts.callers.isOk
    ? { isOk: true, targets: facts.callers.value }
    : {
        isOk: false,
        reading: {
          detail: facts.callers.reason,
          next: [],
          state: "outdated",
        },
      };
}

/** Take a workflow file's name from its path. */
function toFileName(filePath: string): string {
  return filePath.slice(WORKFLOWS_DIR.length + 1);
}
