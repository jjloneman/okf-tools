/*
 * The calls on a pull request's conversation that `okf review-comments` and
 * `okf sign-off` make, over the client's session: a comment, the list of
 * them, an edit, and a reaction to one, or to a reply in a review thread.
 */
import type { Session } from "./github-client.ts";

/** A reaction to a comment, in GitHub's words. */
export type CommentReaction = {
  /** The comment's REST ID. @example 2_400_000_001 */
  commentId: number;

  /** The reaction: thumbs up or thumbs down. @example "+1" */
  content: "-1" | "+1";

  /**
   * Where the comment is: the conversation, or a review thread, whose
   * comments GitHub serves at another route.
   *
   * @example "conversation"
   */
  where: "conversation" | "thread";
};

/** A comment on the pull request's conversation, as GitHub lists it. */
export type PullComment = {
  /** Its text, or `""` when GitHub sent none. @example "Refused: …" */
  body: string;

  /** Its REST ID. @example 2_400_000_001 */
  id: number;

  /**
   * Who posted it, or `undefined` for a deleted account.
   *
   * @example "github-actions[bot]"
   */
  login: string | undefined;
};

/** The page size GitHub's lists take at most. */
const PAGE_SIZE = 100;

/** React to a comment on the pull request's conversation or in a thread. */
export async function createCommentReaction(params: {
  /** The reaction. @example `{ commentId: 7, content: "+1", … }` */
  reaction: CommentReaction;

  /** The client and pull request. @example `{ octokit, target }` */
  session: Session;
}): Promise<void> {
  const { reaction, session } = params;
  const { owner, repo } = session.target;
  const fields = {
    comment_id: reaction.commentId,
    content: reaction.content,
    owner,
    repo,
  };

  await (reaction.where === "thread"
    ? session.octokit.request(
        "POST /repos/{owner}/{repo}/pulls/comments/{comment_id}/reactions",
        fields
      )
    : session.octokit.request(
        "POST /repos/{owner}/{repo}/issues/comments/{comment_id}/reactions",
        fields
      ));
}

/** Post a comment on the pull request's conversation. */
export async function createPullComment(params: {
  /** The comment's text. @example "Refused: …" */
  body: string;

  /** The client and pull request. @example `{ octokit, target }` */
  session: Session;
}): Promise<void> {
  const { body, session } = params;
  const { number, owner, repo } = session.target;

  await session.octokit.request(
    "POST /repos/{owner}/{repo}/issues/{issue_number}/comments",
    { body, issue_number: number, owner, repo }
  );
}

/**
 * List every comment on the pull request's conversation, oldest first, a
 * page at a time, since GitHub sends 30 a page unless asked for more.
 */
export async function listPullComments(
  session: Session
): Promise<PullComment[]> {
  const { number, owner, repo } = session.target;
  const comments: PullComment[] = [];

  for (let page = 1; ; page += 1) {
    const { data } = await session.octokit.request(
      "GET /repos/{owner}/{repo}/issues/{issue_number}/comments",
      { issue_number: number, owner, page, per_page: PAGE_SIZE, repo }
    );

    for (const { body, id, user } of data) {
      // Octokit types the ID as possibly a bigint; GitHub's are safe numbers.
      comments.push({ body: body ?? "", id: Number(id), login: user?.login });
    }

    if (data.length < PAGE_SIZE) {
      return comments;
    }
  }
}

/** Replace a comment's text on the pull request's conversation. */
export async function updatePullComment(params: {
  /** The comment's new text. @example "Draft records: …" */
  body: string;

  /** The comment's REST ID. @example 2_400_000_001 */
  commentId: number;

  /** The client and pull request. @example `{ octokit, target }` */
  session: Session;
}): Promise<void> {
  const { body, commentId, session } = params;
  const { owner, repo } = session.target;

  await session.octokit.request(
    "PATCH /repos/{owner}/{repo}/issues/comments/{comment_id}",
    { body, comment_id: commentId, owner, repo }
  );
}
