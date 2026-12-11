/*
 * Read a tick of the sign-off comment's checkbox for `okf sign-off`: that
 * the edit which started the run was the sender's tick, when they made it,
 * and the comment's lines, all from one read of its edit history, so the
 * tick and the lines never come from two different histories.
 *
 * - The tick is found before the signer is judged, so the sender's edit
 *   that isn't a tick, or of another comment, ends quietly.
 *
 * - The job reads the history after installing okf, tens of seconds after
 *   the tick, which GitHub's history showed within seconds when probed on
 *   2026-12-11; a history that still doesn't show it is refused once the
 *   signer passes, saying to tick again, rather than waited for.
 */
import { DateTime } from "luxon";

import type { GitHubClient } from "./github-client.ts";
import type { Outcome } from "./outcome.ts";
import type { CheckboxAsk } from "./sign-off-checkbox-ask.ts";

import { loadSignOffComment } from "./sign-off-anchors.ts";
import { type DraftAnchor, findTick, readAnchors } from "./sign-off-history.ts";

/** What a run started by an edit of the sign-off comment found. */
export type TickRead =
  | {
      /**
       * The comment's lines, or why they can't be read.
       *
       * @example `{ isOk: true, value: new Map() }`
       */
      anchors: Outcome<Map<string, DraftAnchor>>;

      /**
       * When the person ticked the checkbox, by its revision, or why the
       * comment couldn't be read.
       *
       * @example `{ isOk: true, value: "2026-12-11T03:05:47Z" }`
       */
      askedAt: Outcome<string>;

      /** The comment read, or a failure to. @example "read" */
      kind: "read";
    }
  | {
      /** The edit isn't a tick to act on. @example "ignore" */
      kind: "ignore";

      /**
       * Why, as a sentence.
       *
       * @example "Nothing to do: jjloneman's edit doesn't tick the checkbox."
       */
      reason: string;
    }
  | {
      /** The history doesn't show the edit yet. @example "missing" */
      kind: "missing";
    };

/** Why a tick the history doesn't show yet can't sign, as a sentence. */
export const MISSING_TICK =
  "GitHub's edit history of the sign-off comment doesn't show your tick yet, so untick the checkbox and tick it again.";

/** Read the tick that started the run, and the comment's lines. */
export async function loadTick(params: {
  /** The tick the event names. @example `{ commentId: 9, … }` */
  ask: CheckboxAsk;

  /** The pull request's client. @example `createGitHubClient(target)` */
  client: Pick<GitHubClient, "listPullComments" | "readCommentHistory">;

  /** Who the event says edited the comment. @example "jjloneman" */
  login: string;
}): Promise<TickRead> {
  const { ask, client, login } = params;
  const comment = await loadSignOffComment(client);

  if (!comment.isOk) {
    return { anchors: comment, askedAt: comment, kind: "read" };
  }

  const { history, id } = comment.value;

  if (id !== ask.commentId) {
    return {
      kind: "ignore",
      reason:
        "Nothing to do: the edited comment isn't the sign-off comment the OKF check keeps now.",
    };
  }

  const askedAt = findTick({ comment: history, editedAt: ask.editedAt, login });

  if (askedAt !== undefined) {
    return {
      anchors: readAnchors(history),
      askedAt: { isOk: true, value: askedAt },
      kind: "read",
    };
  }

  const at = DateTime.fromISO(ask.editedAt);

  // Only the sender's own edit at that time shows the history caught up.
  return history.revisions.some(
    ({ editedAt, editor }) =>
      editor?.toLowerCase() === login.toLowerCase() &&
      DateTime.fromISO(editedAt ?? "").equals(at)
  )
    ? {
        kind: "ignore",
        reason: `Nothing to do: ${login}'s edit of the sign-off comment doesn't tick its checkbox and change nothing else.`,
      }
    : { kind: "missing" };
}
