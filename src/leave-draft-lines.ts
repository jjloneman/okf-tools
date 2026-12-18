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
 */

import { DateTime } from "luxon";

import type { DraftAnchor } from "./sign-off-history.ts";
import type { Refusal, RequestedPaths } from "./sign-off-plan.ts";

import { formatOwnText } from "./draft-wording.ts";

/** What a leave-draft run did, for its comment on the conversation. */
export type LeaveOutcome = {
  /** The records left as drafts, already left ones too. @example ["a.md"] */
  left: readonly string[];

  /**
   * A last line for what went wrong beyond the records, as a sentence.
   *
   * @example "The ⏳ OKF drafts status couldn't be posted, …"
   */
  note?: string;

  /**
   * The records it didn't leave, refused or failed, and why.
   *
   * @example `[{ path: "docs/b.md", reason: "isn't listed as ready" }]`
   */
  notLeft: readonly Refusal[];
};

/** What `/okf leave-draft` leaves by the comment's lines, and refuses. */
export type LineLeavePlan = {
  /** The records asked for whose line says `left`. @example ["docs/c.md"] */
  already: readonly string[];

  /** The records to leave, sorted. @example ["docs/a.md"] */
  leave: readonly string[];

  /**
   * The records it won't leave, in the order asked for.
   *
   * @example `[{ path: "docs/b.md", reason: "isn't listed as ready" }]`
   */
  refused: readonly Refusal[];
};

/** Why a record a repo blocks isn't left. */
const BLOCKED =
  "can't merge as a draft, since this repo blocks drafts with `drafts: block` in its okf config; verify it instead";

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
        reason: 'isn\'t marked "not verified" in the sign-off comment',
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

/**
 * Word the comment that says what a leave-draft run didn't leave, and what
 * it left, for the pull request's conversation.
 *
 * - Each path and the login are set as code on one line, so a record's name
 *   can't break the layout.
 */
export function wordLeaveDraftComment(params: {
  /** Who asked, by login. @example "jjloneman" */
  login: string;

  /** What the run did, or why it did nothing. @example "…" */
  outcome: LeaveOutcome | string;
}): string {
  const { login, outcome } = params;
  const heading = `**OKF leave-draft for ${formatOwnText(login)}**`;

  if (typeof outcome === "string") {
    return `${heading}: refused. ${outcome}`;
  }

  const left =
    outcome.left.length === 0
      ? []
      : [
          "Left as drafts:",
          "",
          ...outcome.left.map((path) => `- ${formatOwnText(path)}`),
          "",
        ];

  return [
    heading,
    "",
    ...left,
    ...(outcome.notLeft.length === 0
      ? []
      : [
          "Not left as drafts:",
          "",
          ...outcome.notLeft.map(
            ({ path, reason }) => `- ${formatOwnText(path)} ${reason}.`
          ),
        ]),

    // The records' list ends in a blank line only when nothing was refused.
    ...(outcome.note === undefined
      ? []
      : [...(outcome.notLeft.length === 0 ? [] : [""]), outcome.note]),
  ].join("\n");
}
