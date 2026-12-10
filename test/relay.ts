/*
 * A relay run's event, the replies its run reads from the review threads,
 * and the route of a reaction to one, for `okf sign-off`'s tests of thread
 * replies, imported as `#test/relay`, beside `#test/sign-off`.
 */

/** When the fake relay run was created, a few seconds after its reply. */
export const RELAY_CREATED_AT = "2026-11-30T12:00:04Z";

/** When a fake reply showed, by default. */
export const REPLY_AT = "2026-11-30T12:00:00Z";

/** A reaction to a reply in a thread, naming the reply's ID. */
const REPLY_REACTION =
  /^POST \/repos\/acme\/kb\/pulls\/comments\/(?<id>\d+)\/reactions$/u;

/** The reply a route reacts to, by its ID, or nothing for another route. */
export function readReplyReactionId(route: string): string | undefined {
  return REPLY_REACTION.exec(route)?.groups?.id;
}

/**
 * A `workflow_run` event for a relay run that succeeded, for a review
 * comment on pull request 5 by the signer `jj`, over the run's fields.
 */
export function relayEvent(
  overrides: Readonly<Record<string, unknown>> = {}
): unknown {
  return {
    action: "completed",
    repository: { default_branch: "main", full_name: "acme/kb" },
    workflow_run: {
      actor: { id: 42, login: "jj", type: "User" },
      conclusion: "success",
      created_at: RELAY_CREATED_AT,
      event: "pull_request_review_comment",
      head_repository: { full_name: "acme/kb" },
      pull_requests: [{ number: 5 }],
      run_attempt: 1,
      triggering_actor: { id: 42 },
      ...overrides,
    },
  };
}

/** A reply in a review thread, as the threads query reads it. */
export function replyNode(params: {
  /** Its author's account ID, or `null` for a bot, which has none. @example 42 */
  authorId?: null | number;

  /** Its text. @example "/okf verify" */
  body: string;

  /** Its REST ID. @example 101 */
  databaseId?: unknown;

  /** Whether the app already reacted to it. @example false */
  hasReacted?: boolean;

  /** When it was last edited, if ever. @example null */
  lastEditedAt?: null | string;

  /** When it showed. @example "2026-11-30T12:00:00Z" */
  publishedAt?: unknown;
}): unknown {
  const {
    authorId = 42,
    body,
    databaseId = 101,
    hasReacted = false,
    lastEditedAt = null,
    publishedAt = REPLY_AT,
  } = params;

  return {
    author:
      authorId === null
        ? { login: "github-actions" }
        : { databaseId: authorId, login: "jj" },
    body,
    databaseId,
    lastEditedAt,
    publishedAt,
    reactionGroups: [{ viewerHasReacted: hasReacted }],
    url: `https://github.com/acme/kb/pull/5#discussion_r${String(databaseId)}`,
  };
}

/** The route of a reaction to a reply in a thread, by its ID. */
export function replyReactionRoute(commentId: number): string {
  return `POST /repos/acme/kb/pulls/comments/${String(commentId)}/reactions`;
}
