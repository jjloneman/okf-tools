import { describe, expect, test } from "vitest";

import {
  createGitHubClient,
  type Fetch,
  type GitHubClient,
} from "./github-client.ts";

/** How the fake answers one request: a status and a body, or a throw. */
type FakeAnswer =
  | {
      /**
       * The body: a string as it is, anything else as JSON.
       *
       * @example `{ head: { sha: "head1" } }`
       */
      body?: unknown;

      /** The HTTP status. @example 404 */
      status?: number;
    }
  | Error;

/** One request the fake `fetch` received. */
type FakeRequest = {
  /** Its JSON body, parsed, or nothing for a `GET`. @example `{ body: "…" }` */
  body: unknown;

  /**
   * Its method and URL.
   *
   * @example "GET https://api.github.com/repos/acme/kb/pulls/5"
   */
  line: string;
};

/** Build a client on pull request 5 of `acme/kb`, against a fake GitHub. */
function fakeClient(answers: FakeAnswer[]): {
  /** The client under test. @example `createGitHubClient({ … })` */
  client: GitHubClient;

  /** Every request it has sent, in order. @example `[]` */
  requests: FakeRequest[];
} {
  const queue = [...answers];
  const requests: FakeRequest[] = [];
  const fetch: Fetch = (input, init) => {
    const body = init?.body;

    requests.push({
      body: typeof body === "string" ? (JSON.parse(body) as unknown) : body,
      line: `${init?.method ?? "GET"} ${input instanceof Request ? input.url : String(input)}`,
    });

    const answer = queue.shift() ?? {};

    if (answer instanceof Error) {
      return Promise.reject(answer);
    }

    const { body: answerBody = {}, status = 200 } = answer;

    return Promise.resolve(
      new Response(
        typeof answerBody === "string"
          ? answerBody
          : JSON.stringify(answerBody),
        { headers: { "content-type": "application/json" }, status }
      )
    );
  };

  return {
    client: createGitHubClient({
      apiUrl: "https://api.github.com",
      commitId: "head1",
      fetch,
      number: 5,
      owner: "acme",
      repo: "kb",
      token: "t",
    }),
    requests,
  };
}

