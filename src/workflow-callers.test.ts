import { ESLint } from "eslint";
import { fileURLToPath } from "node:url";
import { format, resolveConfig } from "prettier";
import { describe, expect, test } from "vitest";

import { FAKE_STAMP } from "#test/workflows";

import { dashboardTriggers } from "./dashboard-caller.ts";
import { isPlainObject } from "./json.ts";
import {
  CHECK_WORKFLOW,
  DASHBOARD_WORKFLOW,
  type InputValue,
  type ReusableWorkflow,
  SIGN_OFF_WORKFLOW,
} from "./reusable-workflows.ts";
import {
  CALLER_MARKER,
  type CallerChoices,
  DEFAULT_CHECK_INPUTS,
  DEFAULT_SIGN_OFF_INPUTS,
  defaultChoices,
  readCaller,
  renderCaller,
} from "./workflow-callers.ts";

/** A workflow file's path here, so each tool applies its workflow rules. */
const CALLER_PATH = fileURLToPath(
  new URL("../.github/workflows/okf-check-caller.yml", import.meta.url)
);

/** The check caller's `uses:`, pinned to the fake stamp's commit. */
const CHECK_USES = `jjloneman/okf-tools/.github/workflows/okf-check.yml@${FAKE_STAMP.commit}`;

/** The check caller `okf init --workflows` writes the first time. */
const DEFAULT_CHECK_TEXT = `${CALLER_MARKER}
# It keeps the workflow's and the job's names, the triggers and the job's
# \`with:\` inputs, and rewrites the rest, comments included.
name: 📚 OKF records
on:
  pull_request: {}

# A newer push to a pull request supersedes its earlier run; a push to a
# branch is never cancelled.
concurrency:
  cancel-in-progress: \${{ github.event_name == 'pull_request' }}
  group: \${{ github.workflow }}-\${{ github.ref }}-\${{ github.event_name == 'pull_request' && 'pr' || github.sha }}

# Nothing by default; the job grants what the called workflow's jobs ask
# for, or GitHub fails the whole run before it starts.
permissions: {}

jobs:
  okf:
    name: 📚 OKF records
    permissions:
      contents: read
      pull-requests: write
      statuses: write
    uses: ${CHECK_USES} # v${FAKE_STAMP.version}
    with:
      review-comments: true
`;

/**
 * Whether this Node can load the repo's ESLint config: jj-kit's packages need
 * Node 26, their `engines` floor, and CI also runs the suite on Node 22.
 */
const canLoadEslintConfig = Number.parseInt(process.versions.node, 10) >= 26;

/** This repo's root, whose ESLint config the callers pass. */
const REPO_ROOT = fileURLToPath(new URL("../", import.meta.url));

/** A boolean input set to an expression, which GitHub evaluates. */
const EXPRESSION = "${{ github.event_name == 'push' }}";

/** Each caller `okf init` can write, named for the table tests. */
const VARIANTS: readonly {
  /** What sets the variant apart. @example "the default check caller" */
  description: string;

  /** The inputs it passes. @example `{ "review-comments": true }` */
  inputs: Readonly<Record<string, InputValue>>;

  /** Its triggers, the default when left out. @example `{ push: {} }` */
  triggers?: unknown;

  /** The workflow it calls. @example CHECK_WORKFLOW */
  workflow: ReusableWorkflow;
}[] = [
  {
    description: "the default check caller",
    inputs: DEFAULT_CHECK_INPUTS,
    workflow: CHECK_WORKFLOW,
  },
  {
    description: "a check caller with no inputs",
    inputs: {},
    workflow: CHECK_WORKFLOW,
  },
  {
    description: "a check caller with every input",
    inputs: {
      bundles: "docs/decisions\n\ndocs/references",
      changed: false,
      "node-version": "26",
      "okf-version": "1.0.0",
      "review-comments": true,
      "sign-off-checkbox": true,
      strict: EXPRESSION,
    },
    triggers: {
      pull_request: { branches: ["main"] },
      push: { branches: ["main"] },
    },
    workflow: CHECK_WORKFLOW,
  },
  {
    description: "the default dashboard caller",
    inputs: {},
    triggers: dashboardTriggers(["main"]),
    workflow: DASHBOARD_WORKFLOW,
  },
  {
    description: "a dashboard caller with every input, on two branches",
    inputs: { "node-version": "26", "okf-version": "1.0.0" },
    triggers: dashboardTriggers(["trunk", "release/*"]),
    workflow: DASHBOARD_WORKFLOW,
  },
  {
    description: "a dashboard caller with boxes",
    inputs: { checkbox: true, environment: "okf-sign-off" },
    triggers: dashboardTriggers(["main"]),
    workflow: DASHBOARD_WORKFLOW,
  },
  {
    description: "the default sign-off caller",
    inputs: { ...DEFAULT_SIGN_OFF_INPUTS, environment: "okf-sign-off" },
    workflow: SIGN_OFF_WORKFLOW,
  },
  {
    description: "a sign-off caller for commands alone",
    inputs: { commands: true, environment: "true" },
    workflow: SIGN_OFF_WORKFLOW,
  },
  {
    description: "a sign-off caller for the checkbox alone",
    inputs: { checkbox: true, environment: "okf", "node-version": "26" },
    workflow: SIGN_OFF_WORKFLOW,
  },
  {
    description: "a sign-off caller for manual runs alone",
    inputs: { checkbox: false, environment: "okf", manual: true },
    workflow: SIGN_OFF_WORKFLOW,
  },
];

