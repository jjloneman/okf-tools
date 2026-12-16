import { describe, expect, test } from "vitest";

import { readDashboardTriggers } from "./dashboard-caller.ts";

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
