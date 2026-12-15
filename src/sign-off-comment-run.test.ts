import { describe, expect, test } from "vitest";

import { useOutput } from "#test/output";
import { BLOB, changed, DRAFT, PULL_URL, sourceChanged } from "#test/review";
import { NOW } from "#test/review-run";

import type { CommitStatus, GitHubClient } from "./github-client.ts";

import { type RepoFile, toGitBlobId } from "./github-contents.ts";
import { writeSignOffComment } from "./sign-off-comment-run.ts";
import { planSignOffComment } from "./sign-off-comment.ts";

/** The lines each run prints, emptied before each test, and their output. */
const { output } = useOutput();

/** The head the run checked. */
const COMMIT = "1234567890abcdef1234567890abcdef12345678";

/** What the run writes from, past its client. */
const PARTS = {
  commitId: COMMIT,
  drafts: [DRAFT],
  files: changed([["kb/a.md", BLOB]]),
  hasCheckbox: false,
  now: NOW,
  pullUrl: PULL_URL,
  signers: ["jj"],
};

describe("writeSignOffComment", () => {
  test("posts the status linking the comment it leaves as it is", async () => {
    // Given - the comment an earlier run wrote for the same drafts
    const planned = planSignOffComment({
      ...PARTS,
      existing: undefined,
      titles: new Map(),
    });
    const body = planned.kind === "create" ? planned.body : "";
    const statuses: CommitStatus[] = [];
    const client = {
      createCommitStatus: (status: CommitStatus) => {
        statuses.push(status);

        return Promise.resolve({ isOk: true as const, value: undefined });
      },
      createPullComment: () => Promise.reject(new Error("no post")),
      listPullComments: () =>
        Promise.resolve({
          isOk: true as const,
          value: [
            { body, id: 4, login: "github-actions[bot]", nodeId: "IC_4" },
          ],
        }),
      readCommentHistory: () =>
        Promise.resolve({
          isOk: true as const,
          value: {
            author: "github-actions",
            body,
            createdAt: "2026-12-09T17:00:00Z",
            revisions: [],
          },
        }),

      // The head's package.json, which the line's cited-file check reads.
      readFile: ({
        path,
      }: {
        /** The file, from the repo root. @example "package.json" */
        path: string;
      }) =>
        Promise.resolve({
          isOk: true as const,
          value:
            path === "package.json"
              ? fileAt(JSON.stringify({ okf: { bundles: ["kb"] } }))
              : undefined,
        }),
      readObjectIds: () => Promise.reject(new Error("no objects")),
      updatePullComment: () => Promise.reject(new Error("no edit")),
    };

    // When - writing it again
    const isPosted = await writeSignOffComment({ ...PARTS, client, output });

    // Then - no comment written, and the status linking the comment
    expect(isPosted).toBe(true);

    expect(statuses).toStrictEqual([
      {
        context: "⏳ OKF drafts",
        description: "1 draft to verify or leave with /okf leave-draft.",
        sha: COMMIT,
        state: "failure",
        targetUrl: `${PULL_URL}#issuecomment-4`,
      },
    ]);
  });
});

