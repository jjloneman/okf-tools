/*
 * The half of `okf init` that writes, refreshes and checks the callers of
 * okf-tools' reusable workflows, `okf-check.yml`, `okf-dashboard.yml` and
 * `okf-sign-off.yml`, pinned to the installed release's commit.
 *
 * - `--workflows` asks for the check caller, `--sign-off-environment` for
 *   the sign-off caller too, and `--dashboard` for the dashboard's alone; a
 *   caller `okf init` wrote earlier is refreshed by every run, as
 *   `--copilot`'s file is.
 *
 * - The release's commit comes from its stamp (`release-stamp.ts`), so a
 *   build with none can't write a caller, and leaves one it wrote as it is.
 */

import type { Outcome } from "./outcome.ts";
import type { Output } from "./output.ts";

import {
  checkCaller,
  describeRefusal,
  isOurs,
  joinNames,
  normalize,
  reportDropped,
} from "./caller-file.ts";
import { dashboardTriggers } from "./dashboard-caller.ts";
import { readBaseRef } from "./git.ts";
import {
  findOtherCallers,
  type OtherCaller,
  reportOtherCallers,
} from "./other-callers.ts";
import { readReleaseStamp, type ReleaseStamp } from "./release-stamp.ts";
import { readRepoFile } from "./repo-file.ts";
import {
  CHECK_WORKFLOW,
  DASHBOARD_WORKFLOW,
  type ReusableWorkflow,
  SIGN_OFF_WORKFLOW,
} from "./reusable-workflows.ts";
import {
  type CallerChoices,
  type CallerRead,
  DEFAULT_CHECK_INPUTS,
  DEFAULT_SIGN_OFF_INPUTS,
  defaultChoices,
  readCaller,
  renderCaller,
} from "./workflow-callers.ts";

/** Each caller as read from the repo, which `okf init` plans or checks. */
export type CallerTargets = {
  /**
   * The check caller.
   *
   * @example `{ kind: "absent" }`
   */
  check: CallerRead;

  /**
   * The dashboard caller.
   *
   * @example `{ kind: "absent" }`
   */
  dashboard: CallerRead;

  /**
   * The sign-off caller.
   *
   * @example `{ kind: "absent" }`
   */
  signOff: CallerRead;
};

/** A caller `okf init` will write, and the text it will hold. */
export type CallerWrite = {
  /**
   * The file, from the repo root.
   *
   * @example ".github/workflows/okf-check-caller.yml"
   */
  filePath: string;

  /**
   * Whether the file exists yet.
   *
   * @example true
   */
  isNew: boolean;

  /**
   * The text to write.
   *
   * @example "# Written by `okf init` …"
   */
  text: string;
};

/** What `okf init` asks of the callers, from its flags. */
export type WorkflowsAsk = {
  /**
   * Whether `--workflows` asked for the check caller.
   *
   * @example true
   */
  isAsked: boolean;

  /**
   * Whether `--dashboard` asked for the dashboard caller.
   *
   * @example true
   */
  isDashboardAsked: boolean;

  /**
   * The environment `--sign-off-environment` named, which asks for the
   * sign-off caller too.
   *
   * @example "okf-sign-off"
   */
  signOffEnvironment: string | undefined;
};

/** A caller path `okf init` can't read and leaves alone. */
const FOREIGN: CallerRead = { kind: "foreign" };

/** The check caller's inputs the sign-off caller needs on. */
const SIGN_OFF_NEEDS = { "review-comments": true, "sign-off-checkbox": true };

/**
 * Say whether each caller `okf init` is asked for, or wrote, is current,
 * writing nothing.
 *
 * @returns whether every one is current, or `true` when none is checked.
 */