/** A check caller's text: the marker, then a one-job body. */
function checkText(job: string): string {
  return `${CALLER_MARKER}\njobs:\n  okf:\n${job}`;
}

/** Read a caller's text, failing the test unless it's okf's. */
function readOkfChoices(params: {
  /** The file's text. @example DEFAULT_CHECK_TEXT */
  text: string;

  /** The workflow the caller calls. @example CHECK_WORKFLOW */
  workflow: ReusableWorkflow;
}): CallerChoices {
  const read = readCaller(params);

  if (read.kind !== "okf") {
    throw new Error(`Expected okf's caller, got ${JSON.stringify(read)}.`);
  }

  return read.choices;
}

/** Render a variant with the fake stamp. */
function renderVariant(variant: (typeof VARIANTS)[number]): string {
  return renderCaller({
    choices: defaultChoices(variant),
    stamp: FAKE_STAMP,
    workflow: variant.workflow,
  });
}

/** A sign-off caller's text passing these `with:` lines. */
function signOffText(withLines: string): string {
  return `${CALLER_MARKER}\njobs:\n  sign-off:\n    with:\n${withLines}`;
}

describe("readCaller", () => {
  test("reads no file as absent", () => {
    // Given - no file

    // When - reading it
    const read = readCaller({ text: undefined, workflow: CHECK_WORKFLOW });

    // Then - absent
    expect(read).toStrictEqual({ kind: "absent" });
  });

  test("reads a file with no marker as foreign", () => {
    // Given - a workflow someone wrote by hand
    const text = "name: Mine\non: push\n";

    // When - reading it
    const read = readCaller({ text, workflow: CHECK_WORKFLOW });

    // Then - foreign
    expect(read).toStrictEqual({ kind: "foreign" });
  });

  test("reads the default caller back into its choices", () => {
    // Given - the default check caller

    // When - reading it
    const read = readCaller({
      text: DEFAULT_CHECK_TEXT,
      workflow: CHECK_WORKFLOW,
    });

    // Then - its names, triggers, inputs, permissions and pin
    expect(read).toStrictEqual({
      choices: {
        dropped: [],
        inputs: { "review-comments": true },
        jobName: "📚 OKF records",
        permissions: {
          contents: "read",
          "pull-requests": "write",
          statuses: "write",
        },
        triggers: { pull_request: {} },
        uses: CHECK_USES,
        workflowName: "📚 OKF records",
      },
      kind: "okf",
      text: DEFAULT_CHECK_TEXT,
    });
  });

  test("reads a marker after a byte order mark", () => {
    // Given - the default caller saved with a byte order mark
    const text = `\uFEFF${DEFAULT_CHECK_TEXT}`;

    // When - reading it
    const read = readCaller({ text, workflow: CHECK_WORKFLOW });

    // Then - okf's, with the same choices
    expect(read).toMatchObject({
      choices: readOkfChoices({
        text: DEFAULT_CHECK_TEXT,
        workflow: CHECK_WORKFLOW,
      }),
      kind: "okf",
    });
  });

  test("reads a caller with Windows line breaks", () => {
    // Given - the default caller with CRLF line breaks
    const text = DEFAULT_CHECK_TEXT.replaceAll("\n", "\r\n");

    // When - reading it
    const read = readCaller({ text, workflow: CHECK_WORKFLOW });

    // Then - okf's, with the same choices
    expect(read).toMatchObject({
      choices: readOkfChoices({
        text: DEFAULT_CHECK_TEXT,
        workflow: CHECK_WORKFLOW,
      }),
      kind: "okf",
    });
  });

  test("refuses a caller that isn't valid YAML", () => {
    // Given - a caller with an unclosed list
    const text = `${CALLER_MARKER}\njobs: [\n`;

    // When - reading it
    const read = readCaller({ text, workflow: CHECK_WORKFLOW });

    // Then - invalid, with the parser's reason
    expect(read).toStrictEqual({
      kind: "invalid",
      problem: expect.stringMatching(/^isn't valid YAML: /u) as unknown,
    });
  });

  test.each([
    { description: "the marker alone", text: `${CALLER_MARKER}\n` },
    { description: "no jobs", text: `${CALLER_MARKER}\njobs: {}\n` },
    {
      description: "two jobs",
      text: `${CALLER_MARKER}\njobs:\n  a:\n    uses: x\n  b:\n    uses: y\n`,
    },
    { description: "a job that isn't a map", text: checkText("    3\n") },
  ])("refuses a caller with $description", ({ text }) => {
    // Given - a caller that doesn't hold one job

    // When - reading it
    const read = readCaller({ text, workflow: CHECK_WORKFLOW });

    // Then - invalid
    expect(read).toStrictEqual({
      kind: "invalid",
      problem: "should hold one job, which calls okf-check.yml",
    });
  });

  test.each([
    {
      description: "`with:` as a list",
      problem: "passes `with:` as something other than a map",
      text: checkText("    with: [strict]\n"),
    },
    {
      description: "a boolean input as a string",
      problem: 'passes `strict` as "yes", not a boolean',
      text: checkText("    with:\n      strict: yes\n"),
    },
    {
      description: "a string input as a number",
      problem: "passes `node-version` as 26, not a string",
      text: checkText("    with:\n      node-version: 26\n"),
    },
    {
      description: "a string input as a boolean",
      problem: "passes `bundles` as true, not a string",
      text: checkText("    with:\n      bundles: true\n"),
    },
    {
      description: "no environment for the sign-off",
      problem: "doesn't pass `environment`, which okf-sign-off.yml requires",
      text: signOffText("      commands: true\n"),
      workflow: SIGN_OFF_WORKFLOW,
    },
    {
      description: "the sign-off checkbox as an expression",
      problem:
        "sets checkbox, commands, manual to an expression; set each to true or false, since okf init writes the triggers from them",
      text: signOffText(
        `      checkbox: "${EXPRESSION}"\n      environment: okf\n`
      ),
      workflow: SIGN_OFF_WORKFLOW,
    },
    {
      description: "no sign-off trigger turned on",
      problem:
        "turns none of checkbox, commands, manual on, so nothing would start it",
      text: signOffText("      environment: okf\n      manual: false\n"),
      workflow: SIGN_OFF_WORKFLOW,
    },
  ])(
    "refuses a caller with $description",
    ({ problem, text, workflow = CHECK_WORKFLOW }) => {
      // Given - a caller whose inputs can't be written back

      // When - reading it
      const read = readCaller({ text, workflow });

      // Then - invalid, saying why
      expect(read).toStrictEqual({ kind: "invalid", problem });
    }
  );

  test("keeps an expression for a check caller's boolean input", () => {
    // Given - strict set to an expression
    const text = checkText(`    with:\n      strict: "${EXPRESSION}"\n`);

    // When - reading it
    const choices = readOkfChoices({ text, workflow: CHECK_WORKFLOW });

    // Then - the expression kept as it is
    expect(choices.inputs).toStrictEqual({ strict: EXPRESSION });
  });

  test("drops an input the workflow doesn't declare", () => {
    // Given - a check caller passing an input okf-check.yml dropped
    const text = checkText(
      "    with:\n      strict: true\n      thread-replies: true\n"
    );

    // When - reading it
    const choices = readOkfChoices({ text, workflow: CHECK_WORKFLOW });

    // Then - the input listed as dropped, and left out of the inputs
    expect(choices.dropped).toStrictEqual(["thread-replies"]);
    expect(choices.inputs).toStrictEqual({ strict: true });
  });

  test("skips the sign-off caller's okf-version, which okf init sets", () => {
    // Given - a sign-off caller passing okf-version
    const text = signOffText(
      "      commands: true\n      environment: okf\n      okf-version: 0.1.0\n"
    );

    // When - reading it
    const choices = readOkfChoices({ text, workflow: SIGN_OFF_WORKFLOW });

    // Then - neither kept nor dropped
    expect(choices.inputs).toStrictEqual({
      commands: true,
      environment: "okf",
    });

    expect(choices.dropped).toStrictEqual([]);
  });

  test("reads the defaults for a caller with no names or triggers", () => {
    // Given - a caller with a job and nothing else
    const text = checkText("    name: 3\n    uses: x\n    with:\n");

    // When - reading it
    const choices = readOkfChoices({ text, workflow: CHECK_WORKFLOW });

    // Then - the default names and triggers, and no inputs
    expect(choices).toStrictEqual({
      dropped: [],
      inputs: {},
      jobName: "📚 OKF records",
      permissions: undefined,
      triggers: { pull_request: {} },
      uses: "x",
      workflowName: "📚 OKF records",
    });
  });
});

describe("renderCaller", () => {
  test("writes the default check caller", () => {
    // Given - the check caller's default choices
    const choices = defaultChoices({
      inputs: DEFAULT_CHECK_INPUTS,
      workflow: CHECK_WORKFLOW,
    });

    // When - rendering it
    const text = renderCaller({
      choices,
      stamp: FAKE_STAMP,
      workflow: CHECK_WORKFLOW,
    });

    // Then - the whole file, pinned to the stamp's commit
    expect(text).toBe(DEFAULT_CHECK_TEXT);
  });

  test.each([
    { description: "left out", expected: undefined, inputs: {} },
    {
      description: "empty",
      expected: undefined,
      inputs: { "okf-version": "" },
    },
    {
      description: "set",
      expected: FAKE_STAMP.version,
      inputs: { "okf-version": "0.1.0" },
    },
  ])(
    "writes the check caller's okf-version when it's $description",
    ({ expected, inputs }) => {
      // Given - the check caller with okf-version as given
      const choices = defaultChoices({ inputs, workflow: CHECK_WORKFLOW });

      // When - rendering it and reading it back
      const text = renderCaller({
        choices,
        stamp: FAKE_STAMP,
        workflow: CHECK_WORKFLOW,
      });

      // Then - okf-version left out, or set to the installed version
      expect(
        readOkfChoices({ text, workflow: CHECK_WORKFLOW }).inputs["okf-version"]
      ).toBe(expected);
    }
  );

  test("writes no `with:` for a caller with no inputs", () => {
    // Given - the check caller with no inputs
    const choices = defaultChoices({ inputs: {}, workflow: CHECK_WORKFLOW });

    // When - rendering it
    const text = renderCaller({
      choices,
      stamp: FAKE_STAMP,
      workflow: CHECK_WORKFLOW,
    });

    // Then - the pin is the last line
    expect(text.endsWith(`# v${FAKE_STAMP.version}\n`)).toBe(true);
    expect(text).not.toContain("\n    with:");
  });

  test.each([
    {
      description: "commands alone",
      expected: { issue_comment: { types: ["created"] } },
      inputs: { commands: true },
    },
    {
      description: "the checkbox alone",
      expected: { issue_comment: { types: ["edited"] } },
      inputs: { checkbox: true, commands: false },
    },
    {
      description: "manual runs alone",
      expected: ["workflow_dispatch"],
      inputs: { manual: true },
    },
    {
      description: "all three",
      expected: ["issue_comment", "workflow_dispatch"],
      inputs: DEFAULT_SIGN_OFF_INPUTS,
    },
  ])(
    "writes the sign-off caller's triggers for $description",
    ({ expected, inputs }) => {
      // Given - the sign-off caller with these inputs on
      const choices = defaultChoices({
        inputs: { ...inputs, environment: "okf" },
        workflow: SIGN_OFF_WORKFLOW,
      });

      // When - rendering it and reading back its triggers
      const text = renderCaller({
        choices,
        stamp: FAKE_STAMP,
        workflow: SIGN_OFF_WORKFLOW,
      });

      const { triggers } = readOkfChoices({
        text,
        workflow: SIGN_OFF_WORKFLOW,
      });

      // Then - the triggers they turn on, and only those
      expect(
        Array.isArray(expected)
          ? Object.keys(isPlainObject(triggers) ? triggers : {})
          : triggers
      ).toStrictEqual(expected);
    }
  );

  test.each(VARIANTS)("reads back $description unchanged", (variant) => {
    // Given - the variant, rendered
    const text = renderVariant(variant);

    // When - reading it back and rendering it again
    const again = renderCaller({
      choices: readOkfChoices({ text, workflow: variant.workflow }),
      stamp: FAKE_STAMP,
      workflow: variant.workflow,
    });

    // Then - the same text
    expect(again).toBe(text);
  });

  test("writes every variant as this repo's Prettier wants it", async () => {
    // Given - this repo's Prettier config, for a workflow file
    const config = await resolveConfig(CALLER_PATH);

    for (const variant of VARIANTS) {
      // When - rendering the variant
      const text = renderVariant(variant);

      // Then - Prettier leaves it as it is
      expect(await format(text, { ...config, filepath: CALLER_PATH })).toBe(
        text
      );
    }
  });

  test.skipIf(!canLoadEslintConfig)(
    "writes every variant as this repo's ESLint wants it",
    async () => {
      // Given - this repo's linter
      const eslint = new ESLint({ cwd: REPO_ROOT });

      for (const variant of VARIANTS) {
        // When - rendering the variant and linting it as a workflow file
        const [result] = await eslint.lintText(renderVariant(variant), {
          filePath: CALLER_PATH,
        });

        // Then - ESLint reports nothing
        expect(result?.messages).toStrictEqual([]);
      }
    }
  );
});
