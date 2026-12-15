/*
 * A fake GitHub for `okf sign-off`'s tests, imported as `#test/sign-off`.
 *
 * - The fake answers by route, over defaults for a signer with write
 *   access, an open pull request at `HEAD_SHA`, a run started after every
 *   comment, and a sign-off comment with a current line for `kb/a.md` and
 *   an outdated one for `kb/b.md`.
 *
 * - It serves files through the contents API from two trees: the default
 *   branch's, whose `package.json` lists `jj` in `okf.signers`, and the
 *   head's, whose `package.json` names the `kb` bundle and which holds both
 *   drafts.
 *
 * - It records each `createCommitOnBranch` input, and answers it with
 *   `COMMIT_OID`, and each reaction to the comment `COMMENT_ID`.
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach } from "vitest";

import type { ExitCode } from "../src/exit-codes.ts";
import type { Fetch } from "../src/github-client.ts";
import type { Output } from "../src/output.ts";

import { toGitBlobId } from "../src/github-contents.ts";
import { readPath } from "../src/json.ts";
import { runSignOff } from "../src/sign-off-command.ts";
import { MARKER } from "../src/sign-off-comment-text.ts";
import {
  formatDraftLine,
  formatHeadLine,
  type LeftBy,
} from "../src/sign-off-lines.ts";
import { draftRecord } from "./repo.ts";
import { HEAD_COMMIT } from "./review.ts";

/** A record the fake sign-off comment lists, at a blob. */
export type CommentLine = {
  /** The blob its line names. @example "aaaa" */
  blob: string;

  /** Whether it's a line to verify a signed-off record again. @example true */
  isRenewal?: boolean;

  /**
   * Who left it with `/okf leave-draft`, if anyone.
   *
   * @example `{ commentId: 9, login: "jj" }`
   */
  left?: LeftBy;

  /** The record. @example "kb/a.md" */
  path: string;
};

/** How the fake answers one route: a status and a body, or a throw. */
export type FakeAnswer =
  | {
      /**
       * The body, as JSON unless a string.
       *
       * @example `{ permission: "write" }`
       */
      body?: unknown;

      /** The HTTP status. @example 404 */
      status?: number;
    }
  | Error;

/**
 * How the fake answers one route: an answer, or a function of the
 * request's parsed body that gives one, for a route whose answer changes.
 */
export type FakeRoute = ((requestBody: unknown) => FakeAnswer) | FakeAnswer;

/** What a test passes to one run, each over the defaults. */
export type RunOptions = {
  /** The job's environment, over a dispatch run's. @example `{}` */
  env?: Record<string, string | undefined>;

  /**
   * The event, over a dispatch for all of pull request 5; a comment's event
   * also needs `GITHUB_EVENT_NAME` in `env`.
   *
   * @example `commentEvent("/okf verify all")`
   */
  event?: unknown;

  /**
   * The head's files, over its defaults; `undefined` takes one out.
   *
   * @example `{ "kb/a.md": "not a record\n" }`
   */
  files?: Record<string, Buffer | string | undefined>;

  /**
   * Answers by route, over the defaults.
   *
   * @example `{ [PULL]: { status: 404 } }`
   */
  routes?: Record<string, FakeRoute>;
};

/** What a test reads after a run. */
export type SignOffHarness = {
  /**
   * A record's blob as the head holds it by default.
   *
   * @example `HARNESS.blob("kb/a.md")`
   */
  blob: (record: string) => string;

  /** The comments the fake GitHub received. @example ["**OKF sign-off…"] */
  comments: string[];

  /**
   * Each `createCommitOnBranch` input the fake GitHub received.
   *
   * @example `[{ expectedHeadOid: "4c2a9f0e8b1d", … }]`
   */
  commits: unknown[];

  /** The run's error lines. @example ["jj has read access, …"] */
  errors: string[];

  /** A scratch folder for the event. @example "/tmp/okf-sign-off-x" */
  folder: string;

  /** The run's info lines. @example ["1 verified as human:jj, 1 refused."] */
  infos: string[];

  /** The reactions the fake GitHub received. @example ["+1"] */
  reactions: string[];

  /**
   * Each request's route, in the order the run made them.
   *
   * @example ["GET /repos/acme/kb/pulls/5"]
   */
  requests: string[];

  /** Run `okf sign-off` against the fake GitHub. @example `run({})` */
  run: (options?: RunOptions) => Promise<ExitCode>;
};

