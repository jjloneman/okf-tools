/*
 * The workflow callers `okf init` writes: how a caller `okf init`
 * wrote is read back into the repo's own choices, and the text it writes
 * from them.
 *
 * - A caller is okf's when its first line is `CALLER_MARKER`; `okf init` owns
 *   it whole, keeping only the choices `CallerChoices` holds and rewriting
 *   the rest, comments included.
 */

import { parse, stringify } from "yaml";

import type { ReleaseStamp } from "./release-stamp.ts";

import {
  findCheckboxProblem,
  readDashboardTriggers,
  withCheckboxTrigger,
} from "./dashboard-caller.ts";
import { isPlainObject } from "./json.ts";
import { describeError } from "./output.ts";
import {
  CHECK_WORKFLOW,
  DASHBOARD_WORKFLOW,
  type InputSpec,
  type InputValue,
  type ReusableWorkflow,
  SIGN_OFF_WORKFLOW,
  workflowPath,
} from "./reusable-workflows.ts";

/** The repo's choices in a caller `okf init` wrote, which a refresh keeps. */
export type CallerChoices = {
  /**
   * Inputs the caller passed that the installed version doesn't declare,
   * which a refresh drops.
   *
   * @example `["sign-off-comment"]`
   */
  dropped: readonly string[];

  /**
   * The job's `with:` inputs the installed version declares, by name, okf's
   * own `okf-version` in the sign-off caller left out.
   *
   * @example `{ "review-comments": true, strict: true }`
   */
  inputs: Readonly<Record<string, InputValue>>;

  /**
   * The job's `name`, which names its status checks.
   *
   * @example "📚 OKF records"
   */
  jobName: string;

  /**
   * The job's `permissions`, as the file grants them, for `--check`.
   *
   * @example `{ contents: "read" }`
   */
  permissions: unknown;

  /**
   * The workflow's `on`, which the check caller keeps whole, and the
   * dashboard caller its push branches of.
   *
   * @example `{ pull_request: {} }`
   */
  triggers: unknown;

  /**
   * The job's `uses`, as the file pins it, for `--check`.
   *
   * @example "jjloneman/okf-tools/.github/workflows/okf-check.yml\@56a676c…"
   */
  uses: unknown;

  /**
   * The workflow's `name`.
   *
   * @example "📚 OKF records"
   */
  workflowName: string;
};

/** A caller file as read from the repo, and what `okf init` makes of it. */
export type CallerRead =
  | {
      /**
       * A file `okf init` didn't write, which it leaves alone.
       *
       * @example "foreign"
       */
      kind: "foreign";
    }
  | {
      /**
       * A file `okf init` wrote that it can't read back, which only a fix by
       * hand mends.
       *
       * @example "invalid"
       */
      kind: "invalid";

      /**
       * What's wrong, after the file's path.
       *
       * @example "holds 2 jobs, not 1"
       */
      problem: string;
    }
  | {
      /**
       * No file.
       *
       * @example "absent"
       */
      kind: "absent";
    }
  | {
      /**
       * The repo's choices in it.
       *
       * @example `{ dropped: [], inputs: {}, … }`
       */
      choices: CallerChoices;

      /**
       * A file `okf init` wrote, read back into its choices.
       *
       * @example "okf"
       */
      kind: "okf";

      /**
       * The file's text.
       *
       * @example "# Written by `okf init` …"
       */
      text: string;
    };

/** The first line of every caller `okf init` writes, which it finds it by. */
export const CALLER_MARKER =
  "# Written by `okf init` from @jjloneman/okf-tools. Run it again to refresh it.";

/** The input `okf init` sets to the installed version. */
const OKF_VERSION_INPUT = "okf-version";

/** The sign-off caller's inputs that each turn a trigger on. */
const SIGN_OFF_ASKS = ["checkbox", "commands", "manual"] as const;

/** A `${{ … }}` expression, which GitHub evaluates to any type. */
const EXPRESSION_PATTERN = /^\$\{\{[\s\S]*\}\}$/u;

/** The `workflow_dispatch` inputs `okf sign-off` reads from a manual run. */
const DISPATCH_INPUTS = {
  paths: {
    default: "all",
    description:
      "The records to sign off, from the repo root, split by commas; or all, for every record the sign-off comment lists as ready.",
    required: true,
    type: "string",
  },
  "pull-request": {
    description: "The pull request's number.",
    required: true,
    type: "number",
  },
} as const;

