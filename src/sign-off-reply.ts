/*
 * The pure part of a reply's sign-off: which replies in a pull request's
 * review threads a relay run asks `okf sign-off` to answer, and the words
 * it refuses one with.
 *
 * - A relay run's event names the person and when the run was created,
 *   never the reply, so the replies are read from the threads, and only
 *   those GitHub's own fields vouch for count: the person's, never edited,
 *   shown at or before the run was created and no earlier than ten minutes
 *   before it, and not yet answered with the app's reaction.
 *
 * - Every such reply counts, so a run that a newer one of the same person's
 *   replaced, which answers nothing, loses no reply: the newer run answers
 *   it too, and a submitted review's several replies are answered together.
 *
 * - A reply asks for its own thread's record alone; one that names records
 *   is refused in the thread, so it never signs something its thread
 *   doesn't show.
 */
import { DateTime } from "luxon";

import { readArray, readPath } from "./json.ts";
import { wordLeaveDraftComment } from "./leave-draft-plan.ts";
import { readReviewThread, type ReviewThread } from "./review-plan.ts";
import { formatOwnText } from "./review-wording.ts";
import { wordSignOffComment } from "./sign-off-plan.ts";
import { type OkfCommand, readReplyCommand } from "./sign-off-request.ts";

/**
 * Why a reply's record wasn't done: a clause after the record's path, or a
 * sentence about the whole run.
 */
export type ReplyReason =
  | {
      /** Why the record wasn't done, as a clause. @example "changed after…" */
      clause: string;

      /** The record, from the repo root. @example "docs/a.md" */
      path: string;
    }
  | string;

/** A reply in a review thread that asks the run for its thread's record. */
export type ThreadAsk = {
  /**
   * When the reply showed, its review's submit time for one in a review, in
   * ISO 8601.
   *
   * @example "2026-12-10T19:47:26Z"
   */
  askedAt: string;

  /** What it asks for. @example "verify" */
  command: OkfCommand;

  /** The reply's REST ID, for the reaction. @example 4_878_087_279 */
  commentId: number;

  /** Whether it names records after the command. @example false */
  hasPaths: boolean;

  /** The thread it replies in. @example `{ path: "docs/a.md", … }` */
  thread: ReviewThread;

  /**
   * The reply's page, or `undefined` when GitHub didn't say.
   *
   * @example "https://github.com/acme/kb/pull/5#discussion_r4878087279"
   */
  url: string | undefined;
};

/**
 * How long before the relay run was created a reply may have shown and
 * still count: GitHub created the probed relay runs two and four seconds
 * after their replies showed, so ten minutes covers a queued run, while an
 * old reply no one answered stays out.
 */
const REPLY_WINDOW_MINUTES = 10;

/**
 * Pick the replies a relay run asks the run to answer, oldest first: each
 * reply by the person, in a thread an earlier run of okf-check started,
 * whose first line is a command.
 */
export function pickReplies(params: {
  /** The person's account ID, as GitHub names it. @example 42 */
  actorId: number;

  /** The review thread nodes, unread. @example `[{ id: "PRRT_kwDO…", … }]` */
  nodes: readonly unknown[];

  /** When the relay run was created. @example "2026-12-10T19:38:14Z" */
  runCreatedAt: string;
}): ThreadAsk[] {
  const { actorId, nodes, runCreatedAt } = params;
  const until = DateTime.fromISO(runCreatedAt);
  const since = until.minus({ minutes: REPLY_WINDOW_MINUTES });
  const asks: ThreadAsk[] = [];

  if (!until.isValid) {
    return asks;
  }

  for (const node of nodes) {
    const thread = readReviewThread(node);

    if (thread === undefined) {
      continue;
    }

    for (const reply of readArray(
      readPath({ keys: ["replies", "nodes"], value: node })
    )) {
      const ask = readAsk({ actorId, reply, since, thread, until });

      if (ask !== undefined) {
        asks.push(ask);
      }
    }
  }

  return asks.sort(
    (a, b) =>
      DateTime.fromISO(a.askedAt).toMillis() -
        DateTime.fromISO(b.askedAt).toMillis() || a.commentId - b.commentId
  );
}

/**
 * Word the reply that says why a thread's record wasn't done, in its own
 * thread, as the conversation's comment for the same command words it.
 */
export function wordReplyRefusal(params: {
  /** What the reply asked for. @example "verify" */
  command: OkfCommand;

  /** Who asked, by login. @example "jjloneman" */
  login: string;

  /**
   * Why, as a clause after the record's path, or as a sentence about the
   * whole run.
   *
   * @example `{ clause: "has no open draft review comment", path: "docs/a.md" }`
   */
  reason: ReplyReason;
}): string {
  const { command, login, reason } = params;
  const outcome =
    typeof reason === "string"
      ? reason
      : `${formatOwnText(reason.path)} ${reason.clause}.`;

  return command === "verify"
    ? wordSignOffComment({ login, outcome })
    : wordLeaveDraftComment({ login, outcome });
}

/** Read one reply as an ask, or nothing when it doesn't count. */
function readAsk(params: {
  /** The person's account ID. @example 42 */
  actorId: number;

  /** The reply's node, unread. @example `{ body: "/okf verify", … }` */
  reply: unknown;

  /** The earliest a reply may have shown. @example `DateTime.fromISO("…")` */
  since: DateTime;

  /** Its thread, read. @example `{ path: "docs/a.md", … }` */
  thread: ReviewThread;

  /** The latest a reply may have shown. @example `DateTime.fromISO("…")` */
  until: DateTime;
}): ThreadAsk | undefined {
  const { actorId, reply, since, thread, until } = params;
  const read = (keys: readonly string[]): unknown =>
    readPath({ keys, value: reply });
  const body = read(["body"]);
  const commentId = read(["databaseId"]);
  const publishedAt = read(["publishedAt"]);
  const url = read(["url"]);
  const shown = DateTime.fromISO(
    typeof publishedAt === "string" ? publishedAt : ""
  );
  const isAnswered = readArray(read(["reactionGroups"])).some(
    (group) => readPath({ keys: ["viewerHasReacted"], value: group }) === true
  );
  const found = typeof body === "string" ? readReplyCommand(body) : undefined;

  if (
    found === undefined ||
    typeof commentId !== "number" ||
    read(["author", "databaseId"]) !== actorId ||
    read(["lastEditedAt"]) !== null ||
    !shown.isValid ||
    shown < since ||
    shown > until ||
    isAnswered
  ) {
    return undefined;
  }

  return {
    askedAt: String(publishedAt),
    command: found.command,
    commentId,
    hasPaths: found.hasPaths,
    thread,
    url: typeof url === "string" ? url : undefined,
  };
}