/** The comment a `/okf verify` event names. */
export const COMMENT_ID = 9;

/** The page of the comment `COMMENT_ID`. */
export const COMMENT_URL = "https://github.com/acme/kb/pull/5#issuecomment-9";

/** The route of a reaction to the comment `COMMENT_ID`. */
export const REACTION = "POST /repos/acme/kb/issues/comments/9/reactions";

/** The route of the comment a refusal posts. */
export const COMMENTS = "POST /repos/acme/kb/issues/5/comments";

/** The pseudo-route of the `createCommitOnBranch` mutation. */
export const COMMIT = "POST /graphql createCommitOnBranch";

/** The commit the fake `createCommitOnBranch` answers with. */
export const COMMIT_OID = "c0ffee00";

/** The route of the GraphQL API, for a query the fake doesn't name. */
const GRAPHQL = "POST /graphql";

/** The commit the fake pull request's head is at, in full. */
export const HEAD_SHA = "4c2a9f0e8b1d4c2a9f0e8b1d4c2a9f0e8b1d4c2a";

/** The route of the signer's access. */
export const PERMISSION = "GET /repos/acme/kb/collaborators/jj/permission";

/** The route of the pull request. */
export const PULL = "GET /repos/acme/kb/pulls/5";

/** The route of the run, for when it was created. */
export const RUN = "GET /repos/acme/kb/actions/runs/7";

/** A dispatch for all of pull request 5, from the signer `jj`. */
export const DISPATCH = {
  inputs: { paths: "all", "pull-request": "5" },
  repository: { default_branch: "main" },
  sender: { login: "jj" },
};

/** A dispatch for `kb/a.md` alone. */
export const ONLY_A: typeof DISPATCH = {
  ...DISPATCH,
  inputs: { ...DISPATCH.inputs, paths: "kb/a.md" },
};

/** The default branch's commit now, which `okf.signers` is read at. */
export const MAIN_REF = "0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c";

/** The route of the default branch's commit, through the git refs API. */
export const MAIN_BRANCH = "GET /repos/acme/kb/git/ref/heads%2Fmain";

/** The route of the query that reads git objects' IDs, through GraphQL. */
export const OBJECT_IDS = "POST /graphql ObjectIds";

/** The pseudo-route of the query that reads a comment's edit history. */
export const HISTORY = "POST /graphql CommentHistory";

/** The route of the first page of the pull request's conversation. */
export const PULL_COMMENTS =
  "GET /repos/acme/kb/issues/5/comments?page=1&per_page=100";

/** When the fake sign-off comment was posted, before the run started. */
export const SHOWN_AT = "2026-11-30T10:00:00Z";

/** The head's files by default. */
const HEAD_FILES: Readonly<Record<string, string>> = {
  "kb/a.md": draftRecord("A"),
  "kb/b.md": draftRecord("B"),
  "package.json": `${JSON.stringify({ okf: { bundles: ["kb"] } })}\n`,
};

/** The default branch's files. */
const MAIN_FILES: Readonly<Record<string, string>> = {
  "package.json": `${JSON.stringify({ okf: { signers: { JJ: "human:jj" } } })}\n`,
};

/** What a fake GitHub records of the requests it answers. */
export type FakeCalls = Pick<
  SignOffHarness,
  "comments" | "commits" | "reactions" | "requests"
>;

