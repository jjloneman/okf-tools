import { describe, expect, test } from "vitest";

import { DRAFT, HEAD_COMMIT, reviewThreadNode } from "#test/review";
import {
  COMMAND,
  FILES,
  LEAVE_DRAFT,
  MAIN,
  MAIN_REF,
  packageJson,
  routes,
  STATUS,
  STATUS_ROUTE,
  useSignOffRun,
} from "#test/review-comments-sign-off";
import { API, type FakeAnswer, HEAD, threadsPage } from "#test/review-run";

import { EXIT_CODES } from "./exit-codes.ts";
import { wordComment } from "./review-wording.ts";

/** The lines each run prints, and the run itself. */
const { errors, infos, runSignOff } = useSignOffRun();

/** The marker that ends the sign-off comment. */
const MARKER = "<!-- okf-check: sign-off-comment -->";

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
      STATUS,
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
      STATUS_ROUTE,
    ]);

    expect(requests[5]?.body).toMatchObject({
      body: expect.stringMatching(
        new RegExp(String.raw`  ${COMMAND}\n[\s\S]*  ${LEAVE_DRAFT}\n`, "u")
      ) as unknown,
    });

    const heading = String.raw`^## 📝 Draft records\n\n`;
    const count = String.raw`\*\*1 draft record\*\*,`;
    const waiting = " 1 waiting for a sign-off,";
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
            waiting,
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

    expect(requests[8]?.body).toStrictEqual({
      context: "OKF drafts",
      description: "1 draft waits for a sign-off or /okf leave-draft.",
      state: "failure",
      target_url: "https://github.com/acme/kb/pull/5",
    });

    expect(infos).toStrictEqual([
      "1 posted, 0 edited, 0 resolved, 0 annotated.",
      "Posted the sign-off comment.",
      "Posted OKF drafts: 1 draft waits for a sign-off or /okf leave-draft.",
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
      STATUS,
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
      STATUS_ROUTE,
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

    expect(requests[9]?.body).toMatchObject({
      state: "success",
      target_url: "https://github.com/acme/kb/pull/5#issuecomment-177",
    });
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
        answers: [...BEFORE, { body: { id: 200 } }, { body: {} }, STATUS],
      });

      // Then - the new comment first, then the old one edited
      expect(errors).toStrictEqual([]);

      expect(routes(requests).slice(6)).toStrictEqual([
        "GET /repos/acme/kb/issues/5/comments?page=1&per_page=100",
        "POST /graphql",
        "POST /repos/acme/kb/issues/5/comments",
        "PATCH /repos/acme/kb/issues/comments/177",
        STATUS_ROUTE,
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

    test("says so when the old one can't be edited, still posting the count", async () => {
      // When - running with a draft, the old comment's edit refused
      const { code, requests } = await runSignOff({
        answers: [...BEFORE, { body: { id: 200 } }, { status: 403 }, STATUS],
      });

      // Then - why, and the count, as the new comment is up
      expect(code).toBe(EXIT_CODES.ok);

      expect(errors).toStrictEqual([
        `Posted a new sign-off comment, but couldn't mark the old one replaced: PATCH ${API}/repos/acme/kb/issues/comments/177 answered 403`,
      ]);

      expect(requests.at(-1)?.body).toMatchObject({
        state: "failure",
        target_url: "https://github.com/acme/kb/pull/5",
      });
    });

    test.each([
      {
        answers: [...BEFORE, { status: 403 }, STATUS],
        description: "the new one can't be posted",
        reason: `POST ${API}/repos/acme/kb/issues/5/comments answered 403`,
      },
      {
        answers: [...BEFORE.slice(0, -1), { status: 502 }, STATUS],
        description: "its history can't be read",
        reason: `POST ${API}/graphql answered 502`,
      },
    ])(
      "says so when $description, posting an error",
      async ({ answers, reason }) => {
        // When - running with a draft
        const { code, requests } = await runSignOff({ answers });

        // Then - why, and the status says the run couldn't check
        expect(code).toBe(EXIT_CODES.ok);

        expect(errors).toStrictEqual([
          `Couldn't update the sign-off comment: ${reason}`,
        ]);

        expect(requests.at(-1)?.body).toStrictEqual({
          context: "OKF drafts",
          description: "Couldn't check the drafts; re-run the OKF check.",
          state: "error",
        });
      }
    );
  });
});
