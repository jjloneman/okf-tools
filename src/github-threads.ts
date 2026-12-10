/*
 * The review-thread calls of `github-client.ts`, over GitHub's GraphQL
 * API: reading every thread, replying in one, and resolving one.
 *
 * - GraphQL answers aren't typed, so `readThreadsPage` narrows each field
 *   it reads, and `review-plan.ts` reads each node.
 */
import type { Session } from "./github-client.ts";

import { readArray, readPath } from "./json.ts";

/** A reply in a review thread. */
export type ThreadReply = {
  /** The reply's text. @example "📝 Leaving this record as a draft…" */
  body: string;

  /** The thread's GraphQL node ID. @example "PRRT_kwDO…" */
  threadId: string;
};

/** One page of review threads. */
type ThreadsPage = {
  /** The next page's cursor, or `null` on the last. @example "Y3Vyc29y" */
  next: null | string;

  /** The page's thread nodes, unread. @example `[{ id: "PRRT_kwDO…" }]` */
  nodes: unknown[];
};

/** The mutation that replies in a review thread. */
const REPLY_MUTATION = /* GraphQL */ `
  mutation ($id: ID!, $body: String!) {
    addPullRequestReviewThreadReply(
      input: { pullRequestReviewThreadId: $id, body: $body }
    ) {
      comment {
        id
      }
    }
  }
`;

/** The mutation that resolves a review thread. */
const RESOLVE_MUTATION = /* GraphQL */ `
  mutation ($id: ID!) {
    resolveReviewThread(input: { threadId: $id }) {
      thread {
        id
      }
    }
  }
`;

/**
 * The query for a page of a pull request's review threads: each thread's
 * first comment, its last one's text, and its latest replies, which a
 * reply's sign-off reads its commands from.
 *
 * - `publishedAt` is when a reply showed, its review's submit time for one
 *   added to a pending review, whose `createdAt` is when it was drafted;
 *   `lastEditedAt` stays `null` through a submit, a reaction, a resolve and
 *   an outdating push, and only an edit sets it, as probed on 2026-12-10.
 *
 * - `viewerHasReacted` reads the token's own reactions, an installation
 *   token's included, as probed on 2026-12-10, so an app's sign-off sees
 *   which replies it already answered.
 */
const THREADS_QUERY = /* GraphQL */ `
  query ($owner: String!, $repo: String!, $number: Int!, $cursor: String) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $number) {
        reviewThreads(first: 100, after: $cursor) {
          pageInfo {
            endCursor
            hasNextPage
          }
          nodes {
            id
            isResolved
            path
            comments(first: 1) {
              nodes {
                author {
                  login
                }
                body
                createdAt
                databaseId
                editor {
                  login
                }
                lastEditedAt
              }
            }
            last: comments(last: 1) {
              nodes {
                body
              }
            }
            replies: comments(last: 50) {
              nodes {
                author {
                  login
                  ... on User {
                    databaseId
                  }
                }
                body
                databaseId
                lastEditedAt
                publishedAt
                reactionGroups {
                  viewerHasReacted
                }
                url
              }
            }
          }
        }
      }
    }
  }
`;

/** Read every review thread, a page at a time. */
export async function readReviewThreads(session: Session): Promise<unknown[]> {
  const nodes: unknown[] = [];
  let cursor: null | string = null;

  do {
    const page = await readThreadsPage({ cursor, session });

    nodes.push(...page.nodes);
    cursor = page.next;
  } while (cursor !== null);

  return nodes;
}

/** Reply in a review thread by its GraphQL node ID. */
export async function replyToThread(params: {
  /** The reply. @example `{ body: "📝 …", threadId: "PRRT_kwDO…" }` */
  reply: ThreadReply;

  /** The client and pull request. @example `{ octokit, target }` */
  session: Session;
}): Promise<void> {
  const { reply, session } = params;

  await session.octokit.graphql(REPLY_MUTATION, {
    body: reply.body,
    id: reply.threadId,
  });
}

/** Resolve a review thread by its GraphQL node ID. */
export async function resolveThread(params: {
  /** The client and pull request. @example `{ octokit, target }` */
  session: Session;

  /** The thread's node ID. @example "PRRT_kwDO…" */
  threadId: string;
}): Promise<void> {
  const { session, threadId } = params;

  await session.octokit.graphql(RESOLVE_MUTATION, { id: threadId });
}

/**
 * Read one page of review threads, and the cursor of the next, if any.
 *
 * - An answer without the threads, such as a pull request that isn't
 *   there, would read as none and post every draft again, so it throws.
 */
async function readThreadsPage(params: {
  /** Where the page starts, or `null` for the first. @example "Y3Vyc29y" */
  cursor: null | string;

  /** The client and pull request. @example `{ octokit, target }` */
  session: Session;
}): Promise<ThreadsPage> {
  const { cursor, session } = params;
  const { number, owner, repo } = session.target;
  const answer = await session.octokit.graphql<unknown>(THREADS_QUERY, {
    cursor,
    number,
    owner,
    repo,
  });
  const page = readPath({
    keys: ["repository", "pullRequest", "reviewThreads"],
    value: answer,
  });
  const nodes = readPath({ keys: ["nodes"], value: page });

  if (!Array.isArray(nodes)) {
    throw new TypeError(
      "GitHub answered without the pull request's review threads"
    );
  }

  const endCursor = readPath({ keys: ["pageInfo", "endCursor"], value: page });
  const hasNextPage = readPath({
    keys: ["pageInfo", "hasNextPage"],
    value: page,
  });

  return {
    next:
      hasNextPage === true && typeof endCursor === "string" ? endCursor : null,
    nodes: readArray(nodes),
  };
}
