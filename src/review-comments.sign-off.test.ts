import { describe, expect, test } from "vitest";

import { useOutput } from "#test/output";
import { BLOB, DRAFT, HEAD_COMMIT, reviewThreadNode } from "#test/review";
import {
  API,
  type FakeAnswer,
  type FakeRequest,
  HEAD,
  PULLS,
  threadsPage,
  useReviewRun,
} from "#test/review-run";
import { fileAnswer } from "#test/sign-off";

import { EXIT_CODES } from "./exit-codes.ts";
import { wordComment } from "./review-wording.ts";

/** The lines each run prints, emptied before each test, and their output. */
const { errors, infos, output } = useOutput();

/** The fake GitHub's runner. */
const { runAgainst } = useReviewRun(output);

/** The event of a pull request on a repo whose default branch is `main`. */
const EVENT = {
  pull_request: { head: { sha: HEAD_COMMIT }, number: 5 },
  repository: { default_branch: "main" },
};

/** The commit `main` is at. */
const MAIN = "0f1e2d3c";

/** GitHub's answer for the ref of `main`. */
const MAIN_REF: FakeAnswer = {
  body: { object: { sha: MAIN, type: "commit" }, ref: "refs/heads/main" },
};

/** The pull request's files: the fabricated record, at its blob. */
const FILES: FakeAnswer = { body: [{ filename: "kb/a.md", sha: BLOB }] };

/** The marker that ends the sign-off comment. */
const MARKER = "<!-- okf-check: sign-off-comment -->";

/** The line a comment gives to sign the fabricated record off. */
const COMMAND = "/okf verify kb/a.md";

/** The line a comment gives to leave the fabricated record a draft. */
const LEAVE_DRAFT = "/okf leave-draft kb/a.md";

/** GitHub's answer for a comment's edit history, the bot's alone unless given. */
function historyPage(params: {
  /** Its text now. @example "Old." */
  body: string;

  /**
   * Its revisions, newest first, as GitHub's nodes.
   *
   * @example `[{ diff: "…", editedAt: "…", editor: { login: "ann" } }]`
   */
  revisions?: readonly unknown[];
}): FakeAnswer {
  const { body, revisions = [] } = params;

  return {
    body: {
      data: {
        node: {
          author: { login: "github-actions" },
          body,
          createdAt: "2026-12-09T17:00:00Z",
          userContentEdits: {
            nodes: revisions,
            pageInfo: { endCursor: null, hasNextPage: false },
          },
        },
      },
    },
  };
}

/** A `package.json` naming the signers. */
function packageJson(signers: unknown): FakeAnswer {
  return fileAnswer(JSON.stringify({ okf: { signers } }));
}

/** Each request as its method and path, from the API root. */
function routes(requests: readonly FakeRequest[]): string[] {
  return requests.map(({ method, url }) => `${method} ${url.replace(API, "")}`);
}

/** Run with `--sign-off-comment` on the default event. */
function runSignOff(params: {
  /** GitHub's answers, in order. @example `[HEAD]` */
  answers: FakeAnswer[];

  /** What the drafts file holds. @example `[DRAFT]` */
  drafts?: unknown;

  /** The event, when not the default. @example `{ push: {} }` */
  event?: unknown;
}): ReturnType<typeof runAgainst> {
  return runAgainst({ event: EVENT, isSignOffComment: true, ...params });
}

