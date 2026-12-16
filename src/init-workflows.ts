/*
 * The half of `okf init` that writes, refreshes and checks the callers of
 * okf-tools' reusable workflows, `okf-check.yml` and `okf-sign-off.yml`,
 * pinned to the installed release's commit.
 *
 * - `--workflows` asks for the check caller, and `--sign-off-environment`
 *   for the sign-off caller too; a caller `okf init` wrote earlier is
 *   refreshed by every run, as `--copilot`'s file is.
 *
 * - The release's commit comes from its stamp (`release-stamp.ts`), so a
 *   build with none can't write a caller, and leaves one it wrote as it is.
 */

import type { Outcome } from "./outcome.ts";
import type { Output } from "./output.ts";

import {
  findOtherCallers,
  type OtherCaller,
  reportOtherCallers,
} from "./other-callers.ts";
import { readReleaseStamp, type ReleaseStamp } from "./release-stamp.ts";
import { readRepoFile } from "./repo-file.ts";
import {
  CHECK_WORKFLOW,
  findMissingPermission,
  type ReusableWorkflow,
  SIGN_OFF_WORKFLOW,
  workflowPath,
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
   * The environment `--sign-off-environment` named, which asks for the
   * sign-off caller too.
   *
   * @example "okf-sign-off"
   */
  signOffEnvironment: string | undefined;
};

/** A caller path `okf init` can't read and leaves alone. */
const FOREIGN: CallerRead = { kind: "foreign" };

/** Joins names as a list in prose: `a`, `b`, and `c`. */
const NAME_LIST = new Intl.ListFormat("en-US", {
  style: "long",
  type: "conjunction",
});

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
  const { check, signOff } = targets;
  const isSignOffOurs = isOurs(signOff);
  const isCheckChecked = ask.isAsked || isOurs(check) || isSignOffOurs;

  if (!isCheckChecked) {
    return true;
  }

  const stamp = (params.readStamp ?? readReleaseStamp)();
  let isCurrent = checkCaller({
    caller: check,
    output,
    stamp,
    workflow: CHECK_WORKFLOW,
  });

  if (isSignOffOurs) {
    isCurrent =
      checkCaller({
        caller: signOff,
        output,
        stamp,
        workflow: SIGN_OFF_WORKFLOW,
      }) && isCurrent;
  }

  const others = findOtherCallers(repoRoot);
  const unpaired = findUnpairedCheckbox({ others, targets });

  if (unpaired !== undefined) {
    isCurrent = false;
    output.error(unpaired);
  }

  reportOtherCallers({ others, output });

  return isCurrent;
}

/**
 * Say what keeps a caller from being what a refresh would write.
 *
 * @returns the first problem, after the file's path, or `undefined` when
 *   it's current.
 */
export function findCallerProblem(params: {
  /** The caller as read. @example `{ kind: "absent" }` */
  caller: CallerRead;

  /** The installed stamp, or why there's none. @example readReleaseStamp() */
  stamp: Outcome<ReleaseStamp>;

  /** The workflow the caller calls. @example CHECK_WORKFLOW */
  workflow: ReusableWorkflow;
}): string | undefined {
  const { caller, stamp, workflow } = params;

  if (caller.kind === "absent") {
    return "doesn't exist; run okf init --workflows to write it.";
  }

  if (caller.kind !== "okf") {
    return describeRefusal(
      caller.kind === "invalid" ? caller.problem : undefined
    );
  }

  if (!stamp.isOk) {
    return `can't be checked: ${stamp.reason}`;
  }

  const { choices } = caller;
  const { commit, version } = stamp.value;
  const pin = `${workflowPath(workflow)}@${commit}`;

  if (choices.uses !== pin) {
    return `isn't pinned to okf-tools ${version}'s release commit, ${commit}; run okf init to refresh it.`;
  }

  if (choices.dropped.length > 0) {
    return `passes ${formatNames(choices.dropped)}, which okf-tools ${version}'s ${workflow.file} doesn't declare, so GitHub fails the run; run okf init to drop it.`;
  }

  const missing = findMissingPermission({
    granted: choices.permissions,
    workflow,
  });

  if (missing !== undefined) {
    return `grants less than okf-tools ${version}'s ${workflow.file} needs (${missing}), so GitHub fails the run; run okf init to refresh it.`;
  }

  const text = renderCaller({ choices, stamp: stamp.value, workflow });

  return normalize(caller.text) === text
    ? undefined
    : "is out of date; run okf init to refresh it.";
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
  const { check, signOff } = targets;
  const isFlagged = ask.isAsked || ask.signOffEnvironment !== undefined;
  const isSignOffWanted =
    ask.signOffEnvironment !== undefined || isOurs(signOff);
  const isCheckWanted = isFlagged || isOurs(check) || isSignOffWanted;

  if (!isCheckWanted) {
    return { isOk: true, value: [] };
  }

  const wanted = [
    { caller: check, workflow: CHECK_WORKFLOW },
    ...(isSignOffWanted
      ? [{ caller: signOff, workflow: SIGN_OFF_WORKFLOW }]
      : []),
  ];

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
    if (isFlagged) {
      return { isOk: false, reason: `${stamp.reason} Nothing was written.` };
    }

    output.info(
      `Left ${wanted.map(({ workflow }) => workflow.callerPath).join(" and ")} as they are: ${stamp.reason}`
    );

    return { isOk: true, value: [] };
  }

  const checkChoices = planCheckChoices({ ask, output, targets });
  const writes: CallerWrite[] = [];

  for (const { caller, workflow } of wanted) {
    const choices =
      workflow === CHECK_WORKFLOW
        ? checkChoices
        : planSignOffChoices({ ask, caller });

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

  reportOtherCallers({ others: findOtherCallers(repoRoot), output });

  return { isOk: true, value: writes };
}