export function checkCallers(params: {
  /** What the flags ask for. @example `{ isAsked: true, … }` */
  ask: WorkflowsAsk;

  /** Where the run prints its lines. @example createOutput("okf") */
  output: Output;

  /** Read the installed release's stamp. @example readReleaseStamp */
  readStamp?: () => Outcome<ReleaseStamp>;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** Each caller as read from the repo. @example readCallerTargets(…) */
  targets: CallerTargets;
}): boolean {
  const { ask, output, repoRoot, targets } = params;
  const { check, dashboard, signOff } = targets;
  const isSignOffOurs = isOurs(signOff);
  const isCheckChecked = ask.isAsked || isOurs(check) || isSignOffOurs;
  const checked = [
    ...(isCheckChecked ? [{ caller: check, workflow: CHECK_WORKFLOW }] : []),
    ...(isSignOffOurs
      ? [{ caller: signOff, workflow: SIGN_OFF_WORKFLOW }]
      : []),
    ...(ask.isDashboardAsked || isOurs(dashboard)
      ? [{ caller: dashboard, workflow: DASHBOARD_WORKFLOW }]
      : []),
  ];

  if (checked.length === 0) {
    return true;
  }

  const stamp = (params.readStamp ?? readReleaseStamp)();
  let isCurrent = true;

  for (const { caller, workflow } of checked) {
    isCurrent = checkCaller({ caller, output, stamp, workflow }) && isCurrent;
  }

  const others = findReplaced({ repoRoot, written: checked });
  const unpaired = findUnpairedCheckbox({ others, targets });

  if (unpaired !== undefined) {
    isCurrent = false;
    output.error(unpaired);
  }

  reportOtherCallers({ others, output });

  return isCurrent;
}

/**
 * Say when the check caller offers the sign-off checkbox but the sign-off
 * caller doesn't answer it, so the box does nothing.
 *
 * - When the sign-off caller isn't okf's, a file `okf init` didn't write at
 *   its path, or any other workflow file that calls `okf-sign-off.yml`,
 *   counts as answering it, since its inputs are the repo's to keep right.
 *
 * @returns the problem, or `undefined` when they agree.
 */
export function findUnpairedCheckbox(params: {
  /** The other workflow files that call a reusable workflow. @example [] */
  others: readonly OtherCaller[];

  /** Each caller as read from the repo. @example readCallerTargets(…) */
  targets: CallerTargets;
}): string | undefined {
  const { others, targets } = params;
  const { check, signOff } = targets;
  const isAnswered =
    signOff.kind === "okf"
      ? signOff.choices.inputs.checkbox === true
      : signOff.kind === "foreign" ||
        others.some(({ workflow }) => workflow === SIGN_OFF_WORKFLOW);

  if (
    check.kind !== "okf" ||
    check.choices.inputs["sign-off-checkbox"] !== true ||
    isAnswered
  ) {
    return undefined;
  }

  return `${CHECK_WORKFLOW.callerPath} turns sign-off-checkbox on, but no caller of ${SIGN_OFF_WORKFLOW.file} turns checkbox on, so the box does nothing; turn both on, or both off.`;
}

/**
 * Plan each caller `okf init` writes: those its flags ask for, and those it
 * wrote earlier.
 *
 * - A caller it didn't write, or can't read back, refuses the run, as does
 *   a missing release stamp when the flags ask for a caller; with no flag,
 *   a missing stamp leaves the callers as they are.
 *
 * @returns the files to write, with what to say of the rest, or why
 *   nothing can be written.
 */
