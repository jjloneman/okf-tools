/*
 * The GitHub calls `okf review-comments` and `okf sign-off` make, over
 * `@octokit/core`; `github-contents.ts` holds the file reads and the
 * commit, `github-objects.ts` the object IDs at a commit,
 * `github-files.ts` the changed files, `github-comments.ts` the
 * conversation's comments and reaction, and `github-threads.ts` the review
 * threads.
 *
 * - Every call returns an `Outcome`: Octokit throws on an error status or
 *   a GraphQL error, and each throw becomes a reason.
 *
 * - REST answers are typed by Octokit from the endpoint; GraphQL answers
 *   aren't, so each reader narrows each field it reads.
 */
import { Octokit } from "@octokit/core";

import type { Outcome } from "./outcome.ts";
import type { CommentHistory } from "./sign-off-history.ts";

import {
  type CommentReaction,
  createCommentReaction,
  createPullComment,
  listPullComments,
  type PullComment,
  readCommentHistory,
  updatePullComment,
} from "./github-comments.ts";
import {
  type BranchCommit,
  createBranchCommit,
  readBranchCommit,
  readRepoFile,
  type RepoFile,
} from "./github-contents.ts";
import { type ChangedFiles, listChangedFiles } from "./github-files.ts";
import { readObjectIds } from "./github-objects.ts";
import {
  readReviewThreads,
  replyToThread,
  resolveThread,
  type ThreadReply,
} from "./github-threads.ts";
import { readArray, readPath } from "./json.ts";
import { describeError } from "./output.ts";

/** A commit status to post. */
export type CommitStatus = {
  /** The status's name, which a ruleset requires. @example "OKF drafts" */
  context: string;

  /**
   * What it says, under GitHub's 140-character cap.
   *
   * @example "2 drafts wait for a sign-off or /okf leave-draft."
   */
  description: string;

  /** The commit it's on. @example "e8da3644c0b1e8da3644c0b1e8da3644c0b1e8da" */
  sha: string;

  /** GitHub's state for it. @example "failure" */
  state: "error" | "failure" | "success";

  /**
   * The page it links to, or `undefined` for none.
   *
   * @example "https://github.com/o/r/pull/1#issuecomment-9"
   */
  targetUrl: string | undefined;
};

/** The `fetch` the client calls GitHub with, injected so tests can answer. */
export type Fetch = typeof globalThis.fetch;