describe("writeSignOffComment's titles", () => {
  /** A client with no comment yet, reading kb/a.md as `read` answers. */
  function useClient(read: Awaited<ReturnType<GitHubClient["readFile"]>>): {
    /** The comments it posted. @example ["## 📝 …"] */
    bodies: string[];

    /** The client. @example `client.readFile(file)` */
    client: Parameters<typeof writeSignOffComment>[0]["client"];

    /** The statuses it posted. @example [] */
    statuses: CommitStatus[];
  } {
    const bodies: string[] = [];
    const statuses: CommitStatus[] = [];

    return {
      bodies,
      client: {
        createCommitStatus: (status: CommitStatus) => {
          statuses.push(status);

          return Promise.resolve({ isOk: true as const, value: undefined });
        },
        createPullComment: (body: string) => {
          bodies.push(body);

          return Promise.resolve({ isOk: true as const, value: undefined });
        },
        listPullComments: () =>
          Promise.resolve({ isOk: true as const, value: [] }),
        readCommentHistory: () => Promise.reject(new Error("no history")),
        readFile: () => Promise.resolve(read),
        readObjectIds: () => Promise.reject(new Error("no objects")),
        updatePullComment: () => Promise.reject(new Error("no edit")),
      },
      statuses,
    };
  }

  test("links each record's title, read at the head", async () => {
    // Given - kb/a.md at the head, titled
    const text = "---\ntype: Decision\ntitle: How rows work\n---\n";
    const { bodies, client } = useClient({
      isOk: true,
      value: fileAt(text),
    });

    // When - writing the comment
    await writeSignOffComment({ ...PARTS, client, output });

    // Then - the row names the title, then the path
    expect(bodies[0]).toContain("\n- [How rows work](");
    expect(bodies[0]).toContain(") · `kb/a.md` · not verified: ");
  });

  test.each([
    { description: "a tilde", title: "~" },
    { description: "null", title: "null" },
    { description: "nothing", title: "" },
  ])(
    "starts a row with its path for a title of $description",
    async ({ title }) => {
      // Given - kb/a.md at the head, its title a YAML null
      const { bodies, client } = useClient({
        isOk: true,
        value: fileAt(`---\ntype: Decision\ntitle: ${title}\n---\n`),
      });

      // When - writing the comment
      await writeSignOffComment({ ...PARTS, client, output });

      // Then - the path alone, linked
      expect(bodies[0]).toContain("\n- [`kb/a.md`](");
    }
  );

  test("links a title quoted as null, which is text", async () => {
    // Given - kb/a.md at the head, titled the quoted string "null"
    const { bodies, client } = useClient({
      isOk: true,
      value: fileAt('---\ntype: Decision\ntitle: "null"\n---\n'),
    });

    // When - writing the comment
    await writeSignOffComment({ ...PARTS, client, output });

    // Then - the title, then the path
    expect(bodies[0]).toContain("\n- [null](");
    expect(bodies[0]).toContain(") · `kb/a.md` · not verified: ");
  });

  test("reads at most 100 records, by path", async () => {
    // Given - 101 drafts in the diff
    const paths = Array.from(
      { length: 101 },
      (_unused, index) => `kb/${String(index).padStart(3, "0")}.md`
    );
    const read: string[] = [];
    const { client } = useClient({ isOk: true, value: undefined });

    // When - writing the comment
    await writeSignOffComment({
      ...PARTS,
      client: {
        ...client,
        readFile: ({ path }) => {
          read.push(path);

          return Promise.resolve({ isOk: true, value: undefined });
        },
      },
      drafts: paths.map((path) => ({ ...DRAFT, path })),
      files: changed(paths.map((path) => [path, BLOB])),
      output,
    });

    // Then - the first 100
    expect(read).toStrictEqual(paths.slice(0, 100));
  });

  test("starts a row with its path when its file can't be used", async () => {
    // Given - kb/a.md past what the contents API sends
    const { bodies, client } = useClient({
      isOk: true,
      value: { bytes: undefined, sha: BLOB, type: "file" },
    });

    // When - writing the comment
    await writeSignOffComment({ ...PARTS, client, output });

    // Then - the path alone, linked
    expect(bodies[0]).toContain("\n- [`kb/a.md`](");
  });

  test("posts no comment and an error when a record can't be read", async () => {
    // Given - GitHub failing the read
    const { bodies, client, statuses } = useClient({
      isOk: false,
      reason: "GET … answered 502",
    });

    // When - writing the comment
    const isPosted = await writeSignOffComment({ ...PARTS, client, output });

    // Then - no comment, and the status as an error
    expect(isPosted).toBe(true);
    expect(bodies).toStrictEqual([]);
    expect(statuses.map(({ state }) => state)).toStrictEqual(["error"]);
  });

  test("posts no comment and an error when a renewal outside the diff can't be read", async () => {
    // Given - a signed-off record the pull request doesn't change, unreadable
    const { bodies, client, statuses } = useClient({
      isOk: false,
      reason: "GET … answered 502",
    });

    // When - writing the comment
    await writeSignOffComment({
      ...PARTS,
      client,
      drafts: [sourceChanged({ cited: "src/a.ts", isSignedOff: true })],
      files: changed([]),
      output,
    });

    // Then - no comment, and the status as an error
    expect(bodies).toStrictEqual([]);
    expect(statuses.map(({ state }) => state)).toStrictEqual(["error"]);
  });
});

/** kb/a.md as the contents API answers for this text. */
function fileAt(text: string): RepoFile {
  const bytes = Buffer.from(text);

  return { bytes, sha: toGitBlobId(bytes), type: "file" };
}
