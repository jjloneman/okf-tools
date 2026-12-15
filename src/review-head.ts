/*
 * Whether a pull request's head holds each commit `T007` names, read in the
 * checkout `okf check --review-file` runs in, so the sign-off comment can
 * tell a change on the base branch alone from one it can sign over.
 *
 * - The head is the pull request event's, as `okf review-comments` reads
 *   it, so no workflow passes a flag an older okf would refuse; outside a
 *   pull request, nothing is marked.
 *
 * - `git merge-base --is-ancestor` answers locally: okf-check.yml checks
 *   out the pull request's test merge with its full history, whose second
 *   parent is the head.
 *
 * - A commit git can't place, such as a head the clone lacks, is left
 *   unmarked, which the comment takes as held.
 */

import type { CheckFinding } from "./check-report.ts";

import { readActionsEvent } from "./actions-env.ts";
import { readGitFailure, runGit } from "./git.ts";
import { readPath } from "./json.ts";

/** A commit's full hash: 40 hex digits for SHA-1, or 64 for SHA-256. */
const COMMIT_HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u;

/** The exit status `git merge-base --is-ancestor` gives for "no". */
const NOT_ANCESTOR_STATUS = 1;

/**
 * Mark each `T007` finding's commit as held by the head or not, asking git
 * once per commit; other findings pass through as they are.
 */
export function markHeldCommits(params: {
  /** The findings to write. @example `[{ code: "T007", … }]` */
  findings: readonly CheckFinding[];

  /** The pull request's head commit. @example "e8da3644c0b1…" */
  head: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): CheckFinding[] {
  const { findings, head, repoRoot } = params;
  const held = new Map<string, boolean | undefined>();
  const isHeld = (commit: string): boolean | undefined => {
    if (!held.has(commit)) {
      held.set(commit, readIsAncestor({ commit, head, repoRoot }));
    }

    return held.get(commit);
  };

  return findings.map((finding) => {
    const { sourceChange } = finding;

    if (sourceChange === undefined) {
      return finding;
    }

    const isInHead = isHeld(sourceChange.commit);

    return isInHead === undefined
      ? finding
      : { ...finding, sourceChange: { ...sourceChange, isInHead } };
  });
}

/**
 * Read the pull request's head commit from the job's event, or nothing
 * outside a pull request's job.
 */
export function readReviewHead(
  env: Readonly<Record<string, string | undefined>>
): string | undefined {
  if (env.GITHUB_EVENT_PATH === undefined) {
    return undefined;
  }

  const event = readActionsEvent(env);
  const head = event.isOk
    ? readPath({ keys: ["pull_request", "head", "sha"], value: event.value })
    : undefined;

  return typeof head === "string" && COMMIT_HASH.test(head) ? head : undefined;
}

/**
 * Ask git whether the head holds a commit: `true` or `false`, or nothing
 * when git can't say, such as for a commit or head the clone lacks.
 */
function readIsAncestor(params: {
  /** The commit to look for. @example "1a2b3c4d…" */
  commit: string;

  /** The head to look in. @example "e8da3644c0b1…" */
  head: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): boolean | undefined {
  const { commit, head, repoRoot } = params;

  try {
    runGit({ args: ["merge-base", "--is-ancestor", commit, head], repoRoot });

    return true;
  } catch (error) {
    return readGitFailure(error).status === NOT_ANCESTOR_STATUS
      ? false
      : undefined;
  }
}
