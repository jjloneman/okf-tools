import path from "node:path";
import { describe, expect, test } from "vitest";

import { useOutput } from "#test/output";
import { BLOB, DRAFT, HEAD_COMMIT, reviewThreadNode } from "#test/review";
import {
  API,
  type FakeAnswer,
  HEAD,
  NOW,
  PULLS,
  threadsPage,
  useReviewRun,
} from "#test/review-run";

import { EXIT_CODES } from "./exit-codes.ts";
import { runReviewComments } from "./review-comments.ts";
import { wordComment } from "./review-wording.ts";

/** The lines each run prints, emptied before each test, and their output. */
const { data, errors, infos, output } = useOutput();

/** The fake GitHub's runner, and each test's scratch folder. */
const { folder, runAgainst } = useReviewRun(output);

describe("runReviewComments", () => {
  test("posts, edits and resolves, reading every page", async () => {
    // Given - two pages of threads: an old one to edit, then a gone one
    const answers: FakeAnswer[] = [
      HEAD,
      threadsPage({
        cursor: "c1",
        nodes: [reviewThreadNode({ blob: "bbbb" })],
      }),
      threadsPage({
        nodes: [
          reviewThreadNode({ id: "T2" }),
          reviewThreadNode({ id: "T3", login: "someone" }),
        ],
      }),
      {
        body: [
          ...Array.from({ length: 99 }, (_, index) => ({
            filename: `x/${index}.md`,
            sha: "dddd",
          })),
          { filename: "kb/a.md", sha: "eeee" },
        ],
      },
      {
        body: [
          { filename: "kb/b.md", sha: BLOB },
          { filename: "kb/big.md", sha: null },
        ],
      },
      { body: {} },
      { body: { id: 9 } },
      { body: {} },
      { body: { data: {} } },
    ];
    const drafts = [DRAFT, { ...DRAFT, path: "kb/b.md" }];

    // When - running
    const { code, requests } = await runAgainst({ answers, drafts });

    // Then - one edit, one new comment, one release and resolve
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);

    expect(infos).toStrictEqual([
      "1 posted, 1 edited, 1 resolved, 0 annotated.",
    ]);

    expect(
      requests.map(({ method, url }) => `${method} ${url.replace(API, "")}`)
    ).toStrictEqual([
      "GET /repos/acme/kb/pulls/5",
      "POST /graphql",
      "POST /graphql",
      "GET /repos/acme/kb/pulls/5/files?page=1&per_page=100",
      "GET /repos/acme/kb/pulls/5/files?page=2&per_page=100",
      "PATCH /repos/acme/kb/pulls/comments/7",
      "POST /repos/acme/kb/pulls/5/comments",
      "PATCH /repos/acme/kb/pulls/comments/7",
      "POST /graphql",
    ]);

    expect(requests[2]?.body).toMatchObject({ variables: { cursor: "c1" } });

    expect(requests[6]?.body).toStrictEqual({
      body: wordComment({
        blob: BLOB,
        commit: HEAD_COMMIT,
        finding: drafts[1] ?? DRAFT,
      }),
      commit_id: HEAD_COMMIT,
      path: "kb/b.md",
      subject_type: "file",
    });

    expect(requests[8]?.body).toMatchObject({ variables: { id: "T1" } });
  });

  test("words a draft whose facts aren't all there as never signed off", async () => {
    // Given - a draft whose facts name no signer
    const drafts = [{ ...DRAFT, draft: { changedAt: "2026-10-03T09:05:00Z" } }];
    const answers: FakeAnswer[] = [
      HEAD,
      threadsPage({ nodes: [] }),
      { body: [{ filename: "kb/a.md", sha: BLOB }] },
      { body: { id: 9 } },
    ];

    // When - running
    const { requests } = await runAgainst({ answers, drafts });

    // Then - the comment asks for a first sign-off
    expect(requests[3]?.body).toMatchObject({
      body: expect.stringContaining(
        "> **Draft record: needs a sign-off** ·"
      ) as unknown,
    });
  });

  test("reads GitHub's URLs from the environment", async () => {
    // Given - an enterprise host
    const env = {
      GITHUB_API_URL: "https://ghe.test/api/v3",
    };

    // When - running with no drafts
    const { requests } = await runAgainst({
      answers: [HEAD, threadsPage({ nodes: [] }), { body: [] }],
      drafts: [],
      env,
    });

    // Then - both hosts used
    expect(requests.map(({ url }) => url)).toStrictEqual([
      "https://ghe.test/api/v3/repos/acme/kb/pulls/5",
      "https://ghe.test/api/graphql",
      "https://ghe.test/api/v3/repos/acme/kb/pulls/5/files?page=1&per_page=100",
    ]);
  });

  test.each([
    {
      description: "the job's server, its trailing slash dropped",
      host: "https://ghe.test",
      serverUrl: "https://ghe.test/",
      status: "modified",
    },
    {
      description: "github.com, when it's blank, for a source it removes",
      host: "https://github.com",
      serverUrl: "",
      status: "removed",
    },
  ])(
    "links a draft's cited sources into the diff, on $description",
    async ({ host, serverUrl, status }) => {
      // Given - a draft naming a source the pull request changes, beside an
      // entry that isn't a source
      const drafts = [
        {
          ...DRAFT,
          draft: { ...DRAFT.draft, change: "sources", changedBy: 1 },
          sources: [{ path: "src/a.ts", resource: "../src/a.ts" }, { path: 1 }],
        },
      ];
      const answers: FakeAnswer[] = [
        HEAD,
        threadsPage({ nodes: [] }),
        {
          body: [
            { filename: "kb/a.md", sha: BLOB },
            { filename: "src/a.ts", sha: "cccc", status },
          ],
        },
        { body: { id: 9 } },
      ];

      // When - running
      const { requests } = await runAgainst({
        answers,
        drafts,
        env: { GITHUB_SERVER_URL: serverUrl },
      });

      // Then - the source linked by its path's SHA-256, the other dropped
      expect(requests[3]?.body).toMatchObject({
        body: expect.stringContaining(
          `- **Record text:** unchanged since the base branch; [\`src/a.ts\`](${host}/acme/kb/pull/5/files#diff-072fc23b941d05af2383888f292b78e406e0e82a4a3f8ee698113dd9bcc79e5f), which the record cites, changed on this branch`
        ) as unknown,
      });
    }
  );

  test("annotates a draft whose comment GitHub refuses", async () => {
    // Given - a refused comment
    const answers: FakeAnswer[] = [
      HEAD,
      threadsPage({ nodes: [] }),
      { body: [{ filename: "kb/a.md", sha: BLOB }] },
      { body: { message: "Validation Failed" }, status: 422 },
    ];

    // When - running
    const { code } = await runAgainst({ answers });

    // Then - why, and the annotation
    expect(code).toBe(EXIT_CODES.ok);

    expect(errors).toStrictEqual([
      `Couldn't post a review comment on kb/a.md, so it's an annotation instead: POST ${PULLS}/5/comments answered 422: Validation Failed`,
    ]);

    expect(data).toStrictEqual([
      expect.stringMatching(
        /^::notice file=kb\/a\.md,line=3,title=T001 draft::/u
      ),
    ]);
  });

  test("annotates a draft whose edit GitHub refuses", async () => {
    // Given - an open thread for an older blob, whose edit fails
    const answers: FakeAnswer[] = [
      HEAD,
      threadsPage({ nodes: [reviewThreadNode({ blob: "bbbb" })] }),
      { body: [{ filename: "kb/a.md", sha: BLOB }] },
      { status: 404 },
    ];

    // When - running
    await runAgainst({ answers });

    // Then - why, and the annotation
    expect(errors).toStrictEqual([
      `Couldn't post a review comment on kb/a.md, so it's an annotation instead: PATCH ${PULLS}/comments/7 answered 404`,
    ]);

    expect(data).toHaveLength(1);
  });

  test("annotates a draft outside the diff", async () => {
    // When - the pull request doesn't change the record
    await runAgainst({
      answers: [HEAD, threadsPage({ nodes: [] }), { body: [] }],
    });

    // Then - the annotation alone
    expect(errors).toStrictEqual([]);
    expect(data).toHaveLength(1);

    expect(infos).toStrictEqual([
      "0 posted, 0 edited, 0 resolved, 1 annotated.",
    ]);
  });

  test.each([
    {
      answers: [
        HEAD,
        threadsPage({ nodes: [reviewThreadNode({})] }),
        { body: [] },
        { status: 500 },
      ],
      description: "the edit that releases it fails",
      reason: `PATCH ${PULLS}/comments/7 answered 500`,
    },
    {
      answers: [
        HEAD,
        threadsPage({ nodes: [reviewThreadNode({})] }),
        { body: [] },
        {},
        { body: { errors: [{ message: "Resource not accessible" }] } },
      ],
      description: "GitHub refuses to resolve it",
      reason: "GraphQL mutation failed: Resource not accessible",
    },
  ])("says so when $description", async ({ answers, reason }) => {
    // When - a gone draft's thread can't be resolved
    const { code } = await runAgainst({ answers, drafts: [] });

    // Then - why, and still a pass
    expect(code).toBe(EXIT_CODES.ok);

    expect(errors).toStrictEqual([
      `Couldn't resolve the review thread on kb/a.md: ${reason}`,
    ]);
  });

  test.each([
    {
      answers: [HEAD, new Error("socket hang up")],
      description: "a network failure",
      reason: `POST ${API}/graphql failed: socket hang up`,
    },
    {
      answers: [HEAD, { body: { message: "Bad credentials" }, status: 401 }],
      description: "a refused query",
      reason: `POST ${API}/graphql answered 401: Bad credentials`,
    },
    {
      answers: [{ body: "<html>Bad gateway</html>", status: 502 }],
      description: "an error page that isn't JSON",
      reason: `GET ${PULLS}/5 answered 502`,
    },
    {
      answers: [{ body: { head: { sha: "head2" } } }],
      description: "a head that moved on",
      reason: `The pull request's head moved on from ${HEAD_COMMIT}, so a newer run posts its drafts`,
    },
    {
      answers: [
        HEAD,
        { body: { data: { repository: { pullRequest: null } } } },
      ],
      description: "an answer without the threads",
      reason: "GitHub answered without the pull request's review threads",
    },
    {
      answers: [HEAD, { body: { errors: [{}] } }],
      description: "a GraphQL error with no message",
      reason: "GraphQL query failed: an unknown error",
    },
    {
      answers: [HEAD, threadsPage({ nodes: [] }), { status: 403 }],
      description: "files it can't list",
      reason: `GET ${PULLS}/5/files?page=1&per_page=100 answered 403`,
    },
  ])("annotates every draft on $description", async ({ answers, reason }) => {
    // When - the pull request can't be read
    const { code } = await runAgainst({ answers });

    // Then - why, and the annotation
    expect(code).toBe(EXIT_CODES.ok);

    expect(errors).toStrictEqual([
      typeof reason === "string"
        ? `${reason}; each draft is an annotation instead.`
        : reason,
    ]);

    expect(data).toHaveLength(1);
  });

  const failure = String.raw`^Couldn't read the event at GITHUB_EVENT_PATH:`;
  const fallback = String.raw` .*; each draft is an annotation instead\.$`;

  test.each([
    {
      description: "no token",
      env: { GITHUB_TOKEN: undefined },
      reason:
        "GITHUB_TOKEN and GITHUB_REPOSITORY must be set; each draft is an annotation instead.",
    },
    {
      description: "no repository",
      env: { GITHUB_REPOSITORY: undefined },
      reason:
        "GITHUB_TOKEN and GITHUB_REPOSITORY must be set; each draft is an annotation instead.",
    },
    {
      description: "no event",
      env: { GITHUB_EVENT_PATH: undefined },
      reason: expect.stringMatching(
        new RegExp(String.raw`${failure}${fallback}`, "u")
      ) as unknown,
    },
    {
      description: "an event for no pull request",
      env: {},
      event: { push: {} },
      reason:
        "The run isn't for a pull request; each draft is an annotation instead.",
    },
  ])("annotates every draft with $description", async (row) => {
    // When - the run can't reach the pull request
    const { requests } = await runAgainst({
      answers: [],
      env: row.env,
      event: row.event,
    });

    // Then - no request, and why
    expect(requests).toStrictEqual([]);
    expect(errors).toStrictEqual([row.reason]);
  });

  test.each([
    { description: "isn't a list", drafts: { code: "T001" } },
    { description: "holds something else", drafts: [{ code: "T001" }] },
  ])("fails on a drafts file that $description", async ({ drafts }) => {
    // When - running
    const { code, requests } = await runAgainst({ answers: [], drafts });

    // Then - a failure, and no request
    expect(code).toBe(EXIT_CODES.failure);
    expect(requests).toStrictEqual([]);

    expect(errors).toStrictEqual([
      expect.stringMatching(/isn't a list of findings/u),
    ]);
  });

  test("fails on a drafts file it can't read", async () => {
    // When - naming a file that doesn't exist
    const code = await runReviewComments({
      canReplyInThread: false,
      draftsFile: path.join(folder(), "missing.json"),
      env: {},
      fetch: () => Promise.reject(new Error("unused")),
      hasCheckbox: false,
      isSignOffComment: false,
      now: NOW,
      output,
    });

    // Then - a failure saying why
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      expect.stringMatching(/^Couldn't read .*missing\.json: /u),
    ]);
  });
});
