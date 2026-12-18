import { describe, expect, test } from "vitest";

import { HEAD_COMMIT } from "#test/review";
import {
  EVENT,
  FILES,
  MAIN_REF,
  NO_CONFIG_FILE,
  packageJson,
  postedBody,
  routes,
  STATUS,
  STATUS_ROUTE,
  UNTITLED,
  useSignOffRun,
} from "#test/review-comments-sign-off";
import { API, type FakeAnswer, HEAD } from "#test/review-run";

import { EXIT_CODES } from "./exit-codes.ts";

/** The lines each run prints, and the run itself. */
const { errors, runSignOff } = useSignOffRun();

describe("runReviewComments, when nothing posts or a read fails", () => {
  test("posts no comment on a pull request that never had a draft", async () => {
    // Given - no drafts or files
    const answers: FakeAnswer[] = [
      HEAD,
      { body: [] },
      MAIN_REF,
      NO_CONFIG_FILE,
      packageJson({ jj: "human:jj" }),
      { body: [] },
      STATUS,
    ];

    // When - running
    const { requests } = await runSignOff({ answers, drafts: [] });

    // Then - no comment, but a passing status with no link
    expect(routes(requests).slice(5)).toStrictEqual([
      "GET /repos/acme/kb/issues/5/comments?page=1&per_page=100",
      STATUS_ROUTE,
    ]);

    expect(requests[6]?.body).toStrictEqual({
      context: "⏳ OKF drafts",
      description: "No draft is waiting to be verified.",
      state: "success",
    });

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
      answers: [MAIN_REF, NO_CONFIG_FILE, packageJson("jj")],
      description: "okf.signers isn't a map of signers",
      event: EVENT,
      reason:
        '`okf.signers` in package.json must map each GitHub login, no two the same but for case, to the actor it signs as, such as `{ "jjloneman": "human:jjloneman" }`.',
    },
    {
      answers: [
        MAIN_REF,
        NO_CONFIG_FILE,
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
      reason: "package.json is a symlink, or its text isn't its blob's.",
    },
    {
      answers: [],
      description: "the event names no default branch",
      event: { pull_request: { head: { sha: HEAD_COMMIT }, number: 5 } },
      reason: "the event doesn't name the default branch",
    },
  ])(
    "gives okf verify alone when $description",
    async ({ answers, event, reason }) => {
      // When - running, the signers unreadable
      const { requests } = await runSignOff({
        answers: [
          HEAD,
          FILES,
          ...answers,
          { body: [] },
          UNTITLED,
          { body: { id: 10 } },
          STATUS,
        ],
        event,
      });

      // Then - why, and the comment gives okf verify alone
      expect(errors).toStrictEqual([
        `Couldn't read the default branch's signers, so the sign-off comment gives okf verify alone: ${reason}`,
      ]);

      expect(postedBody(requests)).toContain(
        "**To verify,** run `okf verify` in a terminal and push."
      );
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
        UNTITLED,
        { body: { message: "Resource not accessible" }, status: 403 },
      ],
      description: "GitHub refuses the comment",
      reason: `POST ${API}/repos/acme/kb/issues/5/comments answered 403: Resource not accessible`,
    },
  ])("says so when $description", async ({ answers, reason }) => {
    // When - running on a draft
    const { code } = await runSignOff({
      answers: [
        HEAD,
        FILES,
        MAIN_REF,
        NO_CONFIG_FILE,
        packageJson({}),
        ...answers,
        STATUS,
      ],
    });

    // Then - why, and still a pass
    expect(code).toBe(EXIT_CODES.ok);

    expect(errors).toStrictEqual([
      `Couldn't update the sign-off comment: ${reason}`,
    ]);
  });

  test.each([
    {
      answers: [{ status: 502 }],
      description: "the pull request can't be read",
      route: "GET /repos/acme/kb/pulls/5",
    },
    {
      answers: [HEAD, { status: 502 }],
      description: "the files can't be read",
      route: "GET /repos/acme/kb/pulls/5/files?page=1&per_page=100",
    },
  ])("posts an error status when $description", async ({ answers, route }) => {
    // When - running, the read refused
    const { code, requests } = await runSignOff({
      answers: [...answers, STATUS],
    });

    // Then - the status says it couldn't check
    expect(code).toBe(EXIT_CODES.ok);

    expect(routes(requests).slice(-2)).toStrictEqual([route, STATUS_ROUTE]);

    expect(requests.at(-1)?.body).toMatchObject({ state: "error" });
  });

  test("fails the run when GitHub refuses the error status", async () => {
    // When - the pull request and the status both refused
    const { code } = await runSignOff({
      answers: [{ status: 502 }, { status: 403 }],
    });

    // Then - a failure, and why
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toContain(
      `Couldn't post the ⏳ OKF drafts status: POST ${API}/repos/acme/kb/statuses/${HEAD_COMMIT} answered 403`
    );
  });

  test("fails the run when GitHub refuses the counted status", async () => {
    // When - running a draft, the status refused
    const { code } = await runSignOff({
      answers: [
        HEAD,
        FILES,
        MAIN_REF,
        NO_CONFIG_FILE,
        packageJson({}),
        { body: [] },
        UNTITLED,
        { body: { id: 10 } },
        { status: 403 },
      ],
    });

    // Then - a failure
    expect(code).toBe(EXIT_CODES.failure);
  });
});
