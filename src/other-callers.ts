/*
 * The workflow files `okf init` didn't write that call okf-tools' reusable
 * workflows, such as a hand-written job in a repo's CI workflow, which the
 * callers `okf init --workflows` writes replace.
 *
 * - They're found by a `uses:` line that isn't commented out, and never
 *   edited: `okf init` only names them.
 */

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import type { Output } from "./output.ts";

import {
  CHECK_WORKFLOW,
  type ReusableWorkflow,
  SIGN_OFF_WORKFLOW,
  workflowPath,
} from "./reusable-workflows.ts";

/** A workflow file `okf init` didn't write that calls a reusable workflow. */
export type OtherCaller = {
  /**
   * The file, from the repo root.
   *
   * @example ".github/workflows/ci.yml"
   */
  filePath: string;

  /**
   * The reusable workflow it calls.
   *
   * @example CHECK_WORKFLOW
   */
  workflow: ReusableWorkflow;
};

/** A workflow file in the repo, as read. */
export type WorkflowFile = {
  /**
   * The file, from the repo root.
   *
   * @example ".github/workflows/ci.yml"
   */
  filePath: string;

  /**
   * The file's text.
   *
   * @example `"on: push\njobs: {}\n"`
   */
  text: string;
};

/** The folder GitHub reads workflows from. */
export const WORKFLOWS_DIR = ".github/workflows";

/** A workflow file's name, as GitHub reads one. */
const WORKFLOW_FILE_PATTERN = /\.ya?ml$/u;

/** A `uses:` key at a line's start, a step's `- uses:` included. */
const USES_KEY = String.raw`^\s*(?:-\s+)?uses:\s*["']?`;

/**
 * Find the workflow files `okf init` didn't write that call okf-tools'
 * reusable workflows, by a `uses:` line that isn't commented out.
 *
 * @returns each file and the workflow it calls, sorted by file.
 */
export function findOtherCallers(repoRoot: string): OtherCaller[] {
  const ours = new Set([
    CHECK_WORKFLOW.callerPath,
    SIGN_OFF_WORKFLOW.callerPath,
  ]);
  const others: OtherCaller[] = [];

  for (const { filePath, text } of readWorkflowFiles(repoRoot)) {
    if (ours.has(filePath)) {
      continue;
    }

    const lines = text.split(/\r?\n/u);

    for (const workflow of [CHECK_WORKFLOW, SIGN_OFF_WORKFLOW]) {
      const target = `${workflowPath(workflow)}@`.replaceAll(
        ".",
        String.raw`\.`
      );
      const pattern = new RegExp(`${USES_KEY}${target}`, "u");

      if (lines.some((line) => pattern.test(line))) {
        others.push({ filePath, workflow });
      }
    }
  }

  return others;
}

/**
 * Read the repo's workflow files, sorted by name, leaving out any that can't
 * be read; none when there's no folder.
 */
export function readWorkflowFiles(repoRoot: string): WorkflowFile[] {
  const folder = path.join(repoRoot, WORKFLOWS_DIR);
  let names: string[];

  try {
    names = readdirSync(folder).filter((name) =>
      WORKFLOW_FILE_PATTERN.test(name)
    );
  } catch {
    return [];
  }

  return names.sort().flatMap((name) => {
    try {
      return [
        {
          filePath: `${WORKFLOWS_DIR}/${name}`,
          text: readFileSync(path.join(folder, name), "utf8"),
        },
      ];
    } catch {
      return [];
    }
  });
}

/**
 * Say which other workflow files call okf-tools' reusable workflows too, so
 * the repo removes the job the callers replace.
 */
export function reportOtherCallers(params: {
  /** The other workflow files that call a reusable workflow. @example [] */
  others: readonly OtherCaller[];

  /** Where the run prints its lines. @example createOutput("okf") */
  output: Output;
}): void {
  for (const { filePath, workflow } of params.others) {
    params.output.info(
      `${filePath} also calls ${workflow.file}, so both run; remove its job once ${workflow.callerPath} is committed.`
    );
  }
}
