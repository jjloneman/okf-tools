import { describe, expect, test } from "vitest";

import {
  dashboardTriggers,
  readDashboardTriggers,
} from "./dashboard-caller.ts";
import { DASHBOARD_WORKFLOW, type InputValue } from "./reusable-workflows.ts";
import {
  defaultChoices,
  readCaller,
  renderCaller,
} from "./workflow-callers.ts";

/** Write a dashboard caller with these inputs, and read it back. */
function readBack(
  inputs: Readonly<Record<string, InputValue>>
): ReturnType<typeof readCaller> {
  return readCaller({
    text: renderCaller({
      choices: defaultChoices({
        inputs,
        triggers: dashboardTriggers(["main"]),
        workflow: DASHBOARD_WORKFLOW,
      }),
      stamp: { commit: "a".repeat(40), version: "1.0.0" },
      workflow: DASHBOARD_WORKFLOW,
    }),
    workflow: DASHBOARD_WORKFLOW,
  });
}

describe("a dashboard caller's checkbox", () => {
  test.each([
    {
      description: "as an expression",
      inputs: { checkbox: "${{ vars.BOXES }}", environment: "okf" },
      problem:
        "sets checkbox to an expression; set it to true or false, since okf init writes the triggers from it",
    },
    {
      description: "with no environment",
      inputs: { checkbox: true },
      problem:
        "turns checkbox on with no environment; set it to the one that holds the app's secrets",
    },
  ])("is refused $description", ({ inputs, problem }) => {
    // When/Then - invalid, saying why
    expect(readBack(inputs)).toStrictEqual({ kind: "invalid", problem });
  });

  test("is fine off, with no environment", () => {
    // When/Then - okf's own caller
    expect(readBack({ checkbox: false }).kind).toBe("okf");
  });
});

describe("readDashboardTriggers", () => {
  test.each([
    { branches: ["main"], description: "a list", given: ["main"] },
    { branches: ["main"], description: "one name", given: "main" },
    {
      branches: ["main", "next"],
      description: "two",
      given: ["main", "next"],
    },
  ])(
    "keeps the branches given as $description, and nothing else",
    ({ branches, given }) => {
      // Given - triggers with the branches and more
      const triggers = {
        issues: {},
        push: { branches: given, paths: ["docs"] },
      };

      // When/Then - okf's own triggers for those branches
      expect(readDashboardTriggers(triggers)).toStrictEqual({
        push: { branches },
        workflow_dispatch: {},
      });
    }
  );

  test.each([
    { description: "no triggers", triggers: undefined },
    { description: "triggers as a list", triggers: ["push"] },
    { description: "no push", triggers: { workflow_dispatch: {} } },
    { description: "a push to any branch", triggers: { push: {} } },
    { description: "no branch", triggers: { push: { branches: [] } } },
    { description: "an empty name", triggers: { push: { branches: [""] } } },
    {
      description: "a name that isn't text",
      triggers: { push: { branches: ["main", 1] } },
    },
  ])("reads nothing from $description", ({ triggers }) => {
    // When/Then - nothing to keep
    expect(readDashboardTriggers(triggers)).toBeUndefined();
  });
});
