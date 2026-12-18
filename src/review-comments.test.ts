import path from "node:path";
import { describe, expect, test } from "vitest";

import { useOutput } from "#test/output";
import {
  BLOB,
  DRAFT,
  HEAD_COMMIT,
  NEW_DRAFT,
  sourceChanged,
} from "#test/review";
import {
  CONFIG_ROUTE,
  EVENT,
  MAIN_REF,
  NO_CONFIG_FILE,
  packageJson,
  postedBody,
  RECORD_ROUTE,
  routes,
  STATUS,
  STATUS_ROUTE,
  UNTITLED,
} from "#test/review-comments-sign-off";
import {
  API,
  type FakeAnswer,
  HEAD,
  NOW,
  PULLS,
  useReviewRun,
} from "#test/review-run";
import { fileAnswer } from "#test/sign-off";

import { EXIT_CODES } from "./exit-codes.ts";
import { runReviewComments } from "./review-comments.ts";

/** The lines each run prints, emptied before each test, and their output. */
const { data, errors, infos, output } = useOutput();

/** The fake GitHub's runner, and each test's scratch folder. */
const { folder, runAgainst } = useReviewRun(output);

/** GitHub's answers after the files, up to the status, for a new comment. */
const POSTED: FakeAnswer[] = [
  MAIN_REF,
  NO_CONFIG_FILE,
  packageJson({ jj: "human:jj" }),
  { body: [] },
  UNTITLED,
  { body: { id: 10 } },
  STATUS,
];

/** The pull request's files: the fabricated record alone, at its blob. */
const ONE_FILE: FakeAnswer = { body: [{ filename: "kb/a.md", sha: BLOB }] };

/** How a missing event's reason begins. */
const NO_EVENT = String.raw`^Couldn't read the event at GITHUB_EVENT_PATH:`;

/** How every skip's reason ends. */
const ANNOTATIONS = String.raw` .*; the drafts stay annotations\.$`;