/** The calls `okf review-comments` and `okf sign-off` make on one pull request. */
export type GitHubClient = {
  /**
   * React to a comment on the conversation, or to a reply in a thread.
   *
   * @example `client.createCommentReaction({ commentId: 7, content: "+1", … })`
   */
  createCommentReaction: (reaction: CommentReaction) => Promise<Outcome<void>>;

  /**
   * Commit whole files to a branch, only while it's at `expectedHeadOid`.
   *
   * @returns the new commit's ID.
   * @example `client.createCommit({ branch: "topic", … })`
   */
  createCommit: (commit: BranchCommit) => Promise<Outcome<string>>;

  /**
   * Post a commit status on a commit, such as the pull request's head.
   *
   * @example `client.createCommitStatus({ context: "OKF drafts", … })`
   */
  createCommitStatus: (status: CommitStatus) => Promise<Outcome<void>>;

  /**
   * Post a file-level review comment on the pull request's head.
   *
   * @example `client.createFileComment({ body: "…", path: "docs/a.md" })`
   */
  createFileComment: (comment: NewComment) => Promise<Outcome<void>>;

  /**
   * Post a comment on the pull request's conversation.
   *
   * @example `client.createPullComment("Refused: …")`
   */
  createPullComment: (body: string) => Promise<Outcome<void>>;

  /** List the changed files' blobs. @example `client.listFiles()` */
  listFiles: () => Promise<Outcome<ChangedFiles>>;

  /** List the conversation's comments. @example `client.listPullComments()` */
  listPullComments: () => Promise<Outcome<PullComment[]>>;

  /**
   * Read the commit a branch is at now, matched exactly.
   *
   * @example `client.readBranchCommit("main")`
   */
  readBranchCommit: (branch: string) => Promise<Outcome<string>>;

  /**
   * Read a conversation comment and its whole edit history, by node ID.
   *
   * @example `client.readCommentHistory("IC_kwDOQ")`
   */
  readCommentHistory: (nodeId: string) => Promise<Outcome<CommentHistory>>;

  /**
   * Read a file at a commit or full ref, or `undefined` when nothing is at
   * the path there.
   *
   * @example `client.readFile({ path: "package.json", ref: "refs/heads/main" })`
   */
  readFile: (file: FileAt) => Promise<Outcome<RepoFile | undefined>>;

  /**
   * Read the ID of the git object each revision expression names, such as
   * `<commit>:<path>`, or `undefined` for one GitHub doesn't have.
   *
   * @example `client.readObjectIds(["e8da3644…:src/a.ts"])`
   */
  readObjectIds: (
    expressions: readonly string[]
  ) => Promise<Outcome<Map<string, string | undefined>>>;

  /**
   * Read a user's access to the repo: `admin`, `write`, `read` or `none`,
   * with `maintain` read as `write` and `triage` as `read`.
   *
   * @example `client.readPermission("jjloneman")`
   */
  readPermission: (login: string) => Promise<Outcome<string>>;

  /**
   * Read the pull request's head: its commit, its branch, the repo the
   * branch is in, and whether the pull request is open.
   *
   * @example `client.readPullHead()`
   */
  readPullHead: () => Promise<Outcome<PullHead>>;

  /**
   * Read every review thread's first comment and its last one's text, a
   * page at a time.
   *
   * @example `client.readReviewThreads()`
   */
  readReviewThreads: () => Promise<Outcome<unknown[]>>;

  /**
   * Read when a workflow run was created, by its ID.
   *
   * @example `client.readRunCreatedAt(7)`
   */
  readRunCreatedAt: (runId: number) => Promise<Outcome<string>>;

  /**
   * Reply in a review thread by its GraphQL node ID.
   *
   * @example `client.replyToThread({ body: "📝 …", threadId: "PRRT_kwDO…" })`
   */
  replyToThread: (reply: ThreadReply) => Promise<Outcome<void>>;

  /**
   * Resolve a review thread by its GraphQL node ID.
   *
   * @example `client.resolveThread("PRRT_kwDO…")`
   */
  resolveThread: (threadId: string) => Promise<Outcome<void>>;

  /**
   * Replace a review comment's text.
   *
   * @example `client.updateComment({ body: "…", commentId: 7 })`
   */
  updateComment: (edit: CommentEdit) => Promise<Outcome<void>>;

  /**
   * Replace a conversation comment's text.
   *
   * @example `client.updatePullComment({ body: "…", commentId: 7 })`
   */
  updatePullComment: (edit: CommentEdit) => Promise<Outcome<void>>;
};

/** Which pull request the client works on, and how it reaches GitHub. */
export type GitHubTarget = {
  /** The REST API's root. @example "https://api.github.com" */
  apiUrl: string;

  /** The head commit a new comment is made on. @example "4c2a9f0e8b1d" */
  commitId: string;

  /** The `fetch` to call. @example `globalThis.fetch` */
  fetch: Fetch;

  /** The pull request's number. @example 147 */
  number: number;

  /** The repo's owner. @example "jjloneman" */
  owner: string;

  /** The repo's name. @example "okf-tools" */
  repo: string;

  /** The job's token. @example "ghs_…" */
  token: string;
};

/** A pull request's head. */
export type PullHead = {
  /** The branch, without `refs/heads/`. @example "feature/gh-57-sign-off" */
  branch: string;

  /** Whether the pull request is open. @example true */
  isOpen: boolean;

  /**
   * The branch's repo, as `owner/name`, or `undefined` once it's deleted.
   *
   * @example "jjloneman/okf-tools"
   */
  repo: string | undefined;

  /** The head commit. @example "4c2a9f0e8b1d" */
  sha: string;
};

/** What every call needs: the client, and the pull request it's on. */
export type Session = {
  /** The Octokit client, holding the token. @example `new Octokit(…)` */
  octokit: Octokit;

  /** The pull request. @example `{ number: 147, owner: "jjloneman", … }` */
  target: GitHubTarget;
};

/** A comment's new text. */
type CommentEdit = {
  /** The comment's new text. @example "**📝 `T001` draft** · info" */
  body: string;

  /** The comment's REST ID. @example 7 */
  commentId: number;
};