/**
 * An `issue_comment` event for a new comment on pull request 5 by the
 * signer `jj`, posted when the fake run was created, over the given fields.
 */
export function commentEvent(params: {
  /** The comment's text. @example "/okf verify all" */
  body: string;

  /** Top-level fields over the event's. @example `{ action: "edited" }` */
  overrides?: Record<string, unknown>;
}): unknown {
  const { body, overrides = {} } = params;

  return {
    action: "created",
    comment: {
      body,
      created_at: "2026-11-30T12:00:00Z",
      html_url: COMMENT_URL,
      id: COMMENT_ID,
      user: { id: 42, login: "jj" },
    },
    issue: { number: 5, pull_request: { url: "https://pulls/5" } },
    repository: { default_branch: "main" },
    sender: { id: 42, login: "jj" },
    ...overrides,
  };
}

/**
 * The routes of a sign-off comment holding a line for each record, by
 * `signOffBody`, and its history, by `historyAnswer`.
 */
export function commentRoutes(params: {
  /** Who posted it. @example "ann" */
  author?: string;

  /** Its records' lines. @example `[{ blob: "aaaa", path: "kb/a.md" }]` */
  lines: readonly CommentLine[];

  /**
   * Its revisions, newest first, as GitHub's `userContentEdits` nodes.
   *
   * @example `[{ diff: "…", editedAt: "…", editor: { login: "ann" } }]`
   */
  revisions?: readonly unknown[];
}): Record<string, FakeAnswer> {
  const body = signOffBody(params.lines);

  return {
    [HISTORY]: historyAnswer({ ...params, body }),
    [PULL_COMMENTS]: pullCommentsAnswer(body),
  };
}

/** The route the contents API reads a file at a ref by, as Octokit sends it. */
export function contentsRoute(params: {
  /** The file, from the repo root. @example "kb/a.md" */
  path: string;

  /** The commit or full ref. @example "refs/heads/main" */
  ref: string;
}): string {
  const { path: filePath, ref } = params;

  return `GET /repos/acme/kb/contents/${encodeURIComponent(filePath)}?ref=${encodeURIComponent(ref)}`;
}

/**
 * A fake `fetch` that answers from the routes, unknown ones with a 404,
 * recording comments, commits and every request's route in the calls.
 */
export function createFakeFetch(params: {
  /** Where it records what it received. @example `useSignOff()` */
  calls: FakeCalls;

  /** The answers by route. @example `{ [PULL]: { status: 404 } }` */
  routes: Readonly<Record<string, FakeRoute>>;
}): Fetch {
  const { calls, routes } = params;

  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));

    return answer({
      harness: calls,
      requestBody: init?.body,
      route: `${init?.method ?? "GET"} ${url.pathname}${url.search}`,
      routes,
    });
  };
}

/** The contents API's answer for a file's bytes. */
export function fileAnswer(bytes: Buffer | string): FakeAnswer {
  const buffer = typeof bytes === "string" ? Buffer.from(bytes) : bytes;

  return {
    body: {
      content: buffer.toString("base64"),
      encoding: "base64",
      sha: toGitBlobId(buffer),
      type: "file",
    },
  };
}

/**
 * GitHub's answer for the sign-off comment's edit history, posted by the
 * bot at `SHOWN_AT` and never edited, unless given.
 */
export function historyAnswer(params: {
  /** Who posted it. @example "ann" */
  author?: string;

  /** Its text now. @example `signOffBody([])` */
  body: string;

  /**
   * Its revisions, newest first, as GitHub's `userContentEdits` nodes.
   *
   * @example `[{ diff: "…", editedAt: "…", editor: { login: "ann" } }]`
   */
  revisions?: readonly unknown[];
}): FakeAnswer {
  const { author = "github-actions", body, revisions = [] } = params;

  return {
    body: {
      data: {
        node: {
          author: { login: author },
          body,
          createdAt: SHOWN_AT,
          userContentEdits: {
            nodes: revisions,
            pageInfo: { endCursor: null, hasNextPage: false },
          },
        },
      },
    },
  };
}

