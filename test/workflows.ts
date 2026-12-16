/*
 * The release stamp, flags and caller texts the workflow callers' tests
 * share, imported as `#test/workflows`.
 *
 * - An exported text built from other names is joined with `+`, so it keeps
 *   the `string` annotation `isolatedDeclarations` needs, which lint drops
 *   from a template.
 */

import type { WorkflowsAsk } from "../src/init-workflows.ts";
import type { Outcome } from "../src/outcome.ts";
import type { ReleaseStamp } from "../src/release-stamp.ts";

import { dashboardTriggers } from "../src/dashboard-caller.ts";
import {
  CHECK_WORKFLOW,
  DASHBOARD_WORKFLOW,
  type InputValue,
  type ReusableWorkflow,
  SIGN_OFF_WORKFLOW,
} from "../src/reusable-workflows.ts";
import {
  CALLER_MARKER,
  DEFAULT_CHECK_INPUTS,
  DEFAULT_SIGN_OFF_INPUTS,
  defaultChoices,
  renderCaller,
} from "../src/workflow-callers.ts";

/** A release's stamp, fabricated: a made-up commit and version. */
export const FAKE_STAMP: ReleaseStamp = {
  commit: "0123456789abcdef0123456789abcdef01234567",
  version: "9.8.7",
};

/** The check caller's path, from the repo root. */
export const CHECK_PATH: string = CHECK_WORKFLOW.callerPath;

/** The dashboard caller's path, from the repo root. */
export const DASHBOARD_PATH: string = DASHBOARD_WORKFLOW.callerPath;

/** The sign-off caller's path, from the repo root. */
export const SIGN_OFF_PATH: string = SIGN_OFF_WORKFLOW.callerPath;

/** Why the fabricated failing stamp can't pin. */
export const NO_STAMP = "No stamp.";

/** No flag asking for a caller. */
export const NOT_ASKED: WorkflowsAsk = {
  isAsked: false,
  isDashboardAsked: false,
  signOffEnvironment: undefined,
};

/** `--workflows`. */
export const WORKFLOWS: WorkflowsAsk = {
  isAsked: true,
  isDashboardAsked: false,
  signOffEnvironment: undefined,
};

/** `--dashboard`. */
export const DASHBOARD: WorkflowsAsk = {
  isAsked: false,
  isDashboardAsked: true,
  signOffEnvironment: undefined,
};

/** `--sign-off-environment okf-sign-off`, which implies `--workflows`. */
export const SIGN_OFF: WorkflowsAsk = {
  isAsked: true,
  isDashboardAsked: false,
  signOffEnvironment: "okf-sign-off",
};

/** The sign-off caller's default inputs, with its environment. */
export const SIGN_OFF_INPUTS: Readonly<Record<string, InputValue>> = {
  ...DEFAULT_SIGN_OFF_INPUTS,
  environment: "okf-sign-off",
};

/** The check caller's inputs beside a sign-off caller. */
export const PAIRED_CHECK_INPUTS: Readonly<Record<string, InputValue>> = {
  "review-comments": true,
  "sign-off-checkbox": true,
};

/** A caller `okf init` wrote that it can't read back. */
export const INVALID_TEXT: string = CALLER_MARKER + "\njobs: {}\n";

/** A stamp reader that fails, as in a source checkout. */
export function failingStamp(): Outcome<ReleaseStamp> {
  return { isOk: false, reason: NO_STAMP };
}

/** A stamp reader that reads the fake stamp. */
export function fakeStamp(): Outcome<ReleaseStamp> {
  return { isOk: true, value: FAKE_STAMP };
}

/** The default check caller, as the fake stamp's release writes it. */
export function renderCheck(
  inputs: Readonly<Record<string, InputValue>> = DEFAULT_CHECK_INPUTS
): string {
  return render({ inputs, workflow: CHECK_WORKFLOW });
}

/** The dashboard caller for `main`, as the fake stamp's release writes it. */
export function renderDashboard(
  inputs: Readonly<Record<string, InputValue>> = {}
): string {
  return render({
    inputs,
    triggers: dashboardTriggers(["main"]),
    workflow: DASHBOARD_WORKFLOW,
  });
}

/** The default sign-off caller, as the fake stamp's release writes it. */
export function renderSignOff(
  inputs: Readonly<Record<string, InputValue>> = SIGN_OFF_INPUTS
): string {
  return render({ inputs, workflow: SIGN_OFF_WORKFLOW });
}

/** Render a caller with the fake stamp, from the defaults and these inputs. */
function render(params: {
  /** The inputs it passes. @example `{ strict: true }` */
  inputs: Readonly<Record<string, InputValue>>;

  /** Its triggers, the default when left out. @example `{ push: {} }` */
  triggers?: unknown;

  /** The workflow it calls. @example CHECK_WORKFLOW */
  workflow: ReusableWorkflow;
}): string {
  return renderCaller({
    choices: defaultChoices(params),
    stamp: FAKE_STAMP,
    workflow: params.workflow,
  });
}