/** A file's path, and the commit or full ref to read it at. */
type FileAt = {
  /** The path, from the repo root. @example "docs/a.md" */
  path: string;

  /** The commit or full ref. @example "refs/heads/main" */
  ref: string;
};

/** A new comment on one file. */
type NewComment = {
  /** The comment's text. @example "**📝 `T001` draft** · info" */
  body: string;

  /** The file it's on, from the repo root. @example "docs/a.md" */
  path: string;
};

/** Build the client for one pull request. */
export function createGitHubClient(target: GitHubTarget): GitHubClient {
  const { apiUrl, fetch, token } = target;
  const session: Session = {
    octokit: new Octokit({ auth: token, baseUrl: apiUrl, request: { fetch } }),
    target,
  };

  return {
    createCommentReaction: (reaction) =>
      attempt(() => createCommentReaction({ reaction, session })),
    createCommit: (commit) =>
      attempt(() => createBranchCommit({ commit, session })),
    createCommitStatus: (status) =>
      attempt(() => createCommitStatus({ session, status })),
    createFileComment: (comment) =>
      attempt(() => createFileComment({ comment, session })),
    createPullComment: (body) =>
      attempt(() => createPullComment({ body, session })),
    listFiles: () => attempt(() => listChangedFiles(session)),
    listPullComments: () => attempt(() => listPullComments(session)),
    readBranchCommit: (branch) =>
      attempt(() => readBranchCommit({ branch, session })),
    readCommentHistory: (nodeId) =>
      attempt(() => readCommentHistory({ nodeId, session })),
    readFile: ({ path, ref }) =>
      attempt(() => readRepoFile({ path, ref, session })),
    readObjectIds: (expressions) =>
      attempt(() => readObjectIds({ expressions, session })),
    readPermission: (login) =>
      attempt(() => readPermission({ login, session })),
    readPullHead: () => attempt(() => readPullHead(session)),
    readReviewThreads: () => attempt(() => readReviewThreads(session)),
    readRunCreatedAt: (runId) =>
      attempt(() => readRunCreatedAt({ runId, session })),
    replyToThread: (reply) => attempt(() => replyToThread({ reply, session })),
    resolveThread: (threadId) =>
      attempt(() => resolveThread({ session, threadId })),
    updateComment: (edit) => attempt(() => updateComment({ edit, session })),
    updatePullComment: ({ body, commentId }) =>
      attempt(() => updatePullComment({ body, commentId, session })),
  };
}

/** Run a call, turning whatever it throws into a reason. */
async function attempt<T>(call: () => Promise<T>): Promise<Outcome<T>> {
  try {
    return { isOk: true, value: await call() };
  } catch (error) {
    return { isOk: false, reason: describeGitHubError(error) };
  }
}

/** Post a commit status, on the commit it names. */
async function createCommitStatus(params: {
  /** The client and pull request. @example `{ octokit, target }` */
  session: Session;

  /** The status. @example `{ context: "OKF drafts", state: "success", … }` */
  status: CommitStatus;
}): Promise<void> {
  const { session, status } = params;
  const { owner, repo } = session.target;

  await session.octokit.request("POST /repos/{owner}/{repo}/statuses/{sha}", {
    context: status.context,
    description: status.description,
    owner,
    repo,
    sha: status.sha,
    state: status.state,
    ...(status.targetUrl === undefined ? {} : { target_url: status.targetUrl }),
  });
}

/** Post a file-level comment on the pull request's head. */
async function createFileComment(params: {
  /** The comment to post. @example `{ body: "…", path: "docs/a.md" }` */
  comment: NewComment;

  /** The client and pull request. @example `{ octokit, target }` */
  session: Session;
}): Promise<void> {
  const { comment, session } = params;
  const { commitId, number, owner, repo } = session.target;

  await session.octokit.request(
    "POST /repos/{owner}/{repo}/pulls/{pull_number}/comments",
    {
      body: comment.body,
      commit_id: commitId,
      owner,
      path: comment.path,
      pull_number: number,
      repo,
      subject_type: "file",
    }
  );
}