/** GitHub's answer for a conversation holding only the sign-off comment. */
export function pullCommentsAnswer(body: string): FakeAnswer {
  return {
    body: [
      {
        body,
        id: 11,
        node_id: "IC_11",
        user: { login: "github-actions[bot]" },
      },
    ],
  };
}

/**
 * A sign-off comment's text holding a line for each record, written for
 * `HEAD_COMMIT`, and the head line.
 */
export function signOffBody(lines: readonly CommentLine[]): string {
  return [
    "## 📝 Draft records",
    "",
    ...lines.map((line) => formatDraftLine({ ...line, commit: HEAD_COMMIT })),
    formatHeadLine(HEAD_COMMIT),
    MARKER,
  ].join("\n");
}

/** Give each test in the calling file a fresh fake GitHub and event folder. */
export function useSignOff(): SignOffHarness {
  const harness: SignOffHarness = {
    blob: (record) => toGitBlobId(Buffer.from(String(HEAD_FILES[record]))),
    comments: [],
    commits: [],
    errors: [],
    folder: "",
    infos: [],
    reactions: [],
    requests: [],
    run: (options = {}) => runAgainst({ harness, options }),
  };

  beforeEach(() => {
    harness.comments = [];
    harness.commits = [];
    harness.errors = [];
    harness.folder = mkdtempSync(path.join(tmpdir(), "okf-sign-off-"));
    harness.infos = [];
    harness.reactions = [];
    harness.requests = [];
  });

  afterEach(() => {
    rmSync(harness.folder, { force: true, recursive: true });
  });

  return harness;
}

/** Answer a fake request from the routes, recording comments and commits. */
function answer(params: {
  /** Where it records what it received. @example `useSignOff()` */
  harness: FakeCalls;

  /** The request's body. @example `'{"body":"…"}'` */
  requestBody: unknown;

  /**
   * The route, as `<method> <path><query>`.
   *
   * @example "GET /repos/acme/kb/pulls/5"
   */
  route: string;

  /** The answers by route. @example `{}` */
  routes: Readonly<Record<string, FakeRoute>>;
}): Promise<Response> {
  const { harness, requestBody, routes } = params;
  const parsed: unknown =
    typeof requestBody === "string" ? JSON.parse(requestBody) : undefined;
  const query = readPath({ keys: ["query"], value: parsed });
  const content = String(readPath({ keys: ["content"], value: parsed }));
  let { route } = params;

  harness.requests.push(route);

  if (route === COMMENTS) {
    harness.comments.push(String(readPath({ keys: ["body"], value: parsed })));
  }

  if (route === REACTION) {
    harness.reactions.push(content);
  }

  if (route === GRAPHQL && typeof query === "string") {
    route = readMutation({ harness, parsed, query });
  }

  const given = routes[route];

  const found = (typeof given === "function" ? given(parsed) : given) ??
    (route === OBJECT_IDS ? answerObjectIds(parsed) : undefined) ?? {
      status: 404,
    };

  if (found instanceof Error) {
    return Promise.reject(found);
  }

  const { body = {}, status = 200 } = found;

  return Promise.resolve(
    new Response(typeof body === "string" ? body : JSON.stringify(body), {
      headers: { "content-type": "application/json" },
      status,
    })
  );
}

/**
 * Answer the query that reads git objects' IDs, each alias with an ID that
 * depends only on the path in its expression, so a file reads the same at
 * every commit.
 */
function answerObjectIds(parsed: unknown): FakeAnswer {
  const variables = readPath({ keys: ["variables"], value: parsed });
  const repository: Record<string, unknown> = {};

  for (let index = 0; ; index += 1) {
    const expression = readPath({ keys: [`e${index}`], value: variables });

    if (typeof expression !== "string") {
      break;
    }

    repository[`o${index}`] = {
      oid: `oid-${expression.slice(expression.indexOf(":") + 1)}`,
    };
  }

  return { body: { data: { repository } } };
}