export function planCallers(params: {
  /** What the flags ask for. @example `{ isAsked: true, … }` */
  ask: WorkflowsAsk;

  /** Where the run prints its lines. @example createOutput("okf") */
  output: Output;

  /** Read the installed release's stamp. @example readReleaseStamp */
  readStamp?: () => Outcome<ReleaseStamp>;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** Each caller as read from the repo. @example readCallerTargets(…) */
  targets: CallerTargets;
}): Outcome<CallerWrite[]> {
  const { ask, output, repoRoot, targets } = params;
  const { check, dashboard, signOff } = targets;
  const isSignOffWanted =
    ask.signOffEnvironment !== undefined || isOurs(signOff);
  const isCheckWanted = ask.isAsked || isOurs(check) || isSignOffWanted;
  const wanted = [
    ...(isCheckWanted ? [{ caller: check, workflow: CHECK_WORKFLOW }] : []),
    ...(isSignOffWanted
      ? [{ caller: signOff, workflow: SIGN_OFF_WORKFLOW }]
      : []),
    ...(ask.isDashboardAsked || isOurs(dashboard)
      ? [{ caller: dashboard, workflow: DASHBOARD_WORKFLOW }]
      : []),
  ];

  if (wanted.length === 0) {
    return { isOk: true, value: [] };
  }

  for (const { caller, workflow } of wanted) {
    if (caller.kind === "foreign" || caller.kind === "invalid") {
      return {
        isOk: false,
        reason: `${workflow.callerPath} ${describeRefusal(caller.kind === "invalid" ? caller.problem : undefined)} Nothing was written.`,
      };
    }
  }

  const stamp = (params.readStamp ?? readReleaseStamp)();

  if (!stamp.isOk) {
    if (
      ask.isAsked ||
      ask.isDashboardAsked ||
      ask.signOffEnvironment !== undefined
    ) {
      return { isOk: false, reason: `${stamp.reason} Nothing was written.` };
    }

    output.info(
      `Left ${joinNames(wanted.map(({ workflow }) => workflow.callerPath))} as they are: ${stamp.reason}`
    );

    return { isOk: true, value: [] };
  }

  const writes: CallerWrite[] = [];

  for (const { caller, workflow } of wanted) {
    const choices = planChoices({ ask, output, repoRoot, targets, workflow });

    reportDropped({ choices, output, stamp: stamp.value, workflow });

    const text = renderCaller({ choices, stamp: stamp.value, workflow });

    if (caller.kind === "okf" && normalize(caller.text) === text) {
      output.info(`${workflow.callerPath} is up to date.`);
    } else {
      writes.push({
        filePath: workflow.callerPath,
        isNew: caller.kind !== "okf",
        text,
      });
    }
  }

  reportOtherCallers({
    others: findReplaced({ repoRoot, written: wanted }),
    output,
  });

  return { isOk: true, value: writes };
}

/**
 * Read each caller from the repo, refusing a path it can't read, as every
 * file `okf init` writes is: a symlink to outside it or a broken one, or a
 * folder.
 *
 * - Unless `okf init` would write it, such a path reads as a file it didn't
 *   write, which it leaves alone and which answers the checkbox, so a repo
 *   that never asked for the callers runs `okf init` as before: the check
 *   caller is written when the flags ask for it or the sign-off caller is
 *   okf's, and the other two only when the flags ask.
 */
