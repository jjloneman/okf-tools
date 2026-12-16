import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

import { dashboardTriggers } from "./dashboard-caller.ts";
import {
  CHECK_WORKFLOW,
  DASHBOARD_WORKFLOW,
  type InputValue,
  type ReusableWorkflow,
  SIGN_OFF_WORKFLOW,
} from "./reusable-workflows.ts";
import {
  DEFAULT_CHECK_INPUTS,
  DEFAULT_SIGN_OFF_INPUTS,
  defaultChoices,
  renderCaller,
} from "./workflow-callers.ts";

/** The README, which shows each caller as `okf init` writes it. */
const README = readFileSync(new URL("../README.md", import.meta.url), "utf8");

/** The placeholders the README shows for the release's commit and version. */
const PLACEHOLDERS = { commit: "<commit SHA>", version: "<version>" };

/**
 * Read the first YAML code block after a README heading.
 *
 * @returns the block's text, ending with a line break.
 */
function readExample(heading: string): string {
  const start = README.indexOf("```yaml\n", README.indexOf(heading));
  const end = README.indexOf("```\n", start + "```yaml\n".length);

  return README.slice(start + "```yaml\n".length, end);
}

describe("the README's caller examples", () => {
  test.each([
    {
      description: "In GitHub Actions, the check caller",
      heading: "### 🤖 In GitHub Actions",
      inputs: DEFAULT_CHECK_INPUTS,
      workflow: CHECK_WORKFLOW,
    },
    {
      description: "Listing what needs verifying, the dashboard caller",
      heading: "### 📋 Listing what needs verifying",
      inputs: {},
      triggers: dashboardTriggers(["main"]),
      workflow: DASHBOARD_WORKFLOW,
    },
    {
      description: "Signing off from the dashboard, its caller with boxes",
      heading: "### ✅ Signing off from the dashboard",
      inputs: { checkbox: true, environment: "okf-sign-off" },
      triggers: dashboardTriggers(["main"]),
      workflow: DASHBOARD_WORKFLOW,
    },
    {
      description: "Signing off from GitHub, the sign-off caller",
      heading: "### ✍️ Signing off from GitHub",
      inputs: { ...DEFAULT_SIGN_OFF_INPUTS, environment: "okf-sign-off" },
      workflow: SIGN_OFF_WORKFLOW,
    },
  ])(
    "$description is what okf init writes",
    ({
      heading,
      inputs,
      triggers,
      workflow,
    }: {
      /** The README test row's name. @example "the check caller" */
      description: string;

      /** The heading it follows. @example "### 🤖 In GitHub Actions" */
      heading: string;

      /** The caller's inputs. @example `{ "review-comments": true }` */
      inputs: Readonly<Record<string, InputValue>>;

      /** Its triggers, the default when left out. @example `{ push: {} }` */
      triggers?: unknown;

      /** The workflow the caller calls. @example CHECK_WORKFLOW */
      workflow: ReusableWorkflow;
    }) => {
      // Given - the caller okf init writes the first time, with the README's
      // placeholders for the release
      const written = renderCaller({
        choices: defaultChoices({ inputs, triggers, workflow }),
        stamp: PLACEHOLDERS,
        workflow,
      });

      // When - reading the README's example
      const example = readExample(heading);

      // Then - the same text, so the README never drifts from okf init
      expect(example).toBe(written);
    }
  );
});