/**
 * Read both callers from the repo, refusing a path it can't read, as every
 * file `okf init` writes is: a symlink to outside it or a broken one, or a
 * folder.
 *
 * - Unless `okf init` would write it, such a path reads as a file it didn't
 *   write, which it leaves alone and which answers the checkbox, so a repo
 *   that never asked for the callers runs `okf init` as before: the check
 *   caller is written when the flags ask for it or the sign-off caller is
 *   okf's, and the sign-off caller only when the flags ask.
 */
export function readCallerTargets(params: {
  /** Whether `--workflows` asked for the callers. @example true */
  isAsked: boolean;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<CallerTargets> {
  const { isAsked, repoRoot } = params;
  const checkRead = readRepoFile({
    filePath: CHECK_WORKFLOW.callerPath,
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
    signOff: signOffRead.isOk
      ? readCaller({ text: signOffRead.value, workflow: SIGN_OFF_WORKFLOW })
      : FOREIGN,
  };

  if (!checkRead.isOk && (isAsked || isOurs(targets.signOff))) {
    return checkRead;
  }

  if (!signOffRead.isOk && isAsked) {
    return signOffRead;
  }

  return { isOk: true, value: targets };
}

/**
 * Say whether one caller is current, printing why when it isn't.
 *
 * @returns whether it's current.
 */
function checkCaller(params: {
  /** The caller as read. @example `{ kind: "absent" }` */
  caller: CallerRead;

  /** Where the run prints its lines. @example createOutput("okf") */
  output: Output;

  /** The installed stamp, or why there's none. @example readReleaseStamp() */
  stamp: Outcome<ReleaseStamp>;

  /** The workflow the caller calls. @example CHECK_WORKFLOW */
  workflow: ReusableWorkflow;
}): boolean {
  const { caller, output, stamp, workflow } = params;
  const problem = findCallerProblem({ caller, stamp, workflow });

  if (problem === undefined) {
    output.info(`${workflow.callerPath} is up to date.`);

    return true;
  }

  output.error(`${workflow.callerPath} ${problem}`);

  return false;
}

/**
 * Say why `okf init` can't write or check a caller it didn't write, or
 * can't read back.
 *
 * @param problem - what keeps `okf init` from reading back a caller it
 *   wrote, or `undefined` for one it didn't write.
 * @returns the reason, after the file's path.
 */
function describeRefusal(problem: string | undefined): string {
  return problem === undefined
    ? "wasn't written by okf init, so it's left alone; move it, then run okf init again to write it."
    : `${problem}; fix it by hand, then run okf init again.`;
}

/** List names as code, joined with commas and "and". */
function formatNames(names: readonly string[]): string {
  return NAME_LIST.format(names.map((name) => `\`${name}\``));
}

/** Whether `okf init` wrote a caller, readable or not. */
function isOurs(caller: CallerRead): boolean {
  return caller.kind === "okf" || caller.kind === "invalid";
}

/** Normalize a file's line breaks and byte order mark, for comparing. */
function normalize(text: string): string {
  return text.replace(/^\uFEFF/u, "").replaceAll("\r\n", "\n");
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

/** Say which inputs a refresh drops, since the release doesn't declare them. */
function reportDropped(params: {
  /** The caller's choices. @example defaultChoices(…) */
  choices: CallerChoices;

  /** Where the run prints its lines. @example createOutput("okf") */
  output: Output;

  /** The release. @example `{ commit: "56a6…", version: "0.7.0" }` */
  stamp: ReleaseStamp;

  /** The workflow the caller calls. @example CHECK_WORKFLOW */
  workflow: ReusableWorkflow;
}): void {
  const { choices, output, stamp, workflow } = params;

  if (choices.dropped.length > 0) {
    output.info(
      `Dropped ${formatNames(choices.dropped)} from ${workflow.callerPath}: okf-tools ${stamp.version}'s ${workflow.file} doesn't declare it.`
    );
  }
}
