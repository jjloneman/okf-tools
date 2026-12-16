/*
 * A fake GitHub that keeps a repo's issues and their edit histories, for the
 * tests of `okf dashboard`, imported as `#test/issues`.
 *
 * - It answers as GitHub does where the dashboard relies on it: an issue's
 *   list holds the bot's pull requests too, an issue never edited has no
 *   revisions, and its first edit adds the text it was opened with.
 */

import { beforeEach } from "vitest";

import type { Fetch } from "../src/github-client.ts";

/** A comment the fake was sent. */
export type FakeComment = {
  /** Its text. @example "**OKF verify for `jj`**" */
  body: string;

  /** The issue it's on. @example 1 */
  number: number;
};

/** An issue or pull request the fake keeps. */
export type FakeIssue = {
  /** Its text now. @example "## 📝 1 record to verify…" */
  body: string;

  /** When it was opened. @example "2026-12-15T10:00:00Z" */
  createdAt: string;

  /** Whether it's open. @example true */
  isOpen: boolean;

  /** Whether it's a pull request. @example false */
  isPullRequest: boolean;

  /** Its number. @example 1 */
  number: number;

  /** Its revisions, newest first; none when never edited. @example [] */
  revisions: FakeRevision[];

  /** Why it's closed, if it is. @example "completed" */
  stateReason: string | undefined;

  /** Its title. @example "📝 OKF records to verify" */
  title: string;
};

/** What a test reads and sets of the fake. */
export type FakeIssues = {
  /** Every comment posted, in order. @example [] */
  comments: FakeComment[];

  /** Edit an issue's text as a person. @example `edit({ body, number: 1 })` */
  edit: (params: {
    /** The new text. @example "mine now" */
    body: string;

    /** Who edits it, the bot unless given. @example "ann" */
    editor?: string;

    /** Whether an app named like a person makes it. @example true */
    isApp?: boolean;

    /** The issue. @example 1 */
    number: number;
  }) => void;

  /** The routes that fail, each with its status. @example `new Map()` */
  failing: Map<string, number>;

  /** The `fetch` to run the dashboard with. @example `issues.fetch` */
  fetch: Fetch;

  /** Find an issue by its number. @example `issues.get(1)` */
  get: (number: number) => FakeIssue;

  /** Every issue, oldest first. @example [] */
  list: FakeIssue[];

  /** Open an issue as the bot. @example `issues.open({ body: "…" })` */
  open: (issue: Partial<Omit<FakeIssue, "number">>) => FakeIssue;

  /**
   * The time now, which each edit and new issue is dated at.
   *
   * @example `{ now: "2026-12-15T10:00:00Z" }`
   */
  time: {
    /** The time, in UTC. @example "2026-12-15T10:00:00Z" */
    now: string;
  };

  /** The issues whose history GitHub won't give. @example `new Set([1])` */
  unreadable: Set<number>;

  /** Each write's route, in order. @example ["POST /repos/o/r/issues"] */
  writes: string[];
};

/** A revision of an issue's text, as GraphQL's `userContentEdits` gives it. */
type FakeRevision = {
  /** The whole text at that revision. @example "## 📝 1 record…" */
  diff: string;

  /** When it was made. @example "2026-12-15T10:00:00Z" */
  editedAt: string;

  /** Who made it. @example `{ login: "github-actions", … }` */
  editor: {
    /** What kind of account it is. @example "Bot" */
    __typename: "Bot" | "User";

    /** Their login. @example "github-actions" */
    login: string;
  };
};

/** What the dashboard sends to read an issue's history. */
type HistoryRequest = {
  /** The query's variables. @example `{ id: "I_1" }` */
  variables: {
    /** The issue's node ID. @example "I_1" */
    id: string;
  };
};

/** What the dashboard sends to change an issue. */
type IssueChange = {
  /** Its new text. @example "## 📝 1 record to verify…" */
  body: string;

  /** Open or closed. @example "closed" */
  state: string;

  /** Why it's closed. @example "completed" */
  state_reason?: string;
};

/** The bot's login, as GraphQL gives it. */
export const BOT = "github-actions";

/** When the fake's issues were opened and edited. */
const EDITED_AT = "2026-12-15T10:00:00Z";

/** The job's environment the fake answers for. */
export const ISSUES_ENV: Readonly<Record<string, string>> = {
  GITHUB_REPOSITORY: "o/r",
  GITHUB_TOKEN: "test-token",
};

/** What an issue's node ID starts with, before its number. */
const NODE_PREFIX = "I_";