export function readCallerTargets(params: {
  /** What the flags ask for. @example `{ isAsked: true, … }` */
  ask: WorkflowsAsk;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<CallerTargets> {
  const { ask, repoRoot } = params;
  const checkRead = readRepoFile({
    filePath: CHECK_WORKFLOW.callerPath,
    repoRoot,
  });
  const dashboardRead = readRepoFile({
    filePath: DASHBOARD_WORKFLOW.callerPath,
    repoRoot,
  });
  const signOffRead = readRepoFile({
    filePath: SIGN_OFF_WORKFLOW.callerPath,
    repoRoot,
  });
  const targets: CallerTargets = {
    check: checkRead.isOk
      ? readCaller({ text: checkRead.value, workflow: CHECK_WORKFLOW })
      : FOREIGN,
    dashboard: dashboardRead.isOk
      ? readCaller({ text: dashboardRead.value, workflow: DASHBOARD_WORKFLOW })
      : FOREIGN,
    signOff: signOffRead.isOk
      ? readCaller({ text: signOffRead.value, workflow: SIGN_OFF_WORKFLOW })
      : FOREIGN,
  };

  if (!checkRead.isOk && (ask.isAsked || isOurs(targets.signOff))) {
    return checkRead;
  }

  if (!signOffRead.isOk && ask.isAsked) {
    return signOffRead;
  }

  if (!dashboardRead.isOk && ask.isDashboardAsked) {
    return dashboardRead;
  }

  return { isOk: true, value: targets };
}

/**
 * Find the other workflow files that call a reusable workflow `okf init`
 * keeps a caller of here, so both would run.
 *
 * - The check and sign-off callers are one setup, so a file calling either
 *   counts beside either.
 */
function findReplaced(params: {
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** The callers `okf init` keeps. @example `[{ workflow: CHECK_WORKFLOW }]` */
  written: readonly {
    /** The workflow the caller calls. @example CHECK_WORKFLOW */
    workflow: ReusableWorkflow;
  }[];
}): OtherCaller[] {
  const { repoRoot, written } = params;
  const isDashboard = (workflow: ReusableWorkflow): boolean =>
    workflow === DASHBOARD_WORKFLOW;

  return findOtherCallers(repoRoot).filter((other) =>
    written.some(
      ({ workflow }) => isDashboard(workflow) === isDashboard(other.workflow)
    )
  );
}

/**
 * Plan the check caller's choices: what it holds, or the defaults, with the
 * inputs the sign-off caller needs turned on when it's being added.
 */
function planCheckChoices(params: {
  /** What the flags ask for. @example `{ isAsked: true, … }` */
  ask: WorkflowsAsk;

  /** Where the run prints its lines. @example createOutput("okf") */
  output: Output;

  /** Each caller as read from the repo. @example readCallerTargets(…) */
  targets: CallerTargets;
}): CallerChoices {
  const { ask, output, targets } = params;
  const { check, signOff } = targets;
  const choices =
    check.kind === "okf"
      ? check.choices
      : defaultChoices({
          inputs: DEFAULT_CHECK_INPUTS,
          workflow: CHECK_WORKFLOW,
        });

  if (ask.signOffEnvironment === undefined || signOff.kind === "okf") {
    return choices;
  }

  const isChanged = Object.entries(SIGN_OFF_NEEDS).some(
    ([name, isOn]) => choices.inputs[name] !== isOn
  );

  if (isChanged && check.kind === "okf") {
    output.info(
      `Turned on review-comments and sign-off-checkbox in ${CHECK_WORKFLOW.callerPath}, which the sign-off caller needs.`
    );
  }

  return { ...choices, inputs: { ...choices.inputs, ...SIGN_OFF_NEEDS } };
}

/** Plan a caller's choices: what it holds, or what it starts with. */
function planChoices(params: {
  /** What the flags ask for. @example `{ isAsked: true, … }` */
  ask: WorkflowsAsk;

  /** Where the run prints its lines. @example createOutput("okf") */
  output: Output;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** Each caller as read from the repo. @example readCallerTargets(…) */
  targets: CallerTargets;

  /** The workflow the caller calls. @example CHECK_WORKFLOW */
  workflow: ReusableWorkflow;
}): CallerChoices {
  const { ask, output, repoRoot, targets, workflow } = params;

  if (workflow === CHECK_WORKFLOW) {
    return planCheckChoices({ ask, output, targets });
  }

  return workflow === SIGN_OFF_WORKFLOW
    ? planSignOffChoices({ ask, caller: targets.signOff })
    : planDashboardChoices({ caller: targets.dashboard, output, repoRoot });
}

/**
 * Plan the dashboard caller's choices: what it holds, or the defaults, run
 * on a push to the branch git names as the remote's default.
 *
 * - The branch is read only for a new caller, then kept from the file: a CI
 *   checkout has no `origin/HEAD`, so `--check` there couldn't tell.
 */
function planDashboardChoices(params: {
  /** The dashboard caller as read. @example `{ kind: "absent" }` */
  caller: CallerRead;

  /** Where the run prints its lines. @example createOutput("okf") */
  output: Output;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): CallerChoices {
  const { caller, output, repoRoot } = params;

  if (caller.kind === "okf") {
    return caller.choices;
  }

  const branch = readBaseRef(repoRoot).replace(/^origin\//u, "");

  output.info(
    `The dashboard will update on each push to ${branch}; if that isn't the default branch, change it in ${DASHBOARD_WORKFLOW.callerPath}.`
  );

  return defaultChoices({
    inputs: {},
    triggers: dashboardTriggers([branch]),
    workflow: DASHBOARD_WORKFLOW,
  });
}

/**
 * Plan the sign-off caller's choices: what it holds, or the defaults, with
 * the environment `--sign-off-environment` names.
 */
function planSignOffChoices(params: {
  /** What the flags ask for. @example `{ isAsked: true, … }` */
  ask: WorkflowsAsk;

  /** The sign-off caller as read. @example `{ kind: "absent" }` */
  caller: CallerRead;
}): CallerChoices {
  const { ask, caller } = params;
  const choices =
    caller.kind === "okf"
      ? caller.choices
      : defaultChoices({
          inputs: DEFAULT_SIGN_OFF_INPUTS,
          workflow: SIGN_OFF_WORKFLOW,
        });

  return ask.signOffEnvironment === undefined
    ? choices
    : {
        ...choices,
        inputs: { ...choices.inputs, environment: ask.signOffEnvironment },
      };
}
