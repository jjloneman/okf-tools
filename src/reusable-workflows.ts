/*
 * okf-tools' reusable workflows, `okf-check.yml`, `okf-dashboard.yml` and
 * `okf-sign-off.yml`, as the callers `okf init` writes must call them: each
 * one's inputs, the permissions its jobs ask for, and the secrets it
 * requires.
 *
 * - They must match the files in `.github/workflows/`, which a test checks,
 *   so a release never writes a caller its own workflow refuses.
 */

import { isPlainObject } from "./json.ts";

/** What a job may do with one scope of `GITHUB_TOKEN`. */
export type Access = "read" | "write";

/** One input a reusable workflow declares. */
export type InputSpec = {
  /**
   * The input's name.
   *
   * @example "review-comments"
   */
  name: string;

  /**
   * Whether a caller must pass it.
   *
   * @example false
   */
  required: boolean;

  /**
   * The input's type, as `workflow_call` declares it.
   *
   * @example "boolean"
   */
  type: "boolean" | "string";
};

/** What a reusable workflow's input holds, once passed. */
export type InputValue = boolean | string;

/** One of okf-tools' reusable workflows, and the caller `okf init` writes. */
export type ReusableWorkflow = {
  /**
   * The caller's path, from the repo root.
   *
   * @example ".github/workflows/okf-check-caller.yml"
   */
  callerPath: string;

  /**
   * The secrets its `checkbox` input needs, which a caller passes by name
   * only with it on; absent when it needs none of its own.
   *
   * @example `["OKF_SIGN_OFF_CLIENT_ID"]`
   */
  checkboxSecrets?: readonly string[];

  /**
   * The reusable workflow's file name, in `.github/workflows/`.
   *
   * @example "okf-check.yml"
   */
  file: string;

  /**
   * The `okf init` flag that writes the caller, for messages.
   *
   * @example "--workflows"
   */
  flag: string;

  /**
   * Every input it declares, sorted by name.
   *
   * @example `[{ name: "bundles", required: false, type: "string" }]`
   */
  inputs: readonly InputSpec[];

  /**
   * The caller's job ID.
   *
   * @example "okf"
   */
  jobId: string;

  /**
   * The caller's job's default `name`.
   *
   * @example "📚 OKF records"
   */
  jobName: string;

  /**
   * What its jobs ask of `GITHUB_TOKEN`, the highest per scope, which the
   * caller must grant, since GitHub fails the whole run otherwise.
   *
   * @example `{ contents: "read" }`
   */
  permissions: Readonly<Record<string, Access>>;

  /**
   * The secrets it requires, which the caller passes by name.
   *
   * @example `["OKF_SIGN_OFF_CLIENT_ID"]`
   */
  secrets: readonly string[];

  /**
   * The caller's default workflow `name`.
   *
   * @example "📚 OKF records"
   */
  workflowName: string;
};

/** The GitHub App's secrets, which every job that signs off needs. */
const APP_SECRETS: readonly string[] = [
  "OKF_SIGN_OFF_CLIENT_ID",
  "OKF_SIGN_OFF_PRIVATE_KEY",
];

/** `okf-check.yml`, and the caller `okf init --workflows` writes for it. */
export const CHECK_WORKFLOW: ReusableWorkflow = {
  callerPath: ".github/workflows/okf-check-caller.yml",
  file: "okf-check.yml",
  flag: "--workflows",
  inputs: [
    { name: "bundles", required: false, type: "string" },
    { name: "changed", required: false, type: "boolean" },
    { name: "node-version", required: false, type: "string" },
    { name: "okf-version", required: false, type: "string" },
    { name: "review-comments", required: false, type: "boolean" },
    { name: "sign-off-checkbox", required: false, type: "boolean" },
    { name: "strict", required: false, type: "boolean" },
  ],
  jobId: "okf",
  jobName: "📚 OKF records",
  permissions: {
    contents: "read",
    "pull-requests": "write",
    statuses: "write",
  },
  secrets: [],
  workflowName: "📚 OKF records",
};

/** `okf-dashboard.yml`, and the caller `okf init --dashboard` writes for it. */
export const DASHBOARD_WORKFLOW: ReusableWorkflow = {
  callerPath: ".github/workflows/okf-dashboard-caller.yml",
  checkboxSecrets: APP_SECRETS,
  file: "okf-dashboard.yml",
  flag: "--dashboard",
  inputs: [
    { name: "checkbox", required: false, type: "boolean" },
    { name: "environment", required: false, type: "string" },
    { name: "node-version", required: false, type: "string" },
    { name: "okf-version", required: false, type: "string" },
  ],
  jobId: "dashboard",
  jobName: "📋 OKF dashboard",
  permissions: { contents: "read", issues: "write" },
  secrets: [],
  workflowName: "📋 OKF dashboard",
};

/**
 * `okf-sign-off.yml`, and the caller `okf init --sign-off-environment`
 * writes for it.
 */
export const SIGN_OFF_WORKFLOW: ReusableWorkflow = {
  callerPath: ".github/workflows/okf-sign-off-caller.yml",
  file: "okf-sign-off.yml",
  flag: "--sign-off-environment <name>",
  inputs: [
    { name: "checkbox", required: false, type: "boolean" },
    { name: "commands", required: false, type: "boolean" },
    { name: "environment", required: true, type: "string" },
    { name: "manual", required: false, type: "boolean" },
    { name: "node-version", required: false, type: "string" },
    { name: "okf-version", required: true, type: "string" },
  ],
  jobId: "sign-off",
  jobName: "✍️ Sign off",
  permissions: { "pull-requests": "write", statuses: "write" },
  secrets: APP_SECRETS,
  workflowName: "✍️ OKF sign-off",
};

/** Every reusable workflow `okf init` can write a caller for. */
export const REUSABLE_WORKFLOWS: readonly ReusableWorkflow[] = [
  CHECK_WORKFLOW,
  DASHBOARD_WORKFLOW,
  SIGN_OFF_WORKFLOW,
];

/**
 * Say what keeps a caller's permissions from covering what its workflow's
 * jobs ask for.
 *
 * @returns the first scope it doesn't grant enough of, as `scope: access`,
 *   or `undefined` when it grants enough.
 */
export function findMissingPermission(params: {
  /** The job's `permissions`, as parsed. @example `{ contents: "read" }` */
  granted: unknown;

  /** The workflow the caller calls. @example CHECK_WORKFLOW */
  workflow: ReusableWorkflow;
}): string | undefined {
  const { granted, workflow } = params;

  for (const [scope, needed] of Object.entries(workflow.permissions)) {
    // `read-all` and `write-all` grant every scope at once.
    const access = isPlainObject(granted)
      ? granted[scope]
      : String(granted).replace(/-all$/u, "");

    if (access !== "write" && (needed === "write" || access !== "read")) {
      return `${scope}: ${needed}`;
    }
  }

  return undefined;
}

/** The full `uses:` path of a reusable workflow, before its `@`. */
export function workflowPath(workflow: ReusableWorkflow): string {
  return `jjloneman/okf-tools/.github/workflows/${workflow.file}`;
}
