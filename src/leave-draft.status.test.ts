import { describe, expect, test } from "vitest";

import {
  COMMENT_PAGE,
  EARLIER,
  type FakeComment,
  HARNESS,
  leave,
  liveComment,
  onlyA,
  ready,
  revise,
  STATUS,
} from "#test/leave-draft";
import { type FakeRoute, HEAD_SHA, PULL_COMMENTS } from "#test/sign-off";
import { wordCase } from "#test/sign-off-text";

import { EXIT_CODES } from "./exit-codes.ts";

describe("runSignOff, for /okf leave-draft's status", () => {
  test("posts success once nothing waits, and reads the comment once more", async () => {
    // Given - one record that needs a sign-off
    const comment = liveComment({ states: [ready("kb/a.md")] });

    // When - all is left
    const code = await leave({ body: "/okf leave-draft all", comment });

    // Then - one status, a success, read back twice after the first read
    expect(code).toBe(EXIT_CODES.ok);

    expect(comment.statuses).toStrictEqual([
      {
        context: "⏳ OKF drafts",
        description: "No draft is waiting to be verified.",
        state: "success",
        target_url: COMMENT_PAGE,
      },
    ]);

    expect(
      HARNESS.requests.filter((route) => route === PULL_COMMENTS)
    ).toHaveLength(3);
  });

  test("posts the count again when a comments run overwrote the comment meanwhile", async () => {
    // Given - a comments run that writes the record back as waiting once the
    // status is up
    const original = onlyA();
    const comment = liveComment({
      afterStatus: (state) => {
        if (state.body !== original) {
          revise({ body: original, comment: state });
        }
      },
      states: [ready("kb/a.md")],
    });

    // When - all is left
    const code = await leave({ body: "/okf leave-draft all", comment });

    // Then - success, then the comment's count
    expect(code).toBe(EXIT_CODES.ok);

    expect(comment.statuses).toStrictEqual([
      expect.objectContaining({ state: "success" }),
      expect.objectContaining({
        description: "1 draft to verify or leave with /okf leave-draft.",
        state: "failure",
      }),
    ]);
  });

  test("posts a count it doesn't know when someone else edited the comment meanwhile", async () => {
    // Given - someone who rewrites the comment once the status is up
    const comment = liveComment({
      afterStatus: (state) => {
        revise({
          body: state.body.replace("## 📝 Draft records", "## Ann's list"),
          comment: state,
          editor: "ann",
        });
      },
      states: [ready("kb/a.md")],
    });

    // When - all is left
    await leave({ body: "/okf leave-draft all", comment });

    // Then - success, then a failure with no count and no link
    expect(comment.statuses).toStrictEqual([
      expect.objectContaining({ state: "success" }),
      {
        context: "⏳ OKF drafts",
        description: "Drafts to verify or leave with /okf leave-draft.",
        state: "failure",
      },
    ]);
  });

  test.each([
    {
      afterEdit: (state: FakeComment) => {
        state.listAnswer = { status: 500 };
      },
      description: "the comment can't be read back",
      expected: {
        context: "⏳ OKF drafts",
        description: "Drafts to verify or leave with /okf leave-draft.",
        state: "failure",
      },
    },
    {
      afterEdit: (state: FakeComment) => {
        revise({
          body: state.body.replace(/<!-- okf-head: .* -->\n/u, ""),
          comment: state,
        });
      },
      description: "the comment read back has no head line",
      expected: {
        context: "⏳ OKF drafts",
        description: "Drafts to verify or leave with /okf leave-draft.",
        state: "failure",
        target_url: COMMENT_PAGE,
      },
    },
    {
      afterEdit: (state: FakeComment) => {
        revise({
          body: wordCase({ commitId: HEAD_SHA, files: new Map(), states: [] }),
          comment: state,
        });
      },
      description: "a comments run settled every record meanwhile",
      expected: {
        context: "⏳ OKF drafts",
        description: "No draft is waiting to be verified.",
        state: "success",
      },
    },
  ])(
    "posts what it reads back when $description",
    async ({ afterEdit, expected }) => {
      // Given - a comment that changes once the run edits it
      const comment = liveComment({ afterEdit });

      // When - kb/a.md is left
      await leave({ body: "/okf leave-draft kb/a.md", comment });

      // Then - the status as read back
      expect(comment.statuses[0]).toStrictEqual(expected);
    }
  );

  test("posts nothing when the comment read back is as of a newer head", async () => {
    // Given - a comments run for a newer push, once the run edits it
    const comment = liveComment({
      afterEdit: (state) => {
        revise({
          body: state.body.replaceAll(HEAD_SHA, "f".repeat(40)),
          comment: state,
        });
      },
    });

    // When - kb/a.md is left
    const code = await leave({ body: "/okf leave-draft kb/a.md", comment });

    // Then - left, with the status the newer run's to post
    expect(code).toBe(EXIT_CODES.ok);
    expect(comment.statuses).toStrictEqual([]);
    expect(HARNESS.reactions).toStrictEqual(["+1"]);
  });

  test("counts a record already left as done, still posting the count", async () => {
    // Given - kb/a.md left in an earlier run
    const comment = liveComment({
      states: [{ left: EARLIER, path: "kb/a.md", state: "draft" }],
    });

    // When - the signer asks again
    const code = await leave({ body: "/okf leave-draft kb/a.md", comment });

    // Then - no edit, and the status posted
    expect(code).toBe(EXIT_CODES.ok);
    expect(comment.edits).toStrictEqual([]);

    expect(comment.statuses).toStrictEqual([
      expect.objectContaining({ state: "success" }),
    ]);

    expect(HARNESS.reactions).toStrictEqual(["+1"]);
  });

  test.each([
    {
      description: "a success",
      left: ["- `kb/a.md`"],
      states: [ready("kb/a.md")],
    },
    {
      description: "a failure",
      left: ["- `kb/a.md`", "- `kb/b.md`"],
      states: [ready("kb/a.md"), ready("kb/b.md")],
    },
  ])(
    "says so when GitHub refuses $description status",
    async ({ left, states }) => {
      // Given - a status GitHub refuses
      const comment = liveComment({ states, statusAnswer: { status: 500 } });

      // When - kb/a.md is left
      const code = await leave({ body: "/okf leave-draft all", comment });

      // Then - left, but a failure, saying to ask again
      expect(code).toBe(EXIT_CODES.failure);
      expect(comment.edits).toHaveLength(1);

      expect(HARNESS.comments[0]).toBe(
        [
          "**OKF leave-draft for `jj`**",
          "",
          "Left as drafts:",
          "",
          ...left,
          "",
          "The ⏳ OKF drafts status couldn't be posted, so the merge may still wait on it; post the command again.",
        ].join("\n")
      );

      expect(HARNESS.reactions).toStrictEqual(["-1"]);
    }
  );

  test("says so when GitHub refuses the count posted again", async () => {
    // Given - a comments run overwrites the comment, then GitHub refuses
    // statuses
    const original = onlyA();
    const comment = liveComment({
      afterStatus: (state) => {
        if (state.body !== original) {
          revise({ body: original, comment: state });
        }
      },
      states: [ready("kb/a.md")],
    });
    const record = comment.routes[STATUS];
    const refusing: FakeRoute = (request) => {
      if (typeof record === "function") {
        record(request);
      }

      return comment.statuses.length === 1 ? { status: 201 } : { status: 500 };
    };

    // When - all is left
    const code = await leave({
      body: "/okf leave-draft all",
      comment,
      routes: { [STATUS]: refusing },
    });

    // Then - a failure
    expect(code).toBe(EXIT_CODES.failure);
    expect(comment.statuses).toHaveLength(2);
  });
});