/** The check caller's triggers the first time: pull requests alone. */
const DEFAULT_CHECK_TRIGGERS = { pull_request: {} };

/** The check caller's inputs the first time. */
export const DEFAULT_CHECK_INPUTS: Readonly<Record<string, InputValue>> = {
  "review-comments": true,
};

/** The sign-off caller's inputs the first time, beside its environment. */
export const DEFAULT_SIGN_OFF_INPUTS: Readonly<Record<string, InputValue>> = {
  checkbox: true,
  commands: true,
  manual: true,
};

/**
 * Build the choices a caller starts with, before the repo changes any.
 *
 * @returns the workflow's default names, with these inputs and triggers.
 */
export function defaultChoices(params: {
  /** The inputs to pass. @example `{ "review-comments": true }` */
  inputs: Readonly<Record<string, InputValue>>;

  /**
   * The workflow's `on`, the check caller's first one when left out, which
   * the sign-off caller never reads.
   *
   * @example `dashboardTriggers(["main"])`
   */
  triggers?: unknown;

  /** The workflow the caller calls. @example CHECK_WORKFLOW */
  workflow: ReusableWorkflow;
}): CallerChoices {
  const { inputs, triggers = DEFAULT_CHECK_TRIGGERS, workflow } = params;

  return {
    dropped: [],
    inputs,
    jobName: workflow.jobName,
    permissions: undefined,
    triggers,
    uses: undefined,
    workflowName: workflow.workflowName,
  };
}

/**
 * Read a caller's text into the repo's choices, when `okf init` wrote it.
 *
 * - A value of the wrong type, a required input left out, a dashboard
 *   caller's `checkbox` with no `environment`, or a sign-off or dashboard
 *   caller no trigger would start, reads as `invalid`, since a refresh would
 *   write a caller GitHub refuses or never runs.
 */
export function readCaller(params: {
  /** The file's text, or `undefined` if missing. @example "# Written…" */
  text: string | undefined;

  /** The workflow the caller calls. @example CHECK_WORKFLOW */
  workflow: ReusableWorkflow;
}): CallerRead {
  const { text, workflow } = params;

  if (text === undefined) {
    return { kind: "absent" };
  }

  if (text.replace(/^\uFEFF/u, "").split(/\r?\n/u)[0] !== CALLER_MARKER) {
    return { kind: "foreign" };
  }

  let parsed: unknown;

  try {
    parsed = parse(text);
  } catch (error) {
    return {
      kind: "invalid",
      problem: `isn't valid YAML: ${describeError(error)}`,
    };
  }

  const jobs = isPlainObject(parsed) ? parsed.jobs : undefined;
  const entries = isPlainObject(jobs) ? Object.values(jobs) : [];
  const [job] = entries;

  if (!isPlainObject(parsed) || entries.length !== 1 || !isPlainObject(job)) {
    return {
      kind: "invalid",
      problem: `should hold one job, which calls ${workflow.file}`,
    };
  }

  const inputs = readInputs({ given: job.with, workflow });

  if (!inputs.isOk) {
    return { kind: "invalid", problem: inputs.reason };
  }

  const triggers =
    workflow === DASHBOARD_WORKFLOW
      ? readDashboardTriggers(parsed.on)
      : (parsed.on ?? DEFAULT_CHECK_TRIGGERS);

  if (triggers === undefined) {
    return {
      kind: "invalid",
      problem: "names no branch under `on.push.branches`, so no push starts it",
    };
  }

  return {
    choices: {
      dropped: inputs.value.dropped,
      inputs: inputs.value.kept,
      jobName: readName({ fallback: workflow.jobName, value: job.name }),
      permissions: job.permissions,
      triggers,
      uses: job.uses,
      workflowName: readName({
        fallback: workflow.workflowName,
        value: parsed.name,
      }),
    },
    kind: "okf",
    text,
  };
}

/**
 * Write a caller's text from the repo's choices and the release it pins.
 *
 * @returns the whole file, ending with a line break.
 */
