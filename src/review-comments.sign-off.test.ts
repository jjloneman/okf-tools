import { describe, expect, test } from "vitest";

import { HEAD_COMMIT } from "#test/review";
import {
  CONFIG_ROUTE,
  FILES,
  MAIN,
  MAIN_REF,
  NO_CONFIG_FILE,
  packageJson,
  postedBody,
  RECORD_ROUTE,
  routes,
  STATUS,
  STATUS_ROUTE,
  UNTITLED,
  useSignOffRun,
} from "#test/review-comments-sign-off";
import { API, type FakeAnswer, HEAD } from "#test/review-run";

import { EXIT_CODES } from "./exit-codes.ts";
import { formatDraftLine, formatHeadLine } from "./sign-off-lines.ts";

/** The lines each run prints, and the run itself. */
const { errors, infos, runSignOff } = useSignOffRun();

/** The marker that ends the sign-off comment. */
const MARKER = "<!-- okf-check: sign-off-comment -->";

/**
 * GitHub's answer for a comment's edit history, the bot's alone unless given.
 */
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

describe("runReviewComments' sign-off comment", () => {
  test("posts the comment with the commands when okf.signers names anyone", async () => {
    // Given - a new draft, and a signer on `main`
    const answers: FakeAnswer[] = [
      HEAD,
      FILES,
      MAIN_REF,
      NO_CONFIG_FILE,
      packageJson({ jj: "human:jj" }),
      { body: [] },
      UNTITLED,
      { body: { id: 10 } },
      STATUS,
    ];

    // When - running
    const { code, requests } = await runSignOff({ answers });

    // Then - signers read on `main`'s commit, then the comment
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);

    expect(routes(requests)).toStrictEqual([
      "GET /repos/acme/kb/pulls/5",
      "GET /repos/acme/kb/pulls/5/files?page=1&per_page=100",
      "GET /repos/acme/kb/git/ref/heads%2Fmain",
      CONFIG_ROUTE,
      `GET /repos/acme/kb/contents/package.json?ref=${MAIN}`,
      "GET /repos/acme/kb/issues/5/comments?page=1&per_page=100",
      RECORD_ROUTE,
      "POST /repos/acme/kb/issues/5/comments",
      STATUS_ROUTE,
    ]);

    const heading = String.raw`^## 📝 1 draft to verify\n\n`;
    const signer = "`jj` needs to verify it, or leave it as a draft,";
    const leaveAll = String.raw`[\s\S]*\/okf leave-draft all`;
    const asOf = "[\\s\\S]*As of \\[`e8da364`\\]";
    const marker = String.raw`[\s\S]*<!-- okf-check: sign-off-comment -->$`;

    expect(requests[7]?.body).toStrictEqual({
      body: expect.stringMatching(
        new RegExp([heading, signer, leaveAll, asOf, marker].join(""), "u")
      ) as unknown,
    });

    expect(requests[8]?.body).toStrictEqual({
      context: "⏳ OKF drafts",
      description: "1 draft to verify or leave with /okf leave-draft.",
      state: "failure",
      target_url: "https://github.com/acme/kb/pull/5",
    });

    expect(infos).toStrictEqual([
      "Posted the sign-off comment.",
      "Posted ⏳ OKF drafts: 1 draft to verify or leave with /okf leave-draft.",
    ]);
  });

  test("edits its comment on a later page once nothing is waiting", async () => {
    // Given - two records its lines named, one settled and one removed, and
    // the comment past the first page
    const others = Array.from({ length: 100 }, (_, index) => ({
      body: "LGTM",
      id: index + 1,
      user: { login: "ann" },
    }));
    const old = [
      "Old.",
      "",
      formatDraftLine({ blob: "cccc", commit: HEAD_COMMIT, path: "kb/a.md" }),
      formatDraftLine({
        blob: "dddd",
        commit: HEAD_COMMIT,
        path: "kb/gone.md",
      }),
      formatHeadLine(HEAD_COMMIT),
      MARKER,
    ].join("\n");
    const answers: FakeAnswer[] = [
      HEAD,
      {
        body: [
          { filename: "kb/a.md", sha: "cccc" },
          { filename: "kb/gone.md", sha: "dddd", status: "removed" },
        ],
      },
      MAIN_REF,
      NO_CONFIG_FILE,
      { status: 404 },
      { body: others },
      {
        body: [
          {
            body: old,
            id: 177,
            node_id: "IC_177",
            user: { login: "github-actions[bot]" },
          },
          { body: null, id: 178, user: null },
        ],
      },
      historyPage({ body: old }),
      UNTITLED,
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
      RECORD_ROUTE,
      "PATCH /repos/acme/kb/issues/comments/177",
      STATUS_ROUTE,
    ]);

    const body = postedBody(requests);

    expect(body).toContain("✅ **Nothing to verify** at");
    expect(body).toContain("`kb/a.md`](");
    expect(body).toContain(") · ✅ no longer a draft.\n");
    expect(body).toContain(") · no longer in this pull request.\n");

    // Then - a listed line for each, the removed one at blob `0`
    expect(body).toContain(
      `<!-- okf-listed: kb%2Fa.md cccc ${HEAD_COMMIT} -->`
    );

    expect(body).toContain(
      `<!-- okf-listed: kb%2Fgone.md 0 ${HEAD_COMMIT} -->`
    );

    expect(infos).toContain("Edited the sign-off comment.");

    expect(requests.at(-1)?.body).toMatchObject({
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
      FILES,
      MAIN_REF,
      NO_CONFIG_FILE,
      { status: 404 },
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
        answers: [
          ...BEFORE,
          UNTITLED,
          { body: { id: 200 } },
          { body: {} },
          STATUS,
        ],
      });

      // Then - the new comment first, then the old one edited
      expect(errors).toStrictEqual([]);

      expect(routes(requests).slice(5)).toStrictEqual([
        "GET /repos/acme/kb/issues/5/comments?page=1&per_page=100",
        "POST /graphql",
        RECORD_ROUTE,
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
        answers: [
          ...BEFORE,
          UNTITLED,
          { body: { id: 200 } },
          { status: 403 },
          STATUS,
        ],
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
        answers: [...BEFORE, UNTITLED, { status: 403 }, STATUS],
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
          context: "⏳ OKF drafts",
          description: "Couldn't check the drafts; re-run the OKF check.",
          state: "error",
        });
      }
    );
  });
});