/** The path that lists issues, and opens one. */
export const ISSUES_ROUTE = "/repos/o/r/issues";

/** Keep a fake repo's issues, emptied before each test in the file. */
export function useFakeIssues(): FakeIssues {
  const comments: FakeComment[] = [];
  const failing = new Map<string, number>();
  const list: FakeIssue[] = [];
  const time = { now: EDITED_AT };
  const unreadable = new Set<number>();
  const writes: string[] = [];

  beforeEach(() => {
    comments.length = 0;
    failing.clear();
    list.length = 0;
    time.now = EDITED_AT;
    unreadable.clear();
    writes.length = 0;
  });

  const get = (number: number): FakeIssue => {
    const issue = list.find((known) => known.number === number);

    if (issue === undefined) {
      throw new Error(`The fake has no issue ${String(number)}`);
    }

    return issue;
  };

  const open = (issue: Partial<Omit<FakeIssue, "number">>): FakeIssue => {
    const opened: FakeIssue = {
      body: "",
      createdAt: time.now,
      isOpen: true,
      isPullRequest: false,
      number: list.length + 1,
      revisions: [],
      stateReason: undefined,
      title: "",
      ...issue,
    };

    list.push(opened);

    return opened;
  };

  const edit: FakeIssues["edit"] = (params) => {
    const { body, editor = BOT, isApp = editor === BOT, number } = params;
    const issue = get(number);

    if (issue.revisions.length === 0) {
      issue.revisions.push({
        diff: issue.body,
        editedAt: issue.createdAt,
        editor: { __typename: "Bot", login: BOT },
      });
    }

    issue.revisions.unshift({
      diff: body,
      editedAt: time.now,
      editor: { __typename: isApp ? "Bot" : "User", login: editor },
    });

    issue.body = body;
  };

  const fetch: Fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = init?.method ?? "GET";
    const route = `${method} ${url.pathname}`;
    const status = failing.get(route);

    if (status !== undefined) {
      return Promise.resolve(Response.json({ message: "no" }, { status }));
    }

    const body: unknown =
      typeof init?.body === "string" ? JSON.parse(init.body) : undefined;

    if (url.pathname === "/graphql") {
      const { variables } = body as HistoryRequest;
      const number = Number(variables.id.slice(NODE_PREFIX.length));

      return Promise.resolve(
        Response.json(
          unreadable.has(number) ? { data: {} } : answerHistory(get(number))
        )
      );
    }

    if (method === "GET") {
      const page = Number(url.searchParams.get("page"));
      const size = Number(url.searchParams.get("per_page"));

      return Promise.resolve(
        Response.json(
          [...list]
            .reverse()
            .slice((page - 1) * size, page * size)
            .map(toAnswer)
        )
      );
    }

    writes.push(route);

    if (url.pathname.endsWith("/comments")) {
      comments.push({
        body: (body as FakeComment).body,
        number: Number(url.pathname.split("/").at(-2)),
      });

      return Promise.resolve(Response.json({}, { status: 201 }));
    }

    if (method === "POST") {
      const opened = open(body as Pick<FakeIssue, "body" | "title">);

      return Promise.resolve(Response.json(toAnswer(opened), { status: 201 }));
    }

    const change = body as IssueChange;
    const number = Number(url.pathname.split("/").at(-1));
    const issue = get(number);

    edit({ body: change.body, number });
    issue.isOpen = change.state === "open";
    issue.stateReason = change.state_reason;

    return Promise.resolve(Response.json(toAnswer(issue)));
  };

  return {
    comments,
    edit,
    failing,
    fetch,
    get,
    list,
    open,
    time,
    unreadable,
    writes,
  };
}

/** GraphQL's answer for an issue's text and edit history. */
function answerHistory(issue: FakeIssue): unknown {
  return {
    data: {
      node: {
        author: { login: BOT },
        body: issue.body,
        createdAt: issue.createdAt,
        userContentEdits: {
          nodes: issue.revisions,
          pageInfo: { endCursor: null, hasNextPage: false },
        },
      },
    },
  };
}

/** The REST answer for an issue, or for a pull request listed as one. */
function toAnswer(issue: FakeIssue): unknown {
  const { body, isOpen, isPullRequest, number, title } = issue;

  return {
    body,
    html_url: `https://github.com/o/r/issues/${String(number)}`,
    node_id: `${NODE_PREFIX}${String(number)}`,
    number,
    state: isOpen ? "open" : "closed",
    title,
    ...(isPullRequest ? { pull_request: {} } : {}),
  };
}
