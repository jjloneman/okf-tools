/*
 * The pure part of a `/okf leave-draft` comment: which records it leaves as
 * drafts, checked against the sign-off comment's lines, the same anchor a
 * sign-off checks.
 *
 * - A record is left only when its line names its blob at the head and was
 *   shown before the person asked, so it never records a choice about text
 *   they couldn't have read.
 *
 * - A line that already says `left` is left already, so asking again does
 *   no harm and still posts the status; a `blocked` line is refused, since
 *   that repo's drafts can't merge as drafts.
 *
 * - `leave-draft-plan.ts` keeps the thread-based plan a reply in a review
 *   thread still uses, until review threads go.
 */
import { DateTime } from "luxon";

import type { LeavePlan } from "./leave-draft-plan.ts";
import type { DraftAnchor } from "./sign-off-history.ts";
import type { Refusal, RequestedPaths } from "./sign-off-plan.ts";

/** What `/okf leave-draft` leaves by the comment's lines, and refuses. */
export type LineLeavePlan = {
  /** The records asked for whose line says `left`. @example ["docs/c.md"] */
  already: readonly string[];

  /** The records to leave, sorted. @example ["docs/a.md"] */
  leave: readonly string[];
} & Pick<LeavePlan, "refused">;

/** Why a record a repo blocks isn't left. */
const BLOCKED =
  "can't merge as a draft, since this repo blocks drafts with `okf.drafts: block`; sign it off instead";

/**
 * List the records a leave-draft run reads at the head: each named, or each
 * the sign-off comment lists as ready for `all`.
 */
export function listLineCandidates(params: {
  /**
   * The sign-off comment's lines, by path.
   *
   * @example `new Map([["docs/a.md", { blob: "3b18…", … }]])`
   */
  anchors: ReadonlyMap<string, DraftAnchor>;

  /** The records asked for. @example "all" */
  requested: RequestedPaths;
}): string[] {
  const { anchors, requested } = params;

  return requested === "all" ? [...anchors.keys()] : [...requested];
}

/**
 * Plan a leave-draft run by the sign-off comment's lines: each record asked
 * for is left when its line names its blob at the head, showed before the
 * person asked, and isn't `blocked`; it's already left when its line says
 * `left`, and refused otherwise.
 *
 * - `all` asks for every record the comment lists as ready.
 *
 * - A line shown in the same second as the person asked counts as after,
 *   since GitHub's times stop at the second.
 */
export function planLineLeave(params: {
  /**
   * The sign-off comment's lines, by path, from a trusted comment.
   *
   * @example `new Map([["docs/a.md", { blob: "3b18…", … }]])`
   */
  anchors: ReadonlyMap<string, DraftAnchor>;

  /** When the person asked, in ISO 8601. @example "2026-11-30T20:00:00Z" */
  askedAt: string;

  /**
   * Each record's blob at the pull request's head.
   *
   * @example `new Map([["docs/a.md", "3b18e512"]])`
   */
  files: ReadonlyMap<string, string>;

  /** The records asked for. @example "all" */
  requested: RequestedPaths;

  /** How to ask again, as a clause. @example "post the command again" */
  retry: string;

  /**
   * Why each record that couldn't be read at the head wasn't, as a clause.
   *
   * @example `new Map([["docs/a.md", "couldn't be read at the head: …"]])`
   */
  unread: ReadonlyMap<string, string>;
}): LineLeavePlan {
  const { anchors, askedAt, files, requested, retry, unread } = params;
  const asked = DateTime.fromISO(askedAt);
  const already: string[] = [];
  const leave: string[] = [];
  const refused: Refusal[] = [];

  for (const path of listLineCandidates({ anchors, requested })) {
    const anchor = anchors.get(path);
    const blob = files.get(path);
    const shown = DateTime.fromISO(anchor?.shownAt ?? "");
    const unreadReason = unread.get(path);

    if (anchor === undefined) {
      refused.push({
        path,
        reason: "isn't listed as ready to sign off in the sign-off comment",
      });
    } else if (anchor.isBlocked === true) {
      refused.push({ path, reason: BLOCKED });
    } else if (unreadReason !== undefined) {
      refused.push({ path, reason: unreadReason });
    } else if (blob === undefined) {
      refused.push({
        path,
        reason:
          "isn't at the pull request's head any more, so there's nothing to leave",
      });
    } else if (blob !== anchor.blob) {
      refused.push({
        path,
        reason:
          "changed after the sign-off comment listed it; try again once the OKF check on the latest commit has run",
      });
    } else if (anchor.left !== undefined) {
      already.push(path);
    } else if (!shown.isValid || !asked.isValid || shown >= asked) {
      refused.push({
        path,
        reason: `was listed in the sign-off comment after you asked, so read it, then ${retry}`,
      });
    } else {
      leave.push(path);
    }
  }

  return {
    already,
    leave: leave.sort((a, b) => a.localeCompare(b)),
    refused,
  };
}
