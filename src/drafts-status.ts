/*
 * The `⏳ OKF drafts` commit status: whether a draft the pull request changes
 * still waits to be verified or left with `/okf leave-draft`, which a
 * ruleset can require before a merge.
 *
 * - One count serves both runs that post it: the comments job counts from
 *   the record states it writes the comment from, and a leave-draft run
 *   counts from the comment's lines, which those states wrote; a test
 *   checks the two agree.
 *
 * - A draft counts while the pull request changes it, and one outside the
 *   diff never counts, as it can't be signed off from the conversation.
 *
 * - A count the comment can't give, as an older okf-check's, is never read
 *   as none, so nothing passes on a comment that doesn't say.
 */

import type { DraftLines } from "./sign-off-lines.ts";
import type { RecordState } from "./sign-off-states.ts";

/** The status as a run posts it on the pull request's head. */
export type DraftsStatus = {
  /**
   * What it says, under GitHub's 140-character cap.
   *
   * @example "2 drafts to verify or leave with /okf leave-draft."
   */
  description: string;

  /** GitHub's state for it. @example "failure" */
  state: "error" | "failure" | "success";
};

/**
 * The status's name, which a ruleset requires.
 *
 * - Its emoji is one of 3 bytes in UTF-8, since GitHub refuses a status
 *   name with a 4-byte character, as most emoji are.
 *
 * - ⏳ shows as an emoji with no variation selector, so a ruleset's copy
 *   can't differ by an invisible U+FE0F.
 */
export const DRAFTS_CONTEXT = "⏳ OKF drafts";

/** What the status says when a run couldn't count the drafts. */
export const COUNT_FAILED: DraftsStatus = {
  description: "Couldn't check the drafts; re-run the OKF check.",
  state: "error",
};

/**
 * Count the records that wait, from the comment's lines: each ready line
 * not left as a draft, a blocked one even if it says left, plus those it
 * says wait with no line; `undefined` when it doesn't say how many.
 */
export function countLinesWaiting(lines: DraftLines): number | undefined {
  if (lines.unreachable === undefined) {
    return undefined;
  }

  // A renewal's line never waits: its record is signed off already.
  const ready = [...lines.lines.values()].filter(
    (line) =>
      line.isRenewal !== true &&
      (line.left === undefined || line.isBlocked === true)
  );

  return ready.length + lines.unreachable;
}

/**
 * Count the records that wait, from the states the comment is written
 * from: each that needs a sign-off, and each left as a draft in a repo
 * that blocks drafts, where a left draft still can't merge.
 */
export function countStatesWaiting(params: {
  /** Whether the repo blocks drafts. @example false */
  isBlocked: boolean;

  /** Where each record stands. @example `[{ path: "docs/a.md", … }]` */
  states: readonly RecordState[];
}): number {
  const { isBlocked, states } = params;

  return states.filter(
    (record) =>
      record.state === "sign-off" || (record.state === "draft" && isBlocked)
  ).length;
}

/**
 * Plan the status from how many records wait: `success` at none, and
 * `failure` naming how many otherwise, or when the count is unknown.
 */
export function planDraftsStatus(params: {
  /**
   * Whether the repo blocks drafts, so the only way on is a sign-off.
   *
   * @example false
   */
  isBlocked: boolean;

  /** How many records wait, or `undefined` when unknown. @example 2 */
  waiting: number | undefined;
}): DraftsStatus {
  const { isBlocked, waiting } = params;

  if (waiting === 0) {
    return {
      description: "No draft is waiting to be verified.",
      state: "success",
    };
  }

  const count =
    waiting === undefined
      ? "Drafts"
      : `${String(waiting)} ${waiting === 1 ? "draft" : "drafts"}`;

  return {
    description: isBlocked
      ? `${count} to verify; this repo blocks drafts.`
      : `${count} to verify or leave with /okf leave-draft.`,
    state: "failure",
  };
}
