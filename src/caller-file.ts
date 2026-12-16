/*
 * What `okf init` says and checks of one workflow caller at a time, whichever
 * reusable workflow it calls: whether it's okf's, whether it's current, why
 * it can't be written, and which inputs a refresh drops.
 */

import type { Outcome } from "./outcome.ts";
import type { Output } from "./output.ts";
import type { ReleaseStamp } from "./release-stamp.ts";

import {
  findMissingPermission,
  type ReusableWorkflow,
  workflowPath,
} from "./reusable-workflows.ts";
import {
  type CallerChoices,
  type CallerRead,
  renderCaller,
} from "./workflow-callers.ts";

/** Joins names as a list in prose: `a`, `b`, and `c`. */
const NAME_LIST = new Intl.ListFormat("en-US", {
  style: "long",
  type: "conjunction",
});

/**
 * Say whether one caller is current, printing why when it isn't.
 *
 * @returns whether it's current.
 */
export function checkCaller(params: {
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
export function describeRefusal(problem: string | undefined): string {
  return problem === undefined
    ? "wasn't written by okf init, so it's left alone; move it, then run okf init again to write it."
    : `${problem}; fix it by hand, then run okf init again.`;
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
    return `doesn't exist; run okf init ${workflow.flag} to write it.`;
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

/** Whether `okf init` wrote a caller, readable or not. */
export function isOurs(caller: CallerRead): boolean {
  return caller.kind === "okf" || caller.kind === "invalid";
}

/** Join names as a list in prose: `a`, `a and b`, or `a, b, and c`. */
export function joinNames(names: readonly string[]): string {
  return NAME_LIST.format(names);
}

/** Normalize a file's line breaks and byte order mark, for comparing. */
export function normalize(text: string): string {
  return text.replace(/^\uFEFF/u, "").replaceAll("\r\n", "\n");
}

/** Say which inputs a refresh drops, since the release doesn't declare them. */
export function reportDropped(params: {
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

/** List names as code, joined with commas and "and". */
function formatNames(names: readonly string[]): string {
  return joinNames(names.map((name) => `\`${name}\``));
}