export function renderCaller(params: {
  /** The repo's choices. @example defaultChoices(…) */
  choices: CallerChoices;

  /** The release. @example `{ commit: "56a6…", version: "0.7.0" }` */
  stamp: ReleaseStamp;

  /** The workflow the caller calls. @example CHECK_WORKFLOW */
  workflow: ReusableWorkflow;
}): string {
  const { choices, stamp, workflow } = params;
  const isCheck = workflow === CHECK_WORKFLOW;
  const { [OKF_VERSION_INPUT]: okfVersion, ...others } = choices.inputs;

  const isBoxed = workflow === DASHBOARD_WORKFLOW && others.checkbox === true;

  // Only a sign-off must name a version, the dashboard's boxes included: the
  // others run the lockfile's okf unless the repo set one.
  const inputs: Record<string, InputValue> =
    workflow === SIGN_OFF_WORKFLOW ||
    isBoxed ||
    (okfVersion !== undefined && okfVersion !== "")
      ? { ...others, [OKF_VERSION_INPUT]: stamp.version }
      : others;

  const lines = [
    CALLER_MARKER,
    describeKept(workflow),
    renderYaml({
      name: choices.workflowName,
      on:
        workflow === SIGN_OFF_WORKFLOW
          ? signOffTriggers(inputs)
          : withCheckboxTrigger({ isBoxed, triggers: choices.triggers }),
    }),
  ];
  const secrets =
    (isBoxed ? workflow.checkboxSecrets : undefined) ?? workflow.secrets;

  if (isCheck) {
    lines.push(
      "",
      "# A newer push to a pull request supersedes its earlier run; a push to a",
      "# branch is never cancelled.",
      "concurrency:",
      "  cancel-in-progress: ${{ github.event_name == 'pull_request' }}",
      "  group: ${{ github.workflow }}-${{ github.ref }}-${{ github.event_name == 'pull_request' && 'pr' || github.sha }}"
    );
  }

  lines.push(
    "",
    "# Nothing by default; the job grants what the called workflow's jobs ask",
    "# for, or GitHub fails the whole run before it starts.",
    "permissions: {}",
    "",
    "jobs:",
    `  ${workflow.jobId}:`,
    indent(renderYaml({ name: choices.jobName }), "    "),
    indent(renderYaml({ permissions: workflow.permissions }), "    ")
  );

  if (secrets.length > 0) {
    lines.push(
      "    secrets:",
      ...secrets.map((secret) => `      ${secret}: \${{ secrets.${secret} }}`)
    );
  }

  lines.push(
    `    uses: ${workflowPath(workflow)}@${stamp.commit} # v${stamp.version}`
  );

  if (Object.keys(inputs).length > 0) {
    lines.push(indent(renderYaml({ with: inputs }), "    "));
  }

  return `${lines.join("\n")}\n`;
}

/** Say, as comment lines, what a refresh keeps of a caller. */
function describeKept(workflow: ReusableWorkflow): string {
  if (workflow === CHECK_WORKFLOW) {
    return "# It keeps the workflow's and the job's names, the triggers and the job's\n# `with:` inputs, and rewrites the rest, comments included.";
  }

  return workflow === DASHBOARD_WORKFLOW
    ? "# It keeps the workflow's and the job's names, the push branches and the\n# job's `with:` inputs, and rewrites the rest, comments included."
    : "# It keeps the workflow's and the job's names and the job's `with:`\n# inputs, and rewrites the rest, the triggers and comments included.";
}

/** Add a prefix to every line of a block. */
function indent(block: string, prefix: string): string {
  return block
    .split("\n")
    .map((line) => (line === "" ? line : `${prefix}${line}`))
    .join("\n");
}

/** Whether a string is a `${{ … }}` expression. */
function isExpression(value: string): boolean {
  return EXPRESSION_PATTERN.test(value.trim());
}

/**
 * Read a caller's `with:` inputs against what its workflow declares.
 *
 * @returns the inputs kept and the names dropped, or why the file can't be
 *   read back.
 */
