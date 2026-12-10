import { describe, expect, test } from "vitest";

import { BLOB, DRAFT, PULL_URL, reviewThread } from "#test/review";

import { planReviewComments, wordComment } from "./review-plan.ts";

/** The line a comment gives to sign the fabricated record off. */
const COMMAND = "/okf verify kb/a.md";

/** The sign-off step a comment gives with the `/okf verify` line. */
const STEP =
  "post the line below as a new comment on the pull request's conversation, not as a reply here, with nothing before it; or run `okf verify` and push. The next CI run resolves this thread.";
describe("wordComment, with a /okf verify line", () => {
  test("gives the line in a code block under the sign-off step", () => {
    // When - wording a draft with the line
    const lines = wordComment({
      blob: BLOB,
      command: COMMAND,
      finding: DRAFT,
    }).split("\n");
    const step = lines.indexOf(`- **To sign off again,** ${STEP}`);

    // Then - the block, indented into the step's bullet, before the draft step
    expect(step).toBeGreaterThan(0);
    expect(lines.slice(step + 1, step + 6)).toStrictEqual([
      "",
      "  ```text",
      `  ${COMMAND}`,
      "  ```",
      expect.stringMatching(/^- \*\*To leave the record as a draft,\*\* /u),
    ]);
  });

  test("gives the line after the one step of a draft a repo blocks", () => {
    // When - wording a draft at error
    const lines = wordComment({
      blob: BLOB,
      command: COMMAND,
      finding: { ...DRAFT, severity: "error" },
    }).split("\n");
    const step = lines.findIndex((line) =>
      line.startsWith(`**What to do next:** ${STEP} This repo blocks drafts`)
    );

    // Then - the block, not indented
    expect(step).toBeGreaterThan(0);
    expect(lines.slice(step + 1, step + 5)).toStrictEqual([
      "",
      "```text",
      COMMAND,
      "```",
    ]);
  });
});

describe("planReviewComments, with a /okf verify line", () => {
  test("edits a thread for the same blob into the new wording", () => {
    // Given - a thread in the wording without the line
    const threads = [reviewThread({})];

    // When - planning with the line
    const actions = planReviewComments({
      commandFor: (path) => `/okf verify ${path}`,
      commitId: "head1",
      drafts: [DRAFT],
      files: new Map([["kb/a.md", BLOB]]),
      pullUrl: PULL_URL,
      threads,
    });

    // Then - one edit, whose text gives the line
    expect(actions).toStrictEqual([
      expect.objectContaining({
        body: expect.stringContaining(`  ${COMMAND}`) as unknown,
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
          command: COMMAND,
          finding: DRAFT,
        }),
      }),
      reviewThread({ blob: "bbbb", id: "T2", path: "kb/b.md" }),
    ];

    // When - planning with the text kept
    const actions = planReviewComments({
      commitId: "head1",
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
          command: COMMAND,
          finding: DRAFT,
        }),
      }),
    ];

    // When - planning
    const [action] = planReviewComments({
      commitId: "head1",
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