describe("runReviewComments, with --sign-off-comment", () => {
  test("gives the thread the line, and posts the comment", async () => {
    // Given - a new draft, and a signer on `main`
    const answers: FakeAnswer[] = [
      HEAD,
      threadsPage({ nodes: [] }),
      FILES,
      MAIN_REF,
      packageJson({ jj: "human:jj" }),
      { body: { id: 9 } },
      { body: [] },
      { body: { id: 10 } },
    ];

    // When - running
    const { code, requests } = await runSignOff({ answers });

    // Then - signers read on `main`'s commit, the line, then the comment,
    // which counts the thread just posted without reading it back
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);

    expect(routes(requests)).toStrictEqual([
      "GET /repos/acme/kb/pulls/5",
      "POST /graphql",
      "GET /repos/acme/kb/pulls/5/files?page=1&per_page=100",
      "GET /repos/acme/kb/git/ref/heads%2Fmain",
      `GET /repos/acme/kb/contents/package.json?ref=${MAIN}`,
      "POST /repos/acme/kb/pulls/5/comments",
      "GET /repos/acme/kb/issues/5/comments?page=1&per_page=100",
      "POST /repos/acme/kb/issues/5/comments",
    ]);

    expect(requests[5]?.body).toMatchObject({
      body: expect.stringMatching(
        new RegExp(String.raw`  ${COMMAND}\n[\s\S]*  ${LEAVE_DRAFT}\n`, "u")
      ) as unknown,
    });

    const heading = String.raw`^## 📝 Draft records\n\n`;
    const count = String.raw`\*\*1 draft record\*\*,`;
    const ready = " 1 ready to sign off here, as of \\[`e8da364`\\]";
    const leaveAll = String.raw`[\s\S]*\/okf leave-draft all`;
    const whoCan = String.raw`[\s\S]*\*\*Who can:\*\* `;
    const signer = "`jj`";
    const access = String.raw`, with write access`;
    const marker = String.raw`[\s\S]*<!-- okf-check: sign-off-comment -->$`;

    expect(requests[7]?.body).toStrictEqual({
      body: expect.stringMatching(
        new RegExp(
          [
            heading,
            count,
            ready,
            leaveAll,
            whoCan,
            signer,
            access,
            marker,
          ].join(""),
          "u"
        )
      ) as unknown,
    });

    expect(infos).toStrictEqual([
      "1 posted, 0 edited, 0 resolved, 0 annotated.",
      "Posted the sign-off comment.",
    ]);
  });

  test("edits its comment on a later page once nothing is waiting", async () => {
    // Given - a signed-off record, and the comment past the first page
    const others = Array.from({ length: 100 }, (_, index) => ({
      body: "LGTM",
      id: index + 1,
      user: { login: "ann" },
    }));
    const answers: FakeAnswer[] = [
      HEAD,
      threadsPage({
        nodes: [
          reviewThreadNode({ blob: "0", isResolved: true }),
          reviewThreadNode({
            body: wordComment({
              blob: "0",
              commit: HEAD_COMMIT,
              finding: { ...DRAFT, path: "kb/gone.md" },
            }),
            id: "T2",
            isResolved: true,
          }),
          reviewThreadNode({ body: "A thread someone else started." }),
        ],
      }),
      {
        body: [
          { filename: "kb/a.md", sha: "cccc" },
          { filename: "kb/gone.md", sha: "dddd", status: "removed" },
        ],
      },
      MAIN_REF,
      { status: 404 },
      { body: others },
      {
        body: [
          {
            body: `Old.\n\n${MARKER}`,
            id: 177,
            node_id: "IC_177",
            user: { login: "github-actions[bot]" },
          },
          { body: null, id: 178, user: null },
        ],
      },
      historyPage({ body: `Old.\n\n${MARKER}` }),
      { body: {} },
    ];

    // When - running with no drafts
    const { requests } = await runSignOff({ answers, drafts: [] });

    // Then - no signers, the second page read, and the comment edited
    expect(errors).toStrictEqual([]);

    expect(routes(requests).slice(5)).toStrictEqual([
      "GET /repos/acme/kb/issues/5/comments?page=1&per_page=100",
      "GET /repos/acme/kb/issues/5/comments?page=2&per_page=100",
      "POST /graphql",
      "PATCH /repos/acme/kb/issues/comments/177",
    ]);

    const empty = String.raw`✅ \*\*Nothing is waiting for a sign-off\*\* at`;
    const item = String.raw`[\s\S]*- \[`;
    const file = "`kb\\/gone\\.md`";
    const link = String.raw`\]\([^)]+\) · no longer in this pull request\.`;

    expect(requests[8]?.body).toMatchObject({
      body: expect.stringMatching(
        new RegExp(String.raw`${empty}${item}${file}${link}`, "u")
      ) as unknown,
    });

    expect(infos).toContain("Edited the sign-off comment.");
  });

  describe("with a comment someone else edited", () => {
    /** The edited comment's text. */
    const BODY = `Mine now.\n\n${MARKER}`;

    /** GitHub's answers up to the edited comment's history. */
    const BEFORE: FakeAnswer[] = [
      HEAD,
      threadsPage({ nodes: [] }),
      FILES,
      MAIN_REF,
      { status: 404 },
      { body: { id: 9 } },
      {
        body: [
          {
            body: BODY,
            id: 177,
            node_id: "IC_177",
            user: { login: "github-actions[bot]" },
          },
        ],
      },
      historyPage({
        body: BODY,
        revisions: [
          {
            diff: BODY,
            editedAt: "2026-12-09T17:30:00Z",
            editor: { login: "ann" },
          },
          {
            diff: `Old.\n\n${MARKER}`,
            editedAt: "2026-12-09T17:00:00Z",
            editor: { login: "github-actions" },
          },
        ],
      }),
    ];

    test("posts a new comment, then empties the old one of its marker", async () => {
      // When - running with a draft
      const { requests } = await runSignOff({
        answers: [...BEFORE, { body: { id: 200 } }, { body: {} }],
      });

      // Then - the new comment first, then the old one edited
      expect(errors).toStrictEqual([]);

      expect(routes(requests).slice(6)).toStrictEqual([
        "GET /repos/acme/kb/issues/5/comments?page=1&per_page=100",
        "POST /graphql",
        "POST /repos/acme/kb/issues/5/comments",
        "PATCH /repos/acme/kb/issues/comments/177",
      ]);

      expect(requests[8]?.body).toMatchObject({
        body: expect.stringContaining(MARKER) as unknown,
      });

      expect(requests[9]?.body).toMatchObject({
        body: expect.not.stringContaining(MARKER) as unknown,
      });

      expect(infos).toContain(
        "Replaced the sign-off comment, which someone else had edited, with a new one."
      );
    });

    test.each([
      {
        answers: [...BEFORE, { body: { id: 200 } }, { status: 403 }],
        description: "the old one can't be edited",
        reason: `PATCH ${API}/repos/acme/kb/issues/comments/177 answered 403`,
      },
      {
        answers: [...BEFORE, { status: 403 }],
        description: "the new one can't be posted",
        reason: `POST ${API}/repos/acme/kb/issues/5/comments answered 403`,
      },
      {
        answers: [...BEFORE.slice(0, -1), { status: 502 }],
        description: "its history can't be read",
        reason: `POST ${API}/graphql answered 502`,
      },
    ])("says so when $description", async ({ answers, reason }) => {
      // When - running with a draft
      await runSignOff({ answers });

      // Then - why, and the run goes on
      expect(errors).toStrictEqual([
        expect.stringContaining(
          `Couldn't update the sign-off comment: ${reason}`
        ) as unknown,
      ]);
    });
  });

  test("posts no comment on a pull request that never had a draft", async () => {
    // Given - no drafts, threads or files
    const answers: FakeAnswer[] = [
      HEAD,
      threadsPage({ nodes: [] }),
      { body: [] },
      MAIN_REF,
      packageJson({ jj: "human:jj" }),
      { body: [] },
    ];

    // When - running
    const { requests } = await runSignOff({ answers, drafts: [] });

    // Then - nothing posted
    expect(requests).toHaveLength(6);
    expect(errors).toStrictEqual([]);
  });

  test.each([
    {
      answers: [{ status: 500 }],
      description: "main's ref can't be read",
      event: EVENT,
      reason: `GET ${API}/repos/acme/kb/git/ref/heads%2Fmain answered 500`,
    },
    {
      answers: [MAIN_REF, packageJson("jj")],
      description: "okf.signers isn't a map of signers",
      event: EVENT,
      reason:
        '`okf.signers` in package.json must map each GitHub login, no two the same but for case, to the actor it signs as, such as `{ "jjloneman": "human:jjloneman" }`.',
    },
    {
      answers: [
        MAIN_REF,
        {
          body: {
            content: Buffer.from("{}").toString("base64"),
            encoding: "base64",
            sha: "not-its-blob",
            type: "file",
          },
        },
      ],
      description: "package.json isn't its blob's text",
      event: EVENT,
      reason: "package.json on main is a symlink, or its text isn't its blob's",
    },
    {
      answers: [],
      description: "the event names no default branch",
      event: { pull_request: { head: { sha: HEAD_COMMIT }, number: 5 } },
      reason: "the event doesn't name the default branch",
    },
  ])(
    "keeps each thread's text when $description",
    async ({ answers, event, reason }) => {
      // Given - a thread for the draft's blob, in another wording
      const thread = reviewThreadNode({
        body: wordComment({
          blob: BLOB,
          commands: {
            canReply: false,
            leaveDraft: LEAVE_DRAFT,
            verify: COMMAND,
          },
          commit: HEAD_COMMIT,
          finding: DRAFT,
        }),
        threadPath: "kb/a.md",
      });

      // When - running, the signers unreadable
      const { requests } = await runSignOff({
        answers: [
          HEAD,
          threadsPage({ nodes: [thread] }),
          FILES,
          ...answers,
          { body: [] },
          { body: { id: 10 } },
        ],
        event,
      });

      // Then - why, no thread edited, and the comment gives okf verify alone
      expect(errors).toStrictEqual([
        `Couldn't read okf.signers, so each review comment keeps its steps, and the sign-off comment gives okf verify alone: ${reason}`,
      ]);

      expect(routes(requests)).not.toContain(
        "PATCH /repos/acme/kb/pulls/comments/7"
      );

      expect(requests.at(-1)?.body).toMatchObject({
        body: expect.stringContaining(
          "**To sign off,** run `okf verify` in a terminal and push."
        ) as unknown,
      });
    }
  );

  test.each([
    {
      answers: [{ status: 403 }],
      description: "the comments can't be listed",
      reason: `GET ${API}/repos/acme/kb/issues/5/comments?page=1&per_page=100 answered 403`,
    },
    {
      answers: [
        { body: [] },
        { body: { message: "Resource not accessible" }, status: 403 },
      ],
      description: "GitHub refuses the comment",
      reason: `POST ${API}/repos/acme/kb/issues/5/comments answered 403: Resource not accessible`,
    },
  ])("says so when $description", async ({ answers, reason }) => {
    // When - running, a draft whose thread GitHub took
    const { code } = await runSignOff({
      answers: [
        HEAD,
        threadsPage({ nodes: [] }),
        FILES,
        MAIN_REF,
        packageJson({}),
        { body: { id: 9 } },
        ...answers,
      ],
    });

    // Then - why, and still a pass
    expect(code).toBe(EXIT_CODES.ok);

    expect(errors).toStrictEqual([
      `Couldn't update the sign-off comment: ${reason}`,
    ]);
  });

  test("leaves the comment to a newer run when the head moved on", async () => {
    // When - the pull request's head is another commit
    const { requests } = await runSignOff({
      answers: [{ body: { head: { sha: "head2" } } }],
    });

    // Then - nothing more read or written
    expect(routes(requests)).toStrictEqual([`GET ${PULLS.replace(API, "")}/5`]);
  });
});
