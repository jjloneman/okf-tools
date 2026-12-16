import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";

import { FAKE_STAMP } from "#test/workflows";

import { dashboardTriggers } from "./dashboard-caller.ts";
import { DASHBOARD_MARKER } from "./dashboard-text.ts";
import { isPlainObject } from "./json.ts";
import {
  type Access,
  CHECK_WORKFLOW,
  DASHBOARD_WORKFLOW,
  findMissingPermission,
  type InputSpec,
  REUSABLE_WORKFLOWS,
  type ReusableWorkflow,
  SIGN_OFF_WORKFLOW,
  workflowPath,
} from "./reusable-workflows.ts";
import {
  DEFAULT_SIGN_OFF_INPUTS,
  defaultChoices,
  renderCaller,
} from "./workflow-callers.ts";

/** Every reusable workflow, each named for the table tests. */
const WORKFLOWS = REUSABLE_WORKFLOWS.map((workflow) => ({
  description: workflow.file,
  workflow,
}));

/** Read a map from a parsed value, failing the test when it isn't one. */
function readMap(value: unknown): Record<string, unknown> {
  if (!isPlainObject(value)) {
    throw new Error(`Expected a map, got ${JSON.stringify(value)}.`);
  }

  return value;
}

/** Read a reusable workflow's `on.workflow_call`. */
function readWorkflowCall(workflow: ReusableWorkflow): Record<string, unknown> {
  return readMap(readMap(readWorkflowFile(workflow.file).on).workflow_call);
}

/** Read and parse one of this repo's workflow files. */
function readWorkflowFile(file: string): Record<string, unknown> {
  return readMap(
    parse(
      readFileSync(
        new URL(`../.github/workflows/${file}`, import.meta.url),
        "utf8"
      )
    )
  );
}