/**
 * Say why a GitHub call failed, from the fields Octokit's errors carry.
 *
 * - A GraphQL error lists GitHub's messages, after whether a query or a
 *   mutation failed.
 *
 * - A REST error names the request and its status, and GitHub's message
 *   when the body is JSON; one with no answer at all, as a network failure
 *   throws, names the request and why.
 */
function describeGitHubError(error: unknown): string {
  const errors = readPath({ keys: ["errors"], value: error });

  if (Array.isArray(errors)) {
    return describeGraphqlError({ error, errors: readArray(errors) });
  }

  const method = readPath({ keys: ["request", "method"], value: error });
  const url = readPath({ keys: ["request", "url"], value: error });

  if (typeof method !== "string" || typeof url !== "string") {
    return describeError(error);
  }

  if (readPath({ keys: ["response"], value: error }) === undefined) {
    return `${method} ${url} failed: ${describeError(error)}`;
  }

  const message = readPath({
    keys: ["response", "data", "message"],
    value: error,
  });
  const status = String(readPath({ keys: ["status"], value: error }));
  const detail = typeof message === "string" ? `: ${message}` : "";

  return `${method} ${url} answered ${status}${detail}`;
}

/**
 * Say why a GraphQL call failed: a query or a mutation, by the request's
 * first word, then each of GitHub's messages.
 */
function describeGraphqlError(params: {
  /** Octokit's error, which keeps the request. @example `new Error("…")` */
  error: unknown;

  /** GitHub's errors. @example `[{ message: "Resource not accessible" }]` */
  errors: readonly unknown[];
}): string {
  const { error, errors } = params;
  const messages = errors.map((item) => {
    const message = readPath({ keys: ["message"], value: item });

    return typeof message === "string" ? message : "an unknown error";
  });
  const query = readPath({ keys: ["request", "query"], value: error });
  const isMutation =
    typeof query === "string" && query.trimStart().startsWith("mutation");
  const kind = isMutation ? "mutation" : "query";

  return `GraphQL ${kind} failed: ${messages.join("; ")}`;
}

/** Read a user's access to the repo, as GitHub's legacy base roles. */
async function readPermission(params: {
  /** The user's login. @example "jjloneman" */
  login: string;

  /** The client and pull request. @example `{ octokit, target }` */
  session: Session;
}): Promise<string> {
  const { login, session } = params;
  const { owner, repo } = session.target;
  const { data } = await session.octokit.request(
    "GET /repos/{owner}/{repo}/collaborators/{username}/permission",
    { owner, repo, username: login }
  );

  return data.permission;
}

/** Read the pull request's head, and whether it's open, now. */
async function readPullHead(session: Session): Promise<PullHead> {
  const { number, owner, repo } = session.target;
  const { data } = await session.octokit.request(
    "GET /repos/{owner}/{repo}/pulls/{pull_number}",
    { owner, pull_number: number, repo }
  );

  // GitHub answers `null` for a deleted head repo, though Octokit's type
  // doesn't allow it.
  const headRepo = readPath({
    keys: ["head", "repo", "full_name"],
    value: data,
  });

  return {
    branch: data.head.ref,
    isOpen: data.state === "open",
    repo: typeof headRepo === "string" ? headRepo : undefined,
    sha: data.head.sha,
  };
}

/** Read when a workflow run was created. */
async function readRunCreatedAt(params: {
  /** The run's ID. @example 7 */
  runId: number;

  /** The client and pull request. @example `{ octokit, target }` */
  session: Session;
}): Promise<string> {
  const { runId, session } = params;
  const { owner, repo } = session.target;
  const { data } = await session.octokit.request(
    "GET /repos/{owner}/{repo}/actions/runs/{run_id}",
    { owner, repo, run_id: runId }
  );

  return data.created_at;
}

/** Replace a review comment's text. */
async function updateComment(params: {
  /** The comment and its new text. @example `{ body: "…", commentId: 7 }` */
  edit: CommentEdit;

  /** The client and pull request. @example `{ octokit, target }` */
  session: Session;
}): Promise<void> {
  const { edit, session } = params;
  const { owner, repo } = session.target;

  await session.octokit.request(
    "PATCH /repos/{owner}/{repo}/pulls/comments/{comment_id}",
    { body: edit.body, comment_id: edit.commentId, owner, repo }
  );
}
