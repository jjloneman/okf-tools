/*
 * When the dashboard caller `okf init --dashboard` writes runs: on a push to
 * the branches it names, and from the Actions tab.
 *
 * - `okf init` writes the triggers itself, so a release can add one, and
 *   keeps only the branches.
 */

import { isPlainObject } from "./json.ts";

/** Build the dashboard caller's `on`, for a push to these branches. */
export function dashboardTriggers(
  branches: readonly string[]
): Record<string, unknown> {
  return { push: { branches }, workflow_dispatch: {} };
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
