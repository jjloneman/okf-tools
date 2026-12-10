import { describe, expect, test } from "vitest";

import {
  BLOB,
  COMMANDS,
  DRAFT,
  HEAD_COMMIT,
  PULL_URL,
  reviewThread,
} from "#test/review";

import { planReviewComments } from "./review-plan.ts";
import { wordComment } from "./review-wording.ts";

describe("planReviewComments, with comment lines", () => {
  test("edits a thread for the same blob into the new wording", () => {
    // Given - a thread in the wording without the line
    const threads = [reviewThread({})];

    // When - planning with the line
    const actions = planReviewComments({
      commandFor: () => COMMANDS,
      commitId: HEAD_COMMIT,
      drafts: [DRAFT],
      files: new Map([["kb/a.md", BLOB]]),
      pullUrl: PULL_URL,
      threads,
    });

    // Then - one edit, whose text gives the line
    expect(actions).toStrictEqual([
      expect.objectContaining({
        body: expect.stringContaining(`  ${COMMANDS.verify}`) as unknown,
        kind: "update",
      }),
    ]);
  });

  test("keeps a thread's text for the same blob when told to", () => {
    // Given - a thread whose wording differs from what a run would write
    const threads = [
      reviewThread({
        commentBody: wordComment({
          blob: BLOB,
          commands: COMMANDS,
          commit: HEAD_COMMIT,
          finding: DRAFT,
        }),
      }),
      reviewThread({ blob: "bbbb", id: "T2", path: "kb/b.md" }),
    ];

    // When - planning with the text kept
    const actions = planReviewComments({
      commitId: HEAD_COMMIT,
      drafts: [DRAFT, { ...DRAFT, path: "kb/b.md" }],
      files: new Map([
        ["kb/a.md", BLOB],
        ["kb/b.md", BLOB],
      ]),
      pullUrl: PULL_URL,
      shouldKeepText: true,
      threads,
    });

    // Then - only the thread for another blob is edited, without the line
    expect(actions).toStrictEqual([
      expect.objectContaining({
        body: expect.not.stringContaining("/okf verify") as unknown,
        kind: "update",
      }),
    ]);
  });

  test("leaves the line out of a resolved thread's original report", () => {
    // Given - an open thread with the line, whose draft is gone
    const threads = [
      reviewThread({
        commentBody: wordComment({
          blob: BLOB,
          commands: COMMANDS,
          commit: HEAD_COMMIT,
          finding: DRAFT,
        }),
      }),
    ];

    // When - planning
    const [action] = planReviewComments({
      commitId: HEAD_COMMIT,
      drafts: [],
      files: new Map([["kb/a.md", "cccc"]]),
      pullUrl: PULL_URL,
      threads,
    });

    // Then - resolved, its report cut before the steps
    expect(action?.kind).toBe("resolve");

    expect(action).toStrictEqual(
      expect.objectContaining({
        body: expect.not.stringContaining("/okf verify") as unknown,
      })
    );
  });
});
