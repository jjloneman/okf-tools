/*
 * The pure part of `/okf leave-draft`: which records a person asked to
 * leave as drafts, which review threads that resolves, and the words it
 * posts.
 *
 * - A record is left only by the same test a sign-off signs by: an open
 *   draft thread whose marker names the record's blob at the head, posted
 *   or last edited before the person asked, so it never resolves a thread
 *   on text they couldn't have read.
 *
 * - Every such thread on the record is resolved, since `okf review-comments`
 *   keeps the first and `planSignOff` the last; resolving one would leave
 *   the other open.
 */
import { DateTime } from "luxon";

import type { ReviewThread } from "./review-plan.ts";

import {
  DRAFT_NOTE,
  formatOwnText,
  isBlockedComment,
} from "./review-wording.ts";
import {
  isLeftDraft,
  isOpenDraft,
  type Refusal,
  type RequestedPaths,
} from "./sign-off-plan.ts";

/** What a leave-draft run did, for its comment on the conversation. */
export type LeaveOutcome = {
  /** The records left as drafts, already left ones too. @example ["a.md"] */
  left: readonly string[];

  /**
   * A last line for what went wrong beyond the records, as a sentence.
   *
   * @example "The OKF drafts status couldn't be posted, …"
   */
  note?: string;

  /**
   * The records it didn't leave, refused or failed, and why.
   *
   * @example `[{ path: "docs/b.md", reason: "has no open draft review comment" }]`
   */
  notLeft: readonly Refusal[];
};

/** What `/okf leave-draft` leaves, and what it refuses. */
export type LeavePlan = {
  /**
   * The records asked for that are already left, their draft thread at the
   * head's blob resolved, so asking again does no harm.
   *
   * @example ["docs/c.md"]
   */
  already: readonly string[];

  /** The records to leave, sorted. @example `[{ path: "docs/a.md", … }]` */
  leave: readonly LeaveTarget[];

  /**
   * The records it won't leave, in the order asked for.
   *
   * @example `[{ path: "docs/b.md", reason: "has no open draft review comment" }]`
   */
  refused: readonly Refusal[];
};

/** A record to leave as a draft, and the threads that leaves. */
export type LeaveTarget = {
  /** The record, from the repo root. @example "docs/a.md" */
  path: string;

  /**
   * Its open draft threads at the head's blob, each with whether its last
   * comment already holds the note, as after a run whose resolve failed.
   *
   * @example `[{ id: "PRRT_kwDO…", isNoted: false }]`
   */
  threads: readonly {
    /** The thread's GraphQL node ID. @example "PRRT_kwDO…" */
    id: string;

    /** Whether its last comment holds the note already. @example false */
    isNoted: boolean;
  }[];
};

/** Why a record whose thread a repo blocks isn't left. */
const BLOCKED =
  "can't merge as a draft, since this repo blocks drafts with `okf.drafts: block`; sign it off instead";

/**
 * List the records a leave-draft run reads at the head: each named, or
 * each with an open or resolved draft thread for `all`.
 */
export function listLeaveCandidates(params: {
  /** The records asked for. @example "all" */
  requested: RequestedPaths;

  /** The pull request's review threads okf started. @example [] */
  threads: readonly ReviewThread[];
}): string[] {
  const { requested, threads } = params;

  const drafts = threads.filter(
    (thread) => isOpenDraft(thread) || isLeftDraft(thread)
  );

  return requested === "all"
    ? [...new Set(drafts.map(({ path }) => path))]
    : [...requested];
}

/**
 * Plan a leave-draft run: each record asked for is left when every open
 * draft thread on it names its blob at the head, was posted or last edited
 * before the person asked, and isn't the one-step kind `okf.drafts: block`
 * gives; it's refused otherwise.
 *
 * - `all` asks for every record with an open or resolved draft thread, and
 *   passes over one whose only thread names older text.
 *
 * - A record with no open thread, but a resolved one at the head's blob, is
 *   already left, so asking again does no harm, unless its thread says the
 *   repo blocks drafts.
 *
 * - A thread whose last comment is this run's note for the same person, as
 *   after a run that replied but couldn't resolve it, gets no second one.
 *
 * - A comment changed after the person asked shows text they never saw, so
 *   its record is refused; so is one changed in the same second, since
 *   GitHub's times stop at the second.
 */
