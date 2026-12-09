/*
 * The calls on a pull request's conversation that `okf review-comments` and
 * `okf sign-off` make, over the client's session: a comment, and a reaction
 * to one.
 */
import type { Session } from "./github-client.ts";

/** A reaction to a comment, in GitHub's words. */
export type CommentReaction = {
  /** The comment's REST ID. @example 2_400_000_001 */
  commentId: number;

  /** The reaction: thumbs up or thumbs down. @example "+1" */
  content: "-1" | "+1";
};

/** React to a comment on the pull request's conversation. */
export async function createCommentReaction(params: {
  /** The reaction. @example `{ commentId: 7, content: "+1" }` */
  reaction: CommentReaction;

  /** The client and pull request. @example `{ octokit, target }` */
  session: Session;
}): Promise<void> {
  const { reaction, session } = params;
  const { owner, repo } = session.target;

  await session.octokit.request(
    "POST /repos/{owner}/{repo}/issues/comments/{comment_id}/reactions",
    { comment_id: reaction.commentId, content: reaction.content, owner, repo }
  );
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