describe("runReviewComments", () => {
  test("posts the comment and the status, reading every page of files", async () => {
    // Given - two pages of files, the record on the first
    const answers: FakeAnswer[] = [
      HEAD,
      {
        body: [
          { filename: "kb/a.md", sha: BLOB },
          ...Array.from({ length: 99 }, (_, index) => ({
            filename: `x/${String(index)}.md`,
            sha: "dddd",
          })),
        ],
      },
      { body: [{ filename: "kb/big.md", sha: null }] },
      ...POSTED,
    ];

    // When - running
    const { code, requests } = await runAgainst({ answers, event: EVENT });

    // Then - no review comment or thread: the comment and the status alone
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);
    expect(data).toStrictEqual([]);

    expect(routes(requests)).toStrictEqual([
      "GET /repos/acme/kb/pulls/5",
      "GET /repos/acme/kb/pulls/5/files?page=1&per_page=100",
      "GET /repos/acme/kb/pulls/5/files?page=2&per_page=100",
      "GET /repos/acme/kb/git/ref/heads%2Fmain",
      CONFIG_ROUTE,
      "GET /repos/acme/kb/contents/package.json?ref=0f1e2d3c",
      "GET /repos/acme/kb/issues/5/comments?page=1&per_page=100",
      RECORD_ROUTE,
      "POST /repos/acme/kb/issues/5/comments",
      STATUS_ROUTE,
    ]);

    expect(postedBody(requests)).toContain(
      " · not verified: changed since `human:a` verified it on October 2, 2026\n"
    );

    expect(infos).toStrictEqual([
      "Posted the sign-off comment.",
      "Posted ⏳ OKF drafts: 1 draft to verify or leave with /okf leave-draft.",
    ]);
  });

  test("offers the checkbox with --sign-off-checkbox alone", async () => {
    // When - running with the checkbox
    const { requests } = await runAgainst({
      answers: [HEAD, ONE_FILE, ...POSTED],
      event: EVENT,
      hasCheckbox: true,
    });

    // Then - the comment holds the unticked box
    expect(postedBody(requests)).toContain("\n- [ ] ");
  });

  test.each([
    {
      description: "edited, as GitHub lists it modified",
      expected: " · not verified: edited in this pull request\n",
      status: "modified",
    },
    {
      description: "new, as GitHub lists it added",
      expected: " · not verified: new in this pull request\n",
      status: "added",
    },
  ])(
    "folds no facts under a draft never verified, $description",
    async ({ expected, status }) => {
      // When - running on a draft with no facts
      const { requests } = await runAgainst({
        answers: [
          HEAD,
          { body: [{ filename: "kb/a.md", sha: BLOB, status }] },
          ...POSTED,
        ],
        drafts: [NEW_DRAFT],
        event: EVENT,
      });

      // Then - its row says why it waits, with no block
      expect(postedBody(requests)).toContain(expected);
      expect(postedBody(requests)).not.toContain("<details>");
    }
  );

  test("reads GitHub's URLs from the environment", async () => {
    // Given - an enterprise host
    const env = { GITHUB_API_URL: "https://ghe.test/api/v3" };

    // When - running with no drafts, and no default branch to read
    const { requests } = await runAgainst({
      answers: [HEAD, { body: [] }, { body: [] }, STATUS],
      drafts: [],
      env,
    });

    // Then - every request on that host
    expect(requests.map(({ url }) => url)).toStrictEqual([
      "https://ghe.test/api/v3/repos/acme/kb/pulls/5",
      "https://ghe.test/api/v3/repos/acme/kb/pulls/5/files?page=1&per_page=100",
      "https://ghe.test/api/v3/repos/acme/kb/issues/5/comments?page=1&per_page=100",
      `https://ghe.test/api/v3/repos/acme/kb/statuses/${HEAD_COMMIT}`,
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
        {
          body: [
            { filename: "kb/a.md", sha: BLOB },
            { filename: "src/a.ts", sha: "cccc", status },
          ],
        },
        ...POSTED,
      ];

      // When - running
      const { requests } = await runAgainst({
        answers,
        drafts,
        env: { GITHUB_SERVER_URL: serverUrl },
        event: EVENT,
      });

      // Then - the source linked by its path's SHA-256, the other dropped,
      // in the block under the row
      expect(postedBody(requests)).toContain(
        `\n  - **Text:** same as the base branch, but [\`src/a.ts\`](${host}/acme/kb/pull/5/files#diff-072fc23b941d05af2383888f292b78e406e0e82a4a3f8ee698113dd9bcc79e5f), which it cites, changed here\n`
      );
    }
  );

  test("lists a signed-off record whose cited file changed, and no other notice", async () => {
    // Given - kb/a.md's T007 with its sign-off, and a notice it doesn't list
    const drafts = [
      sourceChanged({ cited: "src/a.ts", isSignedOff: true }),
      { ...DRAFT, code: "T008", rule: "source-renamed" },
    ];

    // When - running
    const { requests } = await runAgainst({
      answers: [
        HEAD,
        ONE_FILE,
        MAIN_REF,
        NO_CONFIG_FILE,
        packageJson({ jj: "human:jj" }),
        { body: [] },
        UNTITLED,
        { body: { id: 10 } },
        STATUS,
      ],
      drafts,
      event: EVENT,
    });

    // Then - one row, to verify it again, and nothing waiting
    expect(postedBody(requests)).toContain(
      "· verify again: `human:a` verified it on October 2, 2026, then `src/a.ts` changed."
    );

    expect(postedBody(requests)).not.toContain("not verified");
    expect(requests.at(-1)?.body).toMatchObject({ state: "success" });
  });

  test("links a draft's title, read at the head, into the diff", async () => {
    // Given - the record at the head, titled
    const titled = fileAnswer(
      "---\ntype: Decision\ntitle: How rows work\n---\n"
    );

    // When - running
    const { requests } = await runAgainst({
      answers: [
        HEAD,
        ONE_FILE,
        MAIN_REF,
        NO_CONFIG_FILE,
        packageJson({ jj: "human:jj" }),
        { body: [] },
        titled,
        { body: { id: 10 } },
        STATUS,
      ],
      event: EVENT,
    });

    // Then - the title as the row's link, then the path
    expect(postedBody(requests)).toMatch(
      /\n- \[How rows work\]\(\S+\) · `kb\/a\.md` · not verified: /u
    );
  });

  test("posts no comment for a draft outside the diff", async () => {
    // When - the pull request doesn't change the record
    const { requests } = await runAgainst({
      answers: [
        HEAD,
        { body: [] },
        MAIN_REF,
        NO_CONFIG_FILE,
        packageJson({}),
        { body: [] },
        STATUS,
      ],
      event: EVENT,
    });

    // Then - no comment, and nothing waits
    expect(errors).toStrictEqual([]);

    expect(routes(requests).slice(-2)).toStrictEqual([
      "GET /repos/acme/kb/issues/5/comments?page=1&per_page=100",
      STATUS_ROUTE,
    ]);

    expect(requests.at(-1)?.body).toMatchObject({ state: "success" });
  });

  test.each([
    {
      answers: [new Error("socket hang up")],
      description: "a network failure",
      reason: `GET ${PULLS}/5 failed: socket hang up`,
    },
    {
      answers: [{ body: { message: "Bad credentials" }, status: 401 }],
      description: "a refused read",
      reason: `GET ${PULLS}/5 answered 401: Bad credentials`,
    },
    {
      answers: [{ body: "<html>Bad gateway</html>", status: 502 }],
      description: "an error page that isn't JSON",
      reason: `GET ${PULLS}/5 answered 502`,
    },
    {
      answers: [HEAD, { status: 403 }],
      description: "files it can't list",
      reason: `GET ${PULLS}/5/files?page=1&per_page=100 answered 403`,
    },
  ])(
    "posts an error status and says why on $description",
    async ({ answers, reason }) => {
      // When - the pull request can't be read
      const { code, requests } = await runAgainst({
        answers: [...answers, STATUS],
      });

      // Then - why, and the status says the run couldn't check
      expect(code).toBe(EXIT_CODES.ok);
      expect(errors).toStrictEqual([`${reason}; the drafts stay annotations.`]);
      expect(requests.at(-1)?.body).toMatchObject({ state: "error" });
    }
  );

  test("posts nothing when the head moved on", async () => {
    // When - the pull request's head is another commit
    const { code, requests } = await runAgainst({
      answers: [{ body: { head: { sha: "head2" } } }],
    });

    // Then - why, and no status, which the newer run posts
    expect(code).toBe(EXIT_CODES.ok);
    expect(routes(requests)).toStrictEqual([`GET ${PULLS.replace(API, "")}/5`]);

    expect(errors).toStrictEqual([
      `The pull request's head moved on from ${HEAD_COMMIT}, so a newer run lists its drafts; the drafts stay annotations.`,
    ]);
  });

  test.each([
    {
      description: "no token",
      env: { GITHUB_TOKEN: undefined },
      reason:
        "GITHUB_TOKEN and GITHUB_REPOSITORY must be set; the drafts stay annotations.",
    },
    {
      description: "no repository",
      env: { GITHUB_REPOSITORY: undefined },
      reason:
        "GITHUB_TOKEN and GITHUB_REPOSITORY must be set; the drafts stay annotations.",
    },
    {
      description: "no event",
      env: { GITHUB_EVENT_PATH: undefined },
      reason: expect.stringMatching(
        new RegExp(String.raw`${NO_EVENT}${ANNOTATIONS}`, "u")
      ) as unknown,
    },
    {
      description: "an event for no pull request",
      env: {},
      event: { push: {} },
      reason: "The run isn't for a pull request; the drafts stay annotations.",
    },
  ])("says why and posts nothing with $description", async (row) => {
    // When - the run can't reach the pull request
    const { code, requests } = await runAgainst({
      answers: [],
      env: row.env,
      event: row.event,
    });

    // Then - no request, and why
    expect(code).toBe(EXIT_CODES.ok);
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
      draftsFile: path.join(folder(), "missing.json"),
      env: {},
      fetch: () => Promise.reject(new Error("unused")),
      hasCheckbox: false,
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