describe("the reusable workflows' constants", () => {
  test.each(WORKFLOWS)(
    "declare $description's inputs, types and required flags",
    ({ workflow }) => {
      // Given - the workflow's declared inputs
      const declared = readMap(readWorkflowCall(workflow).inputs);

      // When - reading each one's name, type and required flag
      const inputs: InputSpec[] = Object.entries(declared)
        .map(([name, value]) => {
          const { required, type } = readMap(value);

          return { name, required, type } as InputSpec;
        })
        .sort((left, right) => left.name.localeCompare(right.name));

      // Then - the constant's, exactly
      expect(inputs).toStrictEqual(workflow.inputs);
    }
  );

  test.each(WORKFLOWS)(
    "ask for $description's highest access per scope",
    ({ workflow }) => {
      // Given - every job's permissions
      const jobs = readMap(readWorkflowFile(workflow.file).jobs);

      // When - taking the highest access each scope gets
      const highest: Record<string, Access> = {};

      for (const job of Object.values(jobs)) {
        const permissions = readMap(readMap(job).permissions);

        for (const [scope, access] of Object.entries(permissions)) {
          if (access === "write" || highest[scope] === undefined) {
            highest[scope] = access as Access;
          }
        }
      }

      // Then - the constant's
      expect(highest).toStrictEqual(workflow.permissions);
    }
  );

  test.each(WORKFLOWS)("declare $description's secrets", ({ workflow }) => {
    // Given - the workflow's declared secrets, if any
    const secrets = readMap(readWorkflowCall(workflow).secrets ?? {});

    // When - splitting those a caller must pass from the rest
    const names = (isRequired: boolean): string[] =>
      Object.keys(secrets).filter(
        (name) => readMap(secrets[name]).required === isRequired
      );

    // Then - the constant's, the rest being what `checkbox` needs
    expect(names(true)).toStrictEqual(workflow.secrets);
    expect(names(false)).toStrictEqual(workflow.checkboxSecrets ?? []);
  });

  test("match every workflow here that another repo can call", () => {
    // Given - this repo's workflow files

    // When - keeping those a `workflow_call` starts
    const files = readdirSync(
      new URL("../.github/workflows/", import.meta.url)
    ).filter((file) => {
      const { on } = readWorkflowFile(file);

      return isPlainObject(on) && "workflow_call" in on;
    });

    // Then - one constant each
    expect(files.sort()).toStrictEqual(
      REUSABLE_WORKFLOWS.map(({ file }) => file)
    );
  });

  test("gives the dashboard's token to the one step that writes", () => {
    // Given - okf-dashboard.yml's job
    const { jobs, permissions } = readWorkflowFile(DASHBOARD_WORKFLOW.file);
    const job = readMap(readMap(jobs).refresh);
    const steps = job.steps as Record<string, unknown>[];

    // When - finding what reads a token, and the checkout
    const holders = steps.filter((step) =>
      JSON.stringify(step).includes("github.token")
    );

    // Then - only the last step, with no credentials left in the checkout
    expect(permissions).toStrictEqual({});
    expect(JSON.stringify(job)).not.toContain("secrets.");
    expect(holders).toStrictEqual([steps.at(-1)]);

    expect(readMap(steps[0]?.with)).toMatchObject({
      "fetch-depth": 0,
      "persist-credentials": false,
    });
  });

  test("gives the app's secrets to no step that runs the repo's code", () => {
    // Given - okf-dashboard.yml's sign-off job
    const { jobs } = readWorkflowFile(DASHBOARD_WORKFLOW.file);
    const job = readMap(readMap(jobs)["sign-off"]);
    const steps = job.steps as Record<string, unknown>[];

    // When - finding what reads a secret, or a token
    const holders = steps.flatMap((step, index) =>
      /secrets\.|token\.outputs|github\.token/u.test(JSON.stringify(step))
        ? [index]
        : []
    );

    // Then - the guard, the token step and the last, with no checkout, and
    // the app's token asked for no more than it needs
    expect(holders).toStrictEqual([0, 1, steps.length - 1]);
    expect(JSON.stringify(steps)).not.toContain("actions/checkout");
    expect(job.environment).toBe("${{ inputs.environment }}");

    expect(
      Object.entries(readMap(steps[1]?.with)).filter(([name]) =>
        name.startsWith("permission-")
      )
    ).toStrictEqual([
      ["permission-contents", "write"],
      ["permission-pull-requests", "write"],
    ]);
  });

  test("starts a dashboard sign-off from an edit only when it may be a check", () => {
    // Given - okf-dashboard.yml's jobs
    const jobs = readMap(readWorkflowFile(DASHBOARD_WORKFLOW.file).jobs);
    const signOff = readMap(jobs["sign-off"]);
    const refresh = readMap(jobs.refresh);

    // When/Then - only with boxes on, on the bot's dashboard, by a person,
    // whether a box is checked or not, so an uncheck takes a sign-off back
    expect(signOff.if).toBe(
      `\${{ inputs.checkbox && (github.event_name != 'issues' || (github.event.action == 'edited' && github.event.issue.user.login == 'github-actions[bot]' && github.event.sender.type == 'User' && contains(github.event.issue.body, '${DASHBOARD_MARKER}'))) }}`
    );

    // Then - the list is written after it, and not for an edit it skipped
    expect(refresh.needs).toBe("sign-off");

    expect(refresh.if).toBe(
      "${{ !cancelled() && (github.event_name != 'issues' || needs.sign-off.result != 'skipped') }}"
    );

    // Then - neither job ever waits on the other's group, or cancels a run
    expect([signOff, refresh].map((job) => job.concurrency)).toStrictEqual([
      {
        "cancel-in-progress": false,
        group: "okf-dashboard-sign-off-${{ github.repository }}",
      },
      {
        "cancel-in-progress": false,
        group: "okf-dashboard-${{ github.repository }}",
      },
    ]);
  });

  test("call the dashboard here as okf init writes a caller with boxes", () => {
    // Given - this repo's own caller
    const own = readWorkflowFile("dashboard.yml");
    const ownJob = readMap(Object.values(readMap(own.jobs))[0]);

    // When - rendering the one okf init writes for the same inputs
    const rendered = readMap(
      parse(
        renderCaller({
          choices: defaultChoices({
            inputs: { checkbox: true, environment: "okf-sign-off" },
            triggers: dashboardTriggers(["main"]),
            workflow: DASHBOARD_WORKFLOW,
          }),
          stamp: FAKE_STAMP,
          workflow: DASHBOARD_WORKFLOW,
        })
      )
    );
    const job = readMap(Object.values(readMap(rendered.jobs))[0]);

    // Then - the same triggers, permissions and secrets
    expect(own.on).toStrictEqual(rendered.on);
    expect(ownJob.permissions).toStrictEqual(job.permissions);
    expect(ownJob.secrets).toStrictEqual(job.secrets);

    expect(ownJob.with).toStrictEqual({
      ...readMap(job.with),
      "okf-version": "latest",
    });
  });

  test("give a manual sign-off the inputs this repo's sign-off.yml does", () => {
    // Given - this repo's own sign-off caller's manual inputs
    const own = readMap(
      readMap(readMap(readWorkflowFile("sign-off.yml").on).workflow_dispatch)
        .inputs
    );

    // When - rendering the sign-off caller okf init writes
    const rendered = readMap(
      parse(
        renderCaller({
          choices: defaultChoices({
            inputs: { ...DEFAULT_SIGN_OFF_INPUTS, environment: "okf" },
            workflow: SIGN_OFF_WORKFLOW,
          }),
          stamp: FAKE_STAMP,
          workflow: SIGN_OFF_WORKFLOW,
        })
      )
    );

    const inputs = readMap(
      readMap(readMap(rendered.on).workflow_dispatch).inputs
    );

    // Then - the same names, each of the same type
    const typeOf = (value: unknown): unknown => readMap(value).type;

    expect(Object.keys(inputs)).toStrictEqual(Object.keys(own));

    expect(Object.values(inputs).map(typeOf)).toStrictEqual(
      Object.values(own).map(typeOf)
    );
  });
});

