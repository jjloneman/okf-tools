import {
  commentEvent,
  type FakeAnswer,
  type FakeRoute,
  HEAD_SHA,
  HISTORY,
  historyAnswer,
  PULL_COMMENTS,
  pullCommentsAnswer,
  SHOWN_AT,
  type SignOffHarness,
  useSignOff,
} from "#test/sign-off";
import { PULL_URL, wordCase } from "#test/sign-off-text";

import type { ExitCode } from "../src/exit-codes.ts";
import type { RecordState } from "../src/sign-off-states.ts";

import { readPath } from "../src/json.ts";

/** A fake sign-off comment's state, which its routes read when asked. */
export type FakeComment = {
  /** Who posted it. @example "github-actions" */
  author: string;

  /** Its text now. @example "## 📝 Draft records…" */
  body: string;

  /**
   * The conversation's answer, when not the comment alone.
   *
   * @example `{ status: 500 }`
   */
  listAnswer: FakeAnswer | undefined;

  /** Its revisions, newest first, as GitHub's nodes. @example [] */
  revisions: unknown[];
};

/** What a fake sign-off comment did as the run went. */
type LiveComment = {
  /** The text of each edit, in order. @example ["## 📝 Draft records…"] */
  edits: string[];

  /** Its routes. @example `{ [EDIT]: () => ({}) }` */
  routes: Record<string, FakeRoute>;

  /** Each status posted. @example `[{ state: "success", … }]` */
  statuses: unknown[];
};

/** The fake GitHub each test runs against. */
export const HARNESS: SignOffHarness = useSignOff();

/** The route that edits the sign-off comment, `11` in the fake. */
const EDIT = "PATCH /repos/acme/kb/issues/comments/11";

/** The route that posts a status on the head. */
export const STATUS: string = "POST /repos/acme/kb/statuses/".concat(HEAD_SHA);

/** The sign-off comment's page, which each status links to. */
export const COMMENT_PAGE: string = PULL_URL.concat("#issuecomment-11");

/** When an edit of the run's lands, after the person asked. */
export const EDITED_AT = "2026-11-30T12:00:30Z";

/** Who left kb/a.md in an earlier run. */
export const EARLIER = { commentId: 8, login: "jj" };

/** A run's environment: a comment's, with the workflow's token. */
const ENV = { GITHUB_EVENT_NAME: "issue_comment", OKF_ACTIONS_TOKEN: "a" };

/** Run a `/okf leave-draft` comment over a live comment and the routes. */
export function leave(params: {
  /** The comment's text. @example "/okf leave-draft all" */
  body: string;

  /** The sign-off comment. @example `liveComment({})` */
  comment?: LiveComment;

  /** The environment, over the default. @example `{}` */
  env?: Record<string, string | undefined>;

  /** More routes, over the comment's. @example `{}` */
  routes?: Record<string, FakeRoute>;
}): Promise<ExitCode> {
  const { body, comment = liveComment({}), env = {}, routes = {} } = params;

  return HARNESS.run({
    env: { ...ENV, ...env },
    event: commentEvent({ body }),
    routes: { ...comment.routes, ...routes },
  });
}

/**
 * The sign-off comment for the records, as of the head, which each edit
 * changes as GitHub would; `afterEdit` and `afterStatus` change it again,
 * as a comments run or someone else would.
 */
export function liveComment(params: {
  /** Change it once the run's edit lands. @example `() => …` */
  afterEdit?: (comment: FakeComment) => void;

  /** Change it once a status is posted. @example `() => …` */
  afterStatus?: (comment: FakeComment) => void;

  /** Its text, when not the one the states write. @example "…" */
  body?: string;

  /** The head it's as of. @example HEAD_SHA */
  commitId?: string;

  /**
   * GitHub's answer to the edit, when it refuses.
   *
   * @example `{ status: 500 }`
   */
  editAnswer?: FakeAnswer;

  /** Whether the repo blocks drafts. @example true */
  isBlocked?: boolean;

  /** Its revisions, newest first, as GitHub's nodes. @example [] */
  revisions?: unknown[];

  /**
   * Each record's state, `kb/a.md` and `kb/b.md` ready by default.
   *
   * @example []
   */
  states?: readonly RecordState[];

  /** GitHub's answer to each status. @example `{ status: 500 }` */
  statusAnswer?: FakeAnswer;
}): LiveComment {
  const {
    afterEdit,
    afterStatus,
    commitId = HEAD_SHA,
    editAnswer,
    isBlocked = false,
    states = [ready("kb/a.md"), ready("kb/b.md")],
    statusAnswer = { status: 201 },
  } = params;
  const files = new Map(states.map(({ path }) => [path, HARNESS.blob(path)]));
  const comment: FakeComment = {
    author: "github-actions",
    body: params.body ?? wordCase({ commitId, files, isBlocked, states }),
    listAnswer: undefined,
    revisions: params.revisions ?? [],
  };
  const edits: string[] = [];
  const statuses: unknown[] = [];

  return {
    edits,
    routes: {
      [EDIT]: (request) => {
        if (editAnswer !== undefined) {
          return editAnswer;
        }

        const next = String(readPath({ keys: ["body"], value: request }));

        edits.push(next);
        revise({ body: next, comment });
        afterEdit?.(comment);

        return { body: {} };
      },
      [HISTORY]: () =>
        historyAnswer({
          author: comment.author,
          body: comment.body,
          revisions: comment.revisions,
        }),
      [PULL_COMMENTS]: () =>
        comment.listAnswer ?? pullCommentsAnswer(comment.body),
      [STATUS]: (request) => {
        statuses.push(request);
        afterStatus?.(comment);

        return statusAnswer;
      },
    },
    statuses,
  };
}

/** The comment for kb/a.md alone, which needs a sign-off. */
export function onlyA(): string {
  return wordCase({
    commitId: HEAD_SHA,
    files: new Map([["kb/a.md", HARNESS.blob("kb/a.md")]]),
    states: [ready("kb/a.md")],
  });
}

/** A record that needs a sign-off, at its blob at the head. */
export function ready(path: string): RecordState {
  return {
    blob: HARNESS.blob(path),
    isNew: false,
    path,
    state: "sign-off",
  };
}

/** Edit a fake comment as GitHub would, keeping its history. */
export function revise(params: {
  /** Its new text. @example "…" */
  body: string;

  /** The comment. @example `{ body: "…", … }` */
  comment: FakeComment;

  /** Who edits it. @example "ann" */
  editor?: string;
}): void {
  const { body, comment, editor = "github-actions" } = params;

  // GitHub lists the first text as an edit too, once there's a second.
  if (comment.revisions.length === 0) {
    comment.revisions.push({
      diff: comment.body,
      editedAt: SHOWN_AT,
      editor: { login: "github-actions" },
    });
  }

  comment.revisions.unshift({
    diff: body,
    editedAt: EDITED_AT,
    editor: { login: editor },
  });

  comment.body = body;
}