describe("createGitHubClient", () => {
  test("posts a file-level comment on the head commit", async () => {
    // Given - a client
    const { client, requests } = fakeClient([{ status: 201 }]);

    // When - posting
    const outcome = await client.createFileComment({
      body: "hi",
      path: "kb/a.md",
    });

    // Then - one POST naming the file and the head
    expect(outcome).toStrictEqual({ isOk: true, value: undefined });

    expect(requests).toStrictEqual([
      {
        body: {
          body: "hi",
          commit_id: "head1",
          path: "kb/a.md",
          subject_type: "file",
        },
        line: "POST https://api.github.com/repos/acme/kb/pulls/5/comments",
      },
    ]);
  });

  test("posts a comment on the pull request's conversation", async () => {
    // Given - a client
    const { client, requests } = fakeClient([{ status: 201 }]);

    // When - posting
    const outcome = await client.createPullComment("refused");

    // Then - one POST to the pull request's issue comments
    expect(outcome).toStrictEqual({ isOk: true, value: undefined });

    expect(requests).toStrictEqual([
      {
        body: { body: "refused" },
        line: "POST https://api.github.com/repos/acme/kb/issues/5/comments",
      },
    ]);
  });

  test("reads a user's access to the repo", async () => {
    // Given - GitHub's answer for a maintainer
    const { client, requests } = fakeClient([
      { body: { permission: "write", role_name: "maintain" } },
    ]);

    // When/Then - the legacy base role
    expect(await client.readPermission("jj")).toStrictEqual({
      isOk: true,
      value: "write",
    });

    expect(requests.map(({ line }) => line)).toStrictEqual([
      "GET https://api.github.com/repos/acme/kb/collaborators/jj/permission",
    ]);
  });

  test("reads an open head's branch, repo and commit", async () => {
    // Given - the pull request's head
    const { client } = fakeClient([
      {
        body: {
          head: { ref: "topic", repo: { full_name: "acme/kb" }, sha: "head2" },
          state: "open",
        },
      },
    ]);

    // When/Then - the branch, its repo and the commit
    expect(await client.readPullHead()).toStrictEqual({
      isOk: true,
      value: { branch: "topic", isOpen: true, repo: "acme/kb", sha: "head2" },
    });
  });

  test("reads when a workflow run was created", async () => {
    // Given - the run's answer
    const { client, requests } = fakeClient([
      { body: { created_at: "2026-11-30T20:00:00Z" } },
    ]);

    // When/Then - its creation time, from its own endpoint
    expect(await client.readRunCreatedAt(7)).toStrictEqual({
      isOk: true,
      value: "2026-11-30T20:00:00Z",
    });

    expect(requests.map(({ line }) => line)).toStrictEqual([
      "GET https://api.github.com/repos/acme/kb/actions/runs/7",
    ]);
  });

  test("reads a file at a ref through the contents API", async () => {
    // Given - GitHub's answer for a file, its base64 wrapped as GitHub wraps it
    const { client, requests } = fakeClient([
      {
        body: {
          content: "YQo=\n",
          encoding: "base64",
          sha: "78981922",
          type: "file",
        },
      },
    ]);

    // When/Then - its bytes, blob and type, read at the full ref
    expect(
      await client.readFile({ path: "kb/a b.md", ref: "refs/heads/main" })
    ).toStrictEqual({
      isOk: true,
      value: { bytes: Buffer.from("a\n"), sha: "78981922", type: "file" },
    });

    expect(requests.map(({ line }) => line)).toStrictEqual([
      "GET https://api.github.com/repos/acme/kb/contents/kb%2Fa%20b.md?ref=refs%2Fheads%2Fmain",
    ]);
  });

  test.each([
    {
      answer: { body: { encoding: "none", sha: "s", type: "file" } },
      description: "a file too large to send, with no bytes",
      value: { bytes: undefined, sha: "s", type: "file" },
    },
    {
      answer: { body: { sha: "s", target: "/etc", type: "symlink" } },
      description: "a symlink out of the repo, with no bytes",
      value: { bytes: undefined, sha: "s", type: "symlink" },
    },
    {
      answer: { body: { message: "Not Found" }, status: 404 },
      description: "nothing at the path, as undefined",
      value: undefined,
    },
  ])("reads $description", async ({ answer, value }) => {
    // Given - GitHub's answer
    const { client } = fakeClient([answer]);

    // When/Then - the file as read
    expect(
      await client.readFile({ path: "kb/a.md", ref: "4c2a" })
    ).toStrictEqual({ isOk: true, value });
  });

  test("commits whole files on a branch over the head it expects", async () => {
    // Given - GitHub's answer for the new commit
    const { client, requests } = fakeClient([
      { body: { data: { createCommitOnBranch: { commit: { oid: "c0ff" } } } } },
    ]);

    // When - committing one file
    const commit = await client.createCommit({
      branch: "topic",
      expectedHeadOid: "4c2a",
      files: [{ path: "kb/a.md", text: "é\n" }],
      message: "docs(kb): 📝 verify 1 record\n\n- A (a.md)",
    });

    // Then - the new commit, from one mutation naming the branch and head
    expect(commit).toStrictEqual({ isOk: true, value: "c0ff" });

    expect(requests[0]?.body).toMatchObject({
      variables: {
        input: {
          branch: { branchName: "topic", repositoryNameWithOwner: "acme/kb" },
          expectedHeadOid: "4c2a",
          fileChanges: {
            additions: [
              {
                contents: Buffer.from("é\n").toString("base64"),
                path: "kb/a.md",
              },
            ],
          },
          message: {
            body: "- A (a.md)",
            headline: "docs(kb): 📝 verify 1 record",
          },
        },
      },
    });
  });

  test("edits a comment and resolves a thread", async () => {
    // Given - a client
    const { client, requests } = fakeClient([{}, { body: { data: {} } }]);

    // When - editing, then resolving
    await client.updateComment({ body: "new", commentId: 7 });
    await client.resolveThread("T1");

    // Then - a PATCH, then the mutation with the thread's ID
    expect(requests.map(({ line }) => line)).toStrictEqual([
      "PATCH https://api.github.com/repos/acme/kb/pulls/comments/7",
      "POST https://api.github.com/graphql",
    ]);

    expect(requests[1]?.body).toMatchObject({ variables: { id: "T1" } });
  });

  test("edits a comment on the conversation", async () => {
    // Given - a client
    const { client, requests } = fakeClient([{}]);

    // When - editing
    const edited = await client.updatePullComment({
      body: "new",
      commentId: 7,
    });

    // Then - a PATCH of the issue comment
    expect(edited).toStrictEqual({ isOk: true, value: undefined });

    expect(requests.map(({ line }) => line)).toStrictEqual([
      "PATCH https://api.github.com/repos/acme/kb/issues/comments/7",
    ]);

    expect(requests[0]?.body).toStrictEqual({ body: "new" });
  });

  test("reads the head, and every page of files, skipping one with no blob, and noting one removed", async () => {
    // Given - a full page of files, then a short one
    const { client, requests } = fakeClient([
      {
        body: {
          head: { ref: "topic", repo: null, sha: "head2" },
          state: "closed",
        },
      },
      {
        body: Array.from({ length: 100 }, (_, index) => ({
          filename: `x/${index}.md`,
          sha: "dddd",
        })),
      },
      {
        body: [
          { filename: "kb/big.md", sha: null },
          { filename: "kb/gone.md", sha: "eeee", status: "removed" },
        ],
      },
    ]);

    // When - reading both
    const head = await client.readPullHead();
    const files = await client.listFiles();

    // Then - a closed head whose repo is gone, 101 files, one removed, and two pages read
    expect(head).toStrictEqual({
      isOk: true,
      value: { branch: "topic", isOpen: false, repo: undefined, sha: "head2" },
    });

    expect(files.isOk && files.value.blobs.size).toBe(101);

    expect(files.isOk && [...files.value.removed]).toStrictEqual([
      "kb/gone.md",
    ]);

    expect(requests.map(({ line }) => line).slice(1)).toStrictEqual([
      "GET https://api.github.com/repos/acme/kb/pulls/5/files?page=1&per_page=100",
      "GET https://api.github.com/repos/acme/kb/pulls/5/files?page=2&per_page=100",
    ]);
  });

  test("reads every page of review threads", async () => {
    // Given - two pages
    const page = (nodes: unknown[], cursor?: string): FakeAnswer => ({
      body: {
        data: {
          repository: {
            pullRequest: {
              reviewThreads: {
                nodes,
                pageInfo: {
                  endCursor: cursor ?? null,
                  hasNextPage: cursor !== undefined,
                },
              },
            },
          },
        },
      },
    });
    const { client, requests } = fakeClient([
      page([{ id: "T1" }], "c1"),
      page([{ id: "T2" }]),
    ]);

    // When - reading them
    const threads = await client.readReviewThreads();

    // Then - both nodes, the second page read from the cursor
    expect(threads).toStrictEqual({
      isOk: true,
      value: [{ id: "T1" }, { id: "T2" }],
    });

    expect(requests[1]?.body).toMatchObject({ variables: { cursor: "c1" } });
  });

  test("reads a comment's every page of edit history, newest first", async () => {
    // Given - two pages, the second with a revision whose fields GitHub left out
    const page = (nodes: unknown[], cursor?: string): FakeAnswer => ({
      body: {
        data: {
          node: {
            author: { login: "github-actions" },
            body: "Now.",
            createdAt: "2026-12-10T10:00:00Z",
            userContentEdits: {
              nodes,
              pageInfo: {
                endCursor: cursor ?? null,
                hasNextPage: cursor !== undefined,
              },
            },
          },
        },
      },
    });
    const { client, requests } = fakeClient([
      page(
        [
          {
            diff: "Now.",
            editedAt: "2026-12-10T11:00:00Z",
            editor: { login: "github-actions" },
          },
        ],
        "c1"
      ),
      page([{ diff: null, editedAt: null, editor: null }]),
    ]);

    // When - reading it
    const history = await client.readCommentHistory("IC_1");

    // Then - both revisions, the second page read from the cursor
    expect(history).toStrictEqual({
      isOk: true,
      value: {
        author: "github-actions",
        body: "Now.",
        createdAt: "2026-12-10T10:00:00Z",
        revisions: [
          {
            body: "Now.",
            editedAt: "2026-12-10T11:00:00Z",
            editor: "github-actions",
          },
          { body: undefined, editedAt: undefined, editor: undefined },
        ],
      },
    });

    expect(requests[0]?.body).toMatchObject({ variables: { id: "IC_1" } });
    expect(requests[1]?.body).toMatchObject({ variables: { cursor: "c1" } });
  });

  test("reads each object's ID by expression, nothing for a missing one", async () => {
    // Given - a blob, a missing path, and an expression asked for twice
    const { client, requests } = fakeClient([
      {
        body: {
          data: { repository: { o0: { oid: "b1" }, o1: null } },
        },
      },
    ]);

    // When - reading them
    const ids = await client.readObjectIds([
      "c1:a.ts",
      "c1:gone.ts",
      "c1:a.ts",
    ]);

    // Then - one query, each expression passed as a variable
    expect(ids).toStrictEqual({
      isOk: true,
      value: new Map([
        ["c1:a.ts", "b1"],
        ["c1:gone.ts", undefined],
      ]),
    });

    expect(requests).toHaveLength(1);

    expect(requests[0]?.body).toMatchObject({
      variables: { e0: "c1:a.ts", e1: "c1:gone.ts", name: "kb", owner: "acme" },
    });
  });

  test("reads more objects than one query takes in several queries", async () => {
    // Given - 101 expressions, each answered with nothing
    const expressions = Array.from(
      { length: 101 },
      (_, index) => `c1:f${String(index)}`
    );
    const first = Object.fromEntries(
      expressions.slice(0, 100).map((_, index) => [`o${String(index)}`, null])
    );
    const { client, requests } = fakeClient([
      { body: { data: { repository: first } } },
      { body: { data: { repository: { o0: null } } } },
    ]);

    // When - reading them
    const ids = await client.readObjectIds(expressions);

    // Then - a second query for the last one
    expect(requests).toHaveLength(2);

    expect(requests[1]?.body).toMatchObject({ variables: { e0: "c1:f100" } });

    expect(ids.isOk).toBe(true);
  });

  test.each([
    {
      answers: [{ body: { message: "Not Found" }, status: 404 }],
      call: (client: GitHubClient) => client.readPullHead(),
      description: "a refused request, with GitHub's message",
      reason:
        "GET https://api.github.com/repos/acme/kb/pulls/5 answered 404: Not Found",
    },
    {
      answers: [{ body: "<html>Bad gateway</html>", status: 502 }],
      call: (client: GitHubClient) => client.readPullHead(),
      description: "an error page that isn't JSON",
      reason: "GET https://api.github.com/repos/acme/kb/pulls/5 answered 502",
    },
    {
      answers: [new Error("socket hang up")],
      call: (client: GitHubClient) => client.readPullHead(),
      description: "a network failure",
      reason:
        "GET https://api.github.com/repos/acme/kb/pulls/5 failed: socket hang up",
    },
    {
      answers: [{ body: { errors: [{ message: "Bad" }, {}] } }],
      call: (client: GitHubClient) => client.readReviewThreads(),
      description: "a failed query",
      reason: "GraphQL query failed: Bad; an unknown error",
    },
    {
      answers: [{ body: { errors: [{ message: "Resource not accessible" }] } }],
      call: (client: GitHubClient) => client.resolveThread("T1"),
      description: "a failed mutation",
      reason: "GraphQL mutation failed: Resource not accessible",
    },
    {
      answers: [{ body: { data: { repository: { pullRequest: null } } } }],
      call: (client: GitHubClient) => client.readReviewThreads(),
      description: "an answer without the threads",
      reason: "GitHub answered without the pull request's review threads",
    },
    {
      answers: [{ body: [{ name: "a.md", sha: "s", type: "file" }] }],
      call: (client: GitHubClient) =>
        client.readFile({ path: "kb", ref: "4c2a" }),
      description: "a folder where a file was asked for",
      reason: "kb is a folder, not a file",
    },
    {
      answers: [{ body: { message: "Server Error" }, status: 500 }],
      call: (client: GitHubClient) =>
        client.readFile({ path: "kb/a.md", ref: "4c2a" }),
      description: "a file it can't read",
      reason:
        "GET https://api.github.com/repos/acme/kb/contents/kb%2Fa.md?ref=4c2a answered 500: Server Error",
    },
    {
      answers: [{ body: { data: { createCommitOnBranch: null } } }],
      call: (client: GitHubClient) =>
        client.createCommit({
          branch: "topic",
          expectedHeadOid: "4c2a",
          files: [],
          message: "m",
        }),
      description: "a commit answer without the commit",
      reason: "GitHub answered without the new commit",
    },
    {
      answers: [{ body: { data: { repository: { o0: { id: "x" } } } } }],
      call: (client: GitHubClient) => client.readObjectIds(["c1:a.ts"]),
      description: "an object answer without its ID",
      reason: "GitHub answered without the object for c1:a.ts",
    },
    {
      answers: [{ body: { data: { node: null } } }],
      call: (client: GitHubClient) => client.readCommentHistory("IC_1"),
      description: "a comment answer without its history",
      reason: "GitHub answered without the sign-off comment's edit history",
    },
    {
      answers: [
        {
          body: {
            data: {
              node: {
                body: "",
                userContentEdits: {
                  nodes: [],
                  pageInfo: { endCursor: null, hasNextPage: true },
                },
              },
            },
          },
        },
      ],
      call: (client: GitHubClient) => client.readCommentHistory("IC_1"),
      description: "a history page that says more follow but not where",
      reason: "GitHub answered without the sign-off comment's edit history",
    },
    {
      answers: [{ body: { data: { repository: null } } }],
      call: (client: GitHubClient) => client.readObjectIds(["c1:a.ts"]),
      description: "an object answer with no repository",
      reason:
        "GitHub answered with no repository acme/kb, as for a token that can't read it",
    },
  ])("says why on $description", async ({ answers, call, reason }) => {
    // When - the call fails
    const { client } = fakeClient(answers);

    // Then - the reason
    expect(await call(client)).toStrictEqual({ isOk: false, reason });
  });
});