describe("findMissingPermission", () => {
  test.each([
    {
      description: "a map granting each scope",
      expected: undefined,
      granted: { ...CHECK_WORKFLOW.permissions },
    },
    {
      description: "write where read is asked",
      expected: undefined,
      granted: {
        contents: "write",
        "pull-requests": "write",
        statuses: "write",
      },
    },
    {
      description: "read where write is asked",
      expected: "pull-requests: write",
      granted: {
        contents: "read",
        "pull-requests": "read",
        statuses: "write",
      },
    },
    {
      description: "a scope left out",
      expected: "contents: read",
      granted: { "pull-requests": "write", statuses: "write" },
    },
    {
      description: "none where read is asked",
      expected: "contents: read",
      granted: {
        contents: "none",
        "pull-requests": "write",
        statuses: "write",
      },
    },
    {
      description: "read-all",
      expected: "pull-requests: write",
      granted: "read-all",
    },
    { description: "write-all", expected: undefined, granted: "write-all" },
    {
      description: "no permissions",
      expected: "contents: read",
      granted: undefined,
    },
  ])("with $description", ({ expected, granted }) => {
    // Given - the check workflow, and what the caller grants

    // When - finding what's missing
    const missing = findMissingPermission({
      granted,
      workflow: CHECK_WORKFLOW,
    });

    // Then - the first scope short, if any
    expect(missing).toBe(expected);
  });
});

describe("workflowPath", () => {
  test("names the workflow in okf-tools' repo", () => {
    // Given - the sign-off workflow

    // When - building its path
    const usesPath = workflowPath(SIGN_OFF_WORKFLOW);

    // Then - its path in jjloneman/okf-tools
    expect(usesPath).toBe(
      "jjloneman/okf-tools/.github/workflows/okf-sign-off.yml"
    );
  });
});
