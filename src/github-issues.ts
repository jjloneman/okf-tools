/*
 * The GitHub calls `okf dashboard` makes to keep its issue, over
 * `@octokit/core`: the issues the workflow's token opened, an issue's edit
 * history, a new issue, and an edit of one.
 *
 * - Every call returns an `Outcome`, as `github-client.ts`'s do, whose
 *   `attempt` words each failure.
 *
 * - An issue's text and its state change in one request, so no reader sees
 *   a closed list still holding rows.
 */

import { Octokit } from "@octokit/core";

import type { Outcome } from "./outcome.ts";
import type { CommentHistory } from "./sign-off-history.ts";

import { attempt, type GitHubTarget, type Session } from "./github-client.ts";
import { readCommentHistory } from "./github-comments.ts";

/** An issue the workflow's token opened, as GitHub lists it. */
export type BotIssue = {
  /** Its text, or `""` when it has none. @example "## 📝 3 records…" */
  body: string;

  /** Whether it's open. @example true */
  isOpen: boolean;

  /** Its GraphQL node ID. @example "I_kwDOQ" */
  nodeId: string;

  /** Its number. @example 481 */
  number: number;

  /** Its title. @example "📝 OKF records to verify" */
  title: string;

  /** Its page. @example "https://github.com/jjloneman/okf-tools/issues/481" */
  url: string;
};

/** A change to an issue's text and state, made in one request. */
export type IssueEdit = {
  /** Its new text. @example "## 📝 3 records to verify…" */
  body: string;

  /** Its number. @example 481 */
  number: number;

  /**
   * Whether it ends up open, closed as done, or closed as not planned.
   *
   * @example "open"
   */
  state: "completed" | "not_planned" | "open";
};

/** The calls `okf dashboard` makes on one repo. */
export type IssuesClient = {
  /** Open an issue. @example `client.createIssue({ body, title })` */
  createIssue: (issue: NewIssue) => Promise<Outcome<OpenedIssue>>;

  /**
   * List the issues the workflow's token opened, in any state, newest first,
   * without its pull requests.
   *
   * @example `client.listBotIssues()`
   */
  listBotIssues: () => Promise<Outcome<BotIssue[]>>;

  /**
   * Read an issue's text and its whole edit history, by node ID.
   *
   * @example `client.readHistory("I_kwDOQ")`
   */
  readHistory: (nodeId: string) => Promise<Outcome<CommentHistory>>;

  /** Change an issue's text and state. @example `client.updateIssue(edit)` */
  updateIssue: (edit: IssueEdit) => Promise<Outcome<void>>;
};

/** Which repo the client works on, and how it reaches GitHub. */
export type IssuesTarget = Pick<
  GitHubTarget,
  "apiUrl" | "fetch" | "owner" | "repo" | "token"
>;

/** An issue to open. */
export type NewIssue = {
  /** Its text. @example "## 📝 3 records to verify…" */
  body: string;

  /** Its title. @example "📝 OKF records to verify" */
  title: string;
};

/** An issue just opened. */
export type OpenedIssue = Pick<BotIssue, "number" | "url">;

/** What every call needs: the client, and the repo it's on. */
type IssuesSession = {
  /** The repo. @example `{ owner: "jjloneman", repo: "okf-tools", … }` */
  target: IssuesTarget;
} & Pick<Session, "octokit">;

/** Who GitHub says opened an issue made with a workflow's `GITHUB_TOKEN`. */
const BOT_CREATOR = "github-actions[bot]";

/** The page size GitHub's lists take at most. */
const PAGE_SIZE = 100;

/** Build the client for one repo's issues. */
export function createIssuesClient(target: IssuesTarget): IssuesClient {
  const { apiUrl, fetch, token } = target;
  const session: IssuesSession = {
    octokit: new Octokit({ auth: token, baseUrl: apiUrl, request: { fetch } }),
    target,
  };

  return {
    createIssue: (issue) => attempt(() => createIssue({ issue, session })),
    listBotIssues: () => attempt(() => listBotIssues(session)),
    readHistory: (nodeId) =>
      attempt(() => readCommentHistory({ nodeId, session })),
    updateIssue: (edit) => attempt(() => updateIssue({ edit, session })),
  };
}

/** Open an issue. */
async function createIssue(params: {
  /** The issue. @example `{ body: "…", title: "📝 OKF records to verify" }` */
  issue: NewIssue;

  /** The client and repo. @example `{ octokit, target }` */
  session: IssuesSession;
}): Promise<OpenedIssue> {
  const { issue, session } = params;
  const { owner, repo } = session.target;
  const { data } = await session.octokit.request(
    "POST /repos/{owner}/{repo}/issues",
    { ...issue, owner, repo }
  );

  return { number: data.number, url: data.html_url };
}

/**
 * List the issues the workflow's token opened, newest first, a page at a
 * time.
 *
 * - GitHub lists pull requests as issues, the workflow's own included, such
 *   as a release's, so they're left out.
 */
async function listBotIssues(session: IssuesSession): Promise<BotIssue[]> {
  const { owner, repo } = session.target;
  const issues: BotIssue[] = [];

  for (let page = 1; ; page += 1) {
    const { data } = await session.octokit.request(
      "GET /repos/{owner}/{repo}/issues",
      {
        creator: BOT_CREATOR,
        owner,
        page,
        per_page: PAGE_SIZE,
        repo,
        state: "all",
      }
    );

    for (const issue of data) {
      if (issue.pull_request === undefined) {
        issues.push({
          body: issue.body ?? "",
          isOpen: issue.state === "open",
          nodeId: issue.node_id,
          number: issue.number,
          title: issue.title,
          url: issue.html_url,
        });
      }
    }

    if (data.length < PAGE_SIZE) {
      return issues.sort((left, right) => right.number - left.number);
    }
  }
}

/** Change an issue's text and state in one request. */
async function updateIssue(params: {
  /** The change. @example `{ body: "…", number: 481, state: "open" }` */
  edit: IssueEdit;

  /** The client and repo. @example `{ octokit, target }` */
  session: IssuesSession;
}): Promise<void> {
  const { edit, session } = params;
  const { body, number, state } = edit;
  const { owner, repo } = session.target;

  await session.octokit.request(
    "PATCH /repos/{owner}/{repo}/issues/{issue_number}",
    {
      body,
      issue_number: number,
      owner,
      repo,
      ...(state === "open"
        ? { state }
        : { state: "closed", state_reason: state }),
    }
  );
}
