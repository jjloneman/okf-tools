/*
 * Read the sign-off comment's lines for `okf sign-off`: find the comment the
 * OKF check keeps on the conversation, read its whole edit history, and
 * hand back each record's line with when it was shown, or why not.
 *
 * - A `/okf leave-draft` run reads the comment whole, with its REST ID, since
 *   it edits the comment as well as reading its lines.
 */

import type { GitHubClient } from "./github-client.ts";
import type { Outcome } from "./outcome.ts";

import {
  type ExistingComment,
  findSignOffComment,
} from "./sign-off-comment.ts";
import { type DraftAnchor, readAnchors } from "./sign-off-history.ts";

/** Why a pull request with no sign-off comment can't sign, as a sentence. */
export const NO_COMMENT =
  "There's no sign-off comment on this pull request, which lists what's waiting to be verified; turn on `review-comments` in the `okf-check.yml` call, or wait for the OKF check to run, then ask again.";

/** Read each record's line in the sign-off comment, or why it can't be. */
export async function loadAnchors(
  client: Pick<GitHubClient, "listPullComments" | "readCommentHistory">
): Promise<Outcome<Map<string, DraftAnchor>>> {
  const comment = await loadSignOffComment(client);

  return comment.isOk ? readAnchors(comment.value.history) : comment;
}

/**
 * Read the sign-off comment, with its REST ID and whole edit history, or
 * why it can't be read.
 */
export async function loadSignOffComment(
  client: Pick<GitHubClient, "listPullComments" | "readCommentHistory">
): Promise<Outcome<ExistingComment>> {
  const comments = await client.listPullComments();

  if (!comments.isOk) {
    return {
      isOk: false,
      reason: `Couldn't read the sign-off comment: ${comments.reason}`,
    };
  }

  const found = findSignOffComment(comments.value);

  if (found === undefined) {
    return { isOk: false, reason: NO_COMMENT };
  }

  const history = await client.readCommentHistory(found.nodeId);

  return history.isOk
    ? { isOk: true, value: { history: history.value, id: found.id } }
    : {
        isOk: false,
        reason: `Couldn't read the sign-off comment: ${history.reason}`,
      };
}
