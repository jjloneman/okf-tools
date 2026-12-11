/*
 * The calls on a pull request's conversation that `okf review-comments` and
 * `okf sign-off` make, over the client's session: a comment, the list of
 * them, an edit, a comment's edit history, and a reaction to one, or to a
 * reply in a review thread.
 */
import type { Session } from "./github-client.ts";
import type { CommentHistory, CommentRevision } from "./sign-off-history.ts";

import { readArray, readPath } from "./json.ts";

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

  /** Its GraphQL node ID. @example "IC_kwDOQ" */
  nodeId: string;
};

/** One page of a comment's edit history. */
type HistoryPage = {
  /** The comment, but for its revisions. @example `{ body: "…", … }` */
  comment: Omit<CommentHistory, "revisions">;

  /** The next page's cursor, or `null` on the last. @example "Y3Vyc29y" */
  next: null | string;

  /** The page's revisions, newest first. @example `[{ body: "…", … }]` */
  revisions: CommentRevision[];
};

/**
 * The query for a comment's text and a page of its edit history, newest
 * first, each revision's `diff` holding that revision's whole text, as
 * probed on 2026-12-10.
 */
const HISTORY_QUERY = /* GraphQL */ `
  query CommentHistory($id: ID!, $cursor: String) {
    node(id: $id) {
      ... on IssueComment {
        author {
          login
        }
        body
        createdAt
        userContentEdits(first: 100, after: $cursor) {
          pageInfo {
            endCursor
            hasNextPage
          }
          nodes {
            diff
            editedAt
            editor {
              login
            }
          }
        }
      }
    }
  }
`;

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

    for (const { body, id, node_id: nodeId, user } of data) {
      // Octokit types the ID as possibly a bigint; GitHub's are safe numbers.
      comments.push({
        body: body ?? "",
        id: Number(id),
        login: user?.login,
        nodeId,
      });
    }

    if (data.length < PAGE_SIZE) {
      return comments;
    }
  }
}

/**
 * Read a comment on the conversation and its whole edit history, by its
 * node ID, a page at a time.
 */
export async function readCommentHistory(params: {
  /** The comment's node ID. @example "IC_kwDOQ" */
  nodeId: string;

  /** The client and pull request. @example `{ octokit, target }` */
  session: Session;
}): Promise<CommentHistory> {
  const revisions: CommentRevision[] = [];
  let cursor: null | string = null;
  let page: HistoryPage;

  do {
    page = await readHistoryPage({ ...params, cursor });
    revisions.push(...page.revisions);
    cursor = page.next;
  } while (cursor !== null);

  return { ...page.comment, revisions };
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

/**
 * Read one page of a comment's edit history, and the cursor of the next.
 *
 * - An answer without the comment's text or its history would read as a
 *   comment no one edited, so it throws.
 */
async function readHistoryPage(params: {
  /** Where the page starts, or `null` for the first. @example "Y3Vyc29y" */
  cursor: null | string;

  /** The comment's node ID. @example "IC_kwDOQ" */
  nodeId: string;

  /** The client and pull request. @example `{ octokit, target }` */
  session: Session;
}): Promise<HistoryPage> {
  const { cursor, nodeId, session } = params;
  const answer = await session.octokit.graphql<unknown>(HISTORY_QUERY, {
    cursor,
    id: nodeId,
  });
  const node = readPath({ keys: ["node"], value: answer });
  const body = readPath({ keys: ["body"], value: node });
  const edits = readPath({ keys: ["userContentEdits"], value: node });
  const nodes = readPath({ keys: ["nodes"], value: edits });

  const endCursor = readPath({ keys: ["pageInfo", "endCursor"], value: edits });
  const hasNextPage = readPath({
    keys: ["pageInfo", "hasNextPage"],
    value: edits,
  });

  // A page that says more follow but can't say where would end the read
  // early, and an older edit by someone else would go unseen.
  if (
    typeof body !== "string" ||
    !Array.isArray(nodes) ||
    (hasNextPage === true && typeof endCursor !== "string")
  ) {
    throw new TypeError(
      "GitHub answered without the sign-off comment's edit history"
    );
  }

  return {
    comment: {
      author: readString(readPath({ keys: ["author", "login"], value: node })),
      body,
      createdAt: readString(readPath({ keys: ["createdAt"], value: node })),
    },
    next:
      typeof endCursor === "string" && hasNextPage === true ? endCursor : null,
    revisions: readArray(nodes).map((revision) => ({
      body: readString(readPath({ keys: ["diff"], value: revision })),
      editedAt: readString(readPath({ keys: ["editedAt"], value: revision })),
      editor: readString(
        readPath({ keys: ["editor", "login"], value: revision })
      ),
    })),
  };
}

/** A value when it's a string, or `undefined`. */
function readString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}
