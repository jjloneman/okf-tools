import { describe, expect, test } from "vitest";

import { useOutput } from "#test/output";
import { BLOB, changed, DRAFT, PULL_URL, reviewThread } from "#test/review";
import { NOW } from "#test/review-run";

import type { CommitStatus } from "./github-client.ts";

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
  threads: [reviewThread({})],
};

describe("writeSignOffComment", () => {
  test("posts the status linking the comment it leaves as it is", async () => {
    // Given - the comment an earlier run wrote for the same drafts
    const planned = planSignOffComment({ ...PARTS, existing: undefined });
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
      updatePullComment: () => Promise.reject(new Error("no edit")),
    };

    // When - writing it again
    const isPosted = await writeSignOffComment({ ...PARTS, client, output });

    // Then - no comment written, and the status linking the comment
    expect(isPosted).toBe(true);

    expect(statuses).toStrictEqual([
      {
        context: "OKF drafts",
        description: "1 draft waits for a sign-off or /okf leave-draft.",
        sha: COMMIT,
        state: "failure",
        targetUrl: `${PULL_URL}#issuecomment-4`,
      },
    ]);
  });
});