function readInputs(params: {
  /** The job's `with:`, as parsed. @example `{ strict: true }` */
  given: unknown;

  /** The workflow the caller calls. @example CHECK_WORKFLOW */
  workflow: ReusableWorkflow;
}):
  | {
      /** Whether they could be read; `false` here. @example false */
      isOk: false;

      /** Why not, after the file's path. @example "passes `strict` as …" */
      reason: string;
    }
  | {
      /** Whether they could be read; `true` here. @example true */
      isOk: true;

      /** The inputs kept, and those dropped. @example `{ dropped: [] }` */
      value: {
        /** The names dropped. @example `["thread-replies"]` */
        dropped: string[];

        /** The inputs kept. @example `{ strict: true }` */
        kept: Record<string, InputValue>;
      };
    } {
  const { given, workflow } = params;

  if (given !== undefined && given !== null && !isPlainObject(given)) {
    return {
      isOk: false,
      reason: "passes `with:` as something other than a map",
    };
  }

  const dropped: string[] = [];
  const kept: Record<string, InputValue> = {};
  const isSignOff = workflow === SIGN_OFF_WORKFLOW;

  for (const [name, value] of Object.entries(given ?? {})) {
    const spec = workflow.inputs.find((input) => input.name === name);

    if (spec === undefined) {
      dropped.push(name);
      continue;
    }

    if (isSignOff && name === OKF_VERSION_INPUT) {
      continue;
    }

    const typed = readTyped({ spec, value });

    if (typed === undefined) {
      return {
        isOk: false,
        reason: `passes \`${name}\` as ${JSON.stringify(value)}, not a ${spec.type}`,
      };
    }

    kept[name] = typed;
  }

  for (const spec of workflow.inputs) {
    if (
      spec.required &&
      spec.name !== OKF_VERSION_INPUT &&
      kept[spec.name] === undefined
    ) {
      return {
        isOk: false,
        reason: `doesn't pass \`${spec.name}\`, which ${workflow.file} requires`,
      };
    }
  }

  if (isSignOff) {
    const asks = SIGN_OFF_ASKS.map((name) => kept[name]);

    if (asks.some((value) => typeof value === "string")) {
      return {
        isOk: false,
        reason: `sets ${SIGN_OFF_ASKS.join(", ")} to an expression; set each to true or false, since okf init writes the triggers from them`,
      };
    }

    if (!asks.includes(true)) {
      return {
        isOk: false,
        reason: `turns none of ${SIGN_OFF_ASKS.join(", ")} on, so nothing would start it`,
      };
    }
  }

  if (workflow === DASHBOARD_WORKFLOW) {
    const reason = findCheckboxProblem(kept);

    if (reason !== undefined) {
      return { isOk: false, reason };
    }
  }

  return { isOk: true, value: { dropped, kept } };
}

/** Read a `name`, or the default when it isn't a string. */
function readName(params: {
  /** The default. @example "📚 OKF records" */
  fallback: string;

  /** The parsed value. @example "📚 OKF records" */
  value: unknown;
}): string {
  return typeof params.value === "string" ? params.value : params.fallback;
}

/**
 * Read an input's value as its declared type; a boolean input also takes a
 * `${{ … }}` expression, which GitHub evaluates.
 *
 * @returns the value, or `undefined` when it's the wrong type.
 */
function readTyped(params: {
  /** The input's declaration. @example `{ name: "strict", … }` */
  spec: InputSpec;

  /** The value passed, as parsed. @example true */
  value: unknown;
}): InputValue | undefined {
  const { spec, value } = params;

  if (
    typeof value === "string" &&
    (spec.type === "string" || isExpression(value))
  ) {
    return value;
  }

  return typeof value === "boolean" && spec.type === "boolean"
    ? value
    : undefined;
}

/** Write a map as YAML, keys sorted, with no trailing line break. */
function renderYaml(value: Record<string, unknown>): string {
  return stringify(value, { lineWidth: 0, sortMapEntries: true }).trimEnd();
}

/**
 * Build the sign-off caller's triggers from its inputs: `issue_comment` for
 * `commands` and `checkbox`, and `workflow_dispatch` for `manual`.
 */
function signOffTriggers(
  inputs: Readonly<Record<string, InputValue>>
): Record<string, unknown> {
  const types = [
    ...(inputs.commands === true ? ["created"] : []),
    ...(inputs.checkbox === true ? ["edited"] : []),
  ];

  return {
    ...(types.length > 0 && { issue_comment: { types } }),
    ...(inputs.manual === true && {
      workflow_dispatch: { inputs: DISPATCH_INPUTS },
    }),
  };
}
