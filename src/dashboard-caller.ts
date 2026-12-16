/*
 * When the dashboard caller `okf init --dashboard` writes runs: on a push to
 * the branches it names, and from the Actions tab.
 *
 * - `okf init` writes the triggers itself, so a release can add one, and
 *   keeps only the branches.
 *
 * - A caller whose `checkbox` is on also runs on an issue's edit, which a
 *   check of a box is.
 */

import type { InputValue } from "./reusable-workflows.ts";

import { isPlainObject } from "./json.ts";

/** The trigger a caller whose `checkbox` is on adds. */
const CHECKBOX_TRIGGER: Readonly<Record<string, unknown>> = {
  issues: { types: ["edited"] },
};

/** Build the dashboard caller's `on`, for a push to these branches. */
export function dashboardTriggers(
  branches: readonly string[]
): Record<string, unknown> {
  return { push: { branches }, workflow_dispatch: {} };
}

/**
 * Say what keeps a caller's `checkbox` from working, after the file's path,
 * or `undefined` when nothing does.
 */
export function findCheckboxProblem(
  inputs: Readonly<Record<string, InputValue>>
): string | undefined {
  const { checkbox, environment = "" } = inputs;

  if (typeof checkbox === "string") {
    return "sets checkbox to an expression; set it to true or false, since okf init writes the triggers from it";
  }

  return checkbox === true && environment === ""
    ? "turns checkbox on with no environment; set it to the one that holds the app's secrets"
    : undefined;
}

/**
 * Build a dashboard caller's `on` afresh from the one it has, keeping the
 * branches it names under `push`, or `undefined` when it names none.
 */
export function readDashboardTriggers(
  triggers: unknown
): Record<string, unknown> | undefined {
  const push = isPlainObject(triggers) ? triggers.push : undefined;
  const branches = isPlainObject(push) ? push.branches : undefined;
  const given: unknown[] = Array.isArray(branches) ? branches : [branches];
  const names = given.filter(
    (name): name is string => typeof name === "string" && name !== ""
  );

  return names.length > 0 && names.length === given.length
    ? dashboardTriggers(names)
    : undefined;
}

/** Add the trigger a dashboard caller's boxes need to its own, with them on. */
export function withCheckboxTrigger(params: {
  /** Whether its `checkbox` is on. @example true */
  isBoxed: boolean;

  /** Its own triggers. @example `{ push: { branches: ["main"] } }` */
  triggers: unknown;
}): unknown {
  const { isBoxed, triggers } = params;

  return isBoxed && isPlainObject(triggers)
    ? { ...triggers, ...CHECKBOX_TRIGGER }
    : triggers;
}