/** The routes of the contents API for every file of both trees. */
function listFileRoutes(
  files: Readonly<Record<string, Buffer | string | undefined>>
): Record<string, FakeAnswer> {
  const routes: Record<string, FakeAnswer> = {};
  const trees = [
    { files: MAIN_FILES, ref: MAIN_REF },
    { files: { ...HEAD_FILES, ...files }, ref: HEAD_SHA },
  ];

  for (const tree of trees) {
    for (const [filePath, bytes] of Object.entries(tree.files)) {
      if (bytes !== undefined) {
        routes[contentsRoute({ path: filePath, ref: tree.ref })] =
          fileAnswer(bytes);
      }
    }
  }

  return routes;
}

/**
 * Record a GraphQL mutation in the calls, and name its pseudo-route, or
 * `GRAPHQL` for a query.
 */
function readMutation(params: {
  /** Where it records what it received. @example `useSignOff()` */
  harness: FakeCalls;

  /** The request's parsed body. @example `{ query: "mutation …" }` */
  parsed: unknown;

  /** The request's GraphQL text. @example "mutation ($id: ID!) …" */
  query: string;
}): string {
  const { harness, parsed, query } = params;

  if (query.includes("createCommitOnBranch")) {
    harness.commits.push(
      readPath({ keys: ["variables", "input"], value: parsed })
    );

    return COMMIT;
  }

  if (query.includes("query ObjectIds")) {
    return OBJECT_IDS;
  }

  if (query.includes("query CommentHistory")) {
    return HISTORY;
  }

  return GRAPHQL;
}

/** Run `okf sign-off` for one test, against the fake GitHub. */
async function runAgainst(params: {
  /**
   * The test's harness, whose lines and calls it fills.
   *
   * @example `useSignOff()`
   */
  harness: SignOffHarness;

  /** What the test passes. @example `{}` */
  options: RunOptions;
}): Promise<ExitCode> {
  const { harness, options } = params;
  const eventFile = path.join(harness.folder, "event.json");
  const routes: Record<string, FakeRoute> = {
    ...commentRoutes({
      lines: [
        { blob: harness.blob("kb/a.md"), path: "kb/a.md" },
        { blob: "eeee", path: "kb/b.md" },
      ],
    }),
    ...listFileRoutes(options.files ?? {}),
    [COMMENTS]: { status: 201 },
    [COMMIT]: {
      body: { data: { createCommitOnBranch: { commit: { oid: COMMIT_OID } } } },
    },
    [MAIN_BRANCH]: {
      body: {
        object: { sha: MAIN_REF, type: "commit" },
        ref: "refs/heads/main",
      },
    },
    [PERMISSION]: { body: { permission: "write" } },
    [PULL]: {
      body: {
        head: { ref: "topic", repo: { full_name: "acme/kb" }, sha: HEAD_SHA },
        state: "open",
      },
    },
    [REACTION]: { status: 201 },
    [RUN]: { body: { created_at: "2026-11-30T12:00:00Z" } },
    ...options.routes,
  };

  writeFileSync(eventFile, JSON.stringify(options.event ?? DISPATCH));

  const fetch = createFakeFetch({ calls: harness, routes });
  const output: Output = {
    data: () => undefined,
    error: (message) => harness.errors.push(message),
    info: (message) => harness.infos.push(message),
  };

  return runSignOff({
    env: {
      GITHUB_EVENT_NAME: "workflow_dispatch",
      GITHUB_EVENT_PATH: eventFile,
      GITHUB_REF: "refs/heads/main",
      GITHUB_REPOSITORY: "acme/kb",
      GITHUB_RUN_ATTEMPT: "1",
      GITHUB_RUN_ID: "7",
      GITHUB_TOKEN: "t",
      ...options.env,
    },
    fetch,
    output,
  });
}