export function planLeaveDraft(params: {
  /** When the person asked, in ISO 8601. @example "2026-11-30T20:00:00Z" */
  askedAt: string;

  /**
   * Each record's blob at the pull request's head.
   *
   * @example `new Map([["docs/a.md", "3b18e512"]])`
   */
  files: ReadonlyMap<string, string>;

  /** Who asked, by login, whom the note names. @example "jjloneman" */
  login: string;

  /** The records asked for. @example "all" */
  requested: RequestedPaths;

  /** How to ask again, as a clause. @example "post the command again" */
  retry: string;

  /** The pull request's review threads okf started. @example [] */
  threads: readonly ReviewThread[];

  /**
   * Why each record that couldn't be read at the head wasn't, as a clause.
   *
   * @example `new Map([["docs/a.md", "couldn't be read at the head: …"]])`
   */
  unread: ReadonlyMap<string, string>;
}): LeavePlan {
  const { askedAt, files, login, requested, retry, threads, unread } = params;
  const asked = DateTime.fromISO(askedAt);
  const note = wordNote(login);
  const already: string[] = [];
  const leave: LeaveTarget[] = [];
  const refused: Refusal[] = [];

  for (const path of listLeaveCandidates({ requested, threads })) {
    const blob = files.get(path);
    const own = threads.filter((thread) => thread.path === path);
    const open = own.filter(isOpenDraft);
    const left = own.filter(
      (thread) => isLeftDraft(thread) && thread.blob === blob
    );
    const current = open.filter((thread) => thread.blob === blob);
    const unreadReason = unread.get(path);

    if (open.length === 0) {
      if (left.some(({ commentBody }) => isBlockedComment(commentBody))) {
        refused.push({ path, reason: BLOCKED });
      } else if (left.length > 0) {
        already.push(path);
      } else if (requested !== "all") {
        refused.push({ path, reason: "has no open draft review comment" });
      }
    } else if (unreadReason !== undefined) {
      refused.push({ path, reason: unreadReason });
    } else if (blob === undefined) {
      refused.push({
        path,
        reason:
          "isn't at the pull request's head any more, so there's nothing to leave",
      });
    } else if (current.length < open.length) {
      refused.push({
        path,
        reason:
          "changed after its review comment was posted; try again once the OKF check on the latest commit has run",
      });
    } else if (
      current.some(({ commentBody }) => isBlockedComment(commentBody))
    ) {
      refused.push({ path, reason: BLOCKED });
    } else if (
      current.some(({ changedAt }) => !isBefore({ asked, changedAt }))
    ) {
      refused.push({
        path,
        reason: `has a review comment posted or edited after you asked, so read it, then ${retry}`,
      });
    } else {
      leave.push({
        path,
        threads: current.map(({ id, lastBody }) => ({
          id,
          isNoted: lastBody?.startsWith(note) ?? false,
        })),
      });
    }
  }

  return {
    already,
    leave: leave.sort((a, b) => a.path.localeCompare(b.path)),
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

/**
 * Word the reply a leave-draft run posts in each thread before resolving
 * it: the note, who asked, and where.
 *
 * - The login is set as code, so it mentions no one.
 */
export function wordLeaveDraftReply(params: {
  /** Who asked, by login. @example "jjloneman" */
  login: string;

  /**
   * The command's comment, or `undefined` when the event didn't give it.
   *
   * @example "https://github.com/acme/kb/pull/5#issuecomment-9"
   */
  url: string | undefined;
}): string {
  const { login, url } = params;
  const where =
    url === undefined ? "on the conversation" : `in [this comment](${url})`;

  return [
    `${wordNote(login)} ${where}.`,
    "",
    "The list of drafts on the conversation, if there is one, shows it after the next CI run.",
  ].join("\n");
}

/**
 * Whether a comment was last posted or edited before the person asked,
 * both read as times; the same second counts as after.
 */
function isBefore(params: {
  /** When they asked. @example `DateTime.fromISO("2026-11-30T20:00:00Z")` */
  asked: DateTime;

  /** When the comment changed. @example "2026-11-30T10:00:00Z" */
  changedAt: string | undefined;
}): boolean {
  const { asked, changedAt } = params;
  const changed = DateTime.fromISO(changedAt ?? "");

  return changed.isValid && asked.isValid && changed < asked;
}

/**
 * Word how a run's reply opens, naming who asked, which a retry looks for
 * so it posts no second one.
 */
function wordNote(login: string): string {
  return `${DRAFT_NOTE}, as ${formatOwnText(login)} asked`;
}
