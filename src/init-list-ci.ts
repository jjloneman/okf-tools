/*
 * What a repo's GitHub workflows do with okf, for `okf init --list`: which
 * files run `okf check`, and which call one of okf-tools' reusable workflows.
 *
 * - A file counts when one of its steps runs `okf check` itself, or runs a
 *   `package.json` script whose own text does. Anything less direct, such as
 *   a script that runs another script or a shell file, isn't followed, so the
 *   report says no check was found, never that there's none.
 *
 * - The files are parsed as YAML, so a commented-out job never counts, and
 *   one that can't be parsed holds nothing.
 */

import { parse } from "yaml";

import { isPlainObject, readArray, readPath } from "./json.ts";
import { readWorkflowFiles } from "./other-callers.ts";
import {
  CHECK_WORKFLOW,
  type ReusableWorkflow,
  SIGN_OFF_WORKFLOW,
} from "./reusable-workflows.ts";

/** What a repo's workflow files do with okf. */
export type CiFacts = {
  /**
   * The jobs that call one of okf-tools' reusable workflows, by file.
   *
   * @example `[{ filePath: ".github/workflows/ci.yml", inputs: {}, … }]`
   */
  calls: readonly WorkflowCall[];

  /**
   * The files with a step that runs `okf check`, from the repo root.
   *
   * @example `[".github/workflows/ci.yml"]`
   */
  checks: readonly string[];
};

/** A job that calls one of okf-tools' reusable workflows. */
export type WorkflowCall = {
  /**
   * The job's file, from the repo root.
   *
   * @example ".github/workflows/ci.yml"
   */
  filePath: string;

  /**
   * The job's `with:` inputs, as written.
   *
   * @example `{ "review-comments": true }`
   */
  inputs: unknown;

  /**
   * The workflow it calls.
   *
   * @example CHECK_WORKFLOW
   */
  workflow: ReusableWorkflow;
};

/**
 * `okf check` as a shell command: okf by its name, or by its source's, in any
 * folder, with both words on one line.
 */
const CHECK_COMMAND =
  /(?:^|[\s"'&(/;|])okf(?:-bin\.(?:js|ts))?["']?[\t ]+check(?![\w:-])/mu;

/**
 * A package manager running a script, with any flags before its name, all on
 * one line, since a bare `yarn` installs and the next line is its own command.
 */
const SCRIPT_COMMAND = new RegExp(
  String.raw`\b(?:bun|npm|pnpm|yarn)` +
    String.raw`(?:[\t ]+(?:run|run-script|--?[\w=-]+))*` +
    String.raw`[\t ]+["']?(?<name>[\w./:@-]+)`,
  "gu"
);

/**
 * A quoted string, or a shell comment: `#` at a line's start or after a
 * space, to its end. The string comes first, so a `#` inside one is kept.
 */
const QUOTED_OR_COMMENT =
  /(?<quoted>"(?:[^"\\]|\\[\s\S])*"|'[^']*')|(?:^|\s)#.*$/gmu;

/** A line break a trailing backslash carries a shell command over. */
const CONTINUED_LINE = /\\\r?\n/gu;

/** Read what a repo's workflow files do with okf. */
export function readCi(params: {
  /**
   * Whether the repo is okf-tools itself, whose workflows call its reusable
   * ones by a local path.
   *
   * @example false
   */
  isSource: boolean;

  /** The repo's `package.json`, parsed. @example `{ name: "app" }` */
  manifest: unknown;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): CiFacts {
  const { isSource, manifest, repoRoot } = params;
  const scripts = readPath({ keys: ["scripts"], value: manifest });
  const calls: WorkflowCall[] = [];
  const checks: string[] = [];

  for (const { filePath, text } of readWorkflowFiles(repoRoot)) {
    const jobs = readJobs(text);

    for (const job of jobs) {
      const workflow = findCalledWorkflow({ isSource, uses: job.uses });

      if (workflow !== undefined) {
        calls.push({ filePath, inputs: job.with, workflow });
      }
    }

    if (
      jobs
        .flatMap((job) => readArray(job.steps))
        .some((step) => isCheckStep({ scripts, step }))
    ) {
      checks.push(filePath);
    }
  }

  return { calls, checks };
}

/** Find the reusable workflow of okf-tools a job's `uses` names, if any. */
function findCalledWorkflow(params: {
  /** Whether a local path is okf-tools' own workflow. @example false */
  isSource: boolean;

  /** The job's `uses`. @example "./.github/workflows/okf-check.yml" */
  uses: unknown;
}): ReusableWorkflow | undefined {
  const { isSource, uses } = params;

  return [CHECK_WORKFLOW, SIGN_OFF_WORKFLOW].find(
    ({ file }) =>
      (typeof uses === "string" &&
        uses.startsWith(`jjloneman/okf-tools/.github/workflows/${file}@`)) ||
      (isSource && uses === `./.github/workflows/${file}`)
  );
}

/** Whether a step runs `okf check`, or a script whose own text does. */
function isCheckStep(params: {
  /** `package.json`'s `scripts`. @example `{ lint: "eslint ." }` */
  scripts: unknown;

  /** The step, as parsed. @example `{ run: "pnpm lint" }` */
  step: unknown;
}): boolean {
  const { scripts, step } = params;
  const run = readPath({ keys: ["run"], value: step });

  if (typeof run !== "string") {
    return false;
  }

  const command = run
    .replaceAll(QUOTED_OR_COMMENT, "$<quoted>")
    .replaceAll(CONTINUED_LINE, " ");

  return (
    CHECK_COMMAND.test(command) ||
    [...command.matchAll(SCRIPT_COMMAND)].some((match) => {
      const script = readPath({ keys: [String(match[1])], value: scripts });

      return typeof script === "string" && CHECK_COMMAND.test(script);
    })
  );
}

/** Read a workflow file's jobs; none when it isn't a workflow. */
function readJobs(text: string): Record<string, unknown>[] {
  let workflow: unknown;

  try {
    // At this level yaml still throws on an error, but prints no warning.
    workflow = parse(text, { logLevel: "error" });
  } catch {
    return [];
  }

  const jobs = readPath({ keys: ["jobs"], value: workflow });

  return isPlainObject(jobs) ? Object.values(jobs).filter(isPlainObject) : [];
}
