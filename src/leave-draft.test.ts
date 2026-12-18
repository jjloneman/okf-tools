import { describe, expect, test } from "vitest";

import {
  COMMENT_PAGE,
  EDITED_AT,
  HARNESS,
  leave,
  liveComment,
  onlyA,
  ready,
} from "#test/leave-draft";
import {
  COMMENTS,
  contentsRoute,
  HEAD_SHA,
  HISTORY,
  historyAnswer,
  PULL,
  PULL_COMMENTS,
} from "#test/sign-off";
import { PULL_URL } from "#test/sign-off-text";

import { EXIT_CODES } from "./exit-codes.ts";
import { leaveChecked, NO_ACTIONS_TOKEN } from "./leave-draft.ts";
import { NO_COMMENT } from "./sign-off-anchors.ts";
import { EDITED_COMMENT } from "./sign-off-history.ts";

describe("runSignOff, for /okf leave-draft", () => {
  test("marks a record left in the sign-off comment, and posts the count", async () => {
    // Given - two records that need a sign-off
    const comment = liveComment({});

    // When - the signer leaves kb/a.md
    const code = await leave({ body: "/okf leave-draft kb/a.md", comment });

    // Then - one edit marking it left by the asking comment, and the count of
    // the other
    expect(code).toBe(EXIT_CODES.ok);
    expect(comment.edits).toHaveLength(1);

    expect(comment.edits[0]).toContain(
      `<!-- okf-draft: kb%2Fa.md ${HARNESS.blob("kb/a.md")} ${HEAD_SHA} left jj 9 -->`
    );

    expect(comment.edits[0]).toContain(
      `left as a draft by \`jj\` ([comment](${PULL_URL}#issuecomment-9)). To verify it anyway: \`/okf verify kb/a.md\`.`
    );

    expect(comment.statuses).toStrictEqual([
      {
        context: "⏳ OKF drafts",
        description: "1 draft to verify or leave with /okf leave-draft.",
        state: "failure",
        target_url: COMMENT_PAGE,
      },
    ]);

    expect(HARNESS.commits).toStrictEqual([]);
    expect(HARNESS.comments).toStrictEqual([]);
    expect(HARNESS.reactions).toStrictEqual(["+1"]);

    expect(HARNESS.infos).toStrictEqual([
      "Posted ⏳ OKF drafts: 1 draft to verify or leave with /okf leave-draft.",
      "1 left as drafts for jj, 0 not.",
    ]);
  });

  test("leaves part of all, saying on the pull request what it didn't", async () => {
    // Given - kb/b.md's line names a blob the head no longer has
    const comment = liveComment({
      states: [
        ready("kb/a.md"),
        {
          blob: "eeee",
          isNew: false,
          path: "kb/b.md",
          state: "sign-off",
        },
      ],
    });

    // When - all is asked for
    const code = await leave({ body: "/okf leave-draft all", comment });

    // Then - kb/a.md left, the refusal posted, and a thumbs down
    expect(code).toBe(EXIT_CODES.ok);
    expect(comment.edits).toHaveLength(1);

    expect(HARNESS.comments).toStrictEqual([
      [
        "**OKF leave-draft for `jj`**",
        "",
        "Left as drafts:",
        "",
        "- `kb/a.md`",
        "",
        "Not left as drafts:",
        "",
        "- `kb/b.md` changed after the sign-off comment listed it; try again once the OKF check on the latest commit has run.",
      ].join("\n"),
    ]);

    expect(HARNESS.reactions).toStrictEqual(["-1"]);
  });

  test.each([
    {
      body: () =>
        onlyA().replace(
          "\n**Verifying says",
          `\n${"x".repeat(66_000)}\n\n**Verifying says`
        ),
      description: "the comment would grow past what GitHub takes",
      editAnswer: undefined,
      reason:
        "couldn't be marked in the sign-off comment, which would grow past what GitHub takes; leave fewer records at once.",
    },
    {
      body: () => onlyA().replace("· not verified: ", "· needs a look: "),
      description: "the comment's row isn't as the check wrote it",
      editAnswer: undefined,
      reason:
        "couldn't be marked in the sign-off comment, which isn't as the OKF check wrote it; post the command again once the OKF check has run again.",
    },
    {
      body: () => onlyA(),
      description: "GitHub refuses the edit",
      editAnswer: { status: 500 },
      reason: "couldn't be marked in the sign-off comment: ",
    },
  ])(
    "leaves nothing when $description",
    async ({ body, editAnswer, reason }) => {
      // Given - the comment
      const comment = liveComment({
        body: body(),
        ...(editAnswer === undefined ? {} : { editAnswer }),
      });

      // When - kb/a.md is asked for
      const code = await leave({ body: "/okf leave-draft kb/a.md", comment });

      // Then - not left, no status, and why
      expect(code).toBe(EXIT_CODES.failure);
      expect(comment.edits).toStrictEqual([]);
      expect(comment.statuses).toStrictEqual([]);
      expect(HARNESS.comments[0]).toContain(`- \`kb/a.md\` ${reason}`);
      expect(HARNESS.reactions).toStrictEqual(["-1"]);
    }
  );

  test("drops the folded blocks when only they keep the edit too long", async () => {
    // Given - a block under kb/a.md's row that fills the comment
    const block = [
      "  <details><summary>Why it needs verifying again</summary>",
      "",
      `  - **Reason:** "${"x".repeat(66_000)}"`,
      "",
      "  </details>",
      "",
    ].join("\n");
    const body = onlyA().replace(
      /(?<row>^- .* · not verified: .*$)/mu,
      `$<row>\n${block}`
    );
    const comment = liveComment({ body });

    expect(body).toContain(block);

    // When - kb/a.md is asked for
    const code = await leave({ body: "/okf leave-draft kb/a.md", comment });

    // Then - left, in an edit without the block
    expect(code).toBe(EXIT_CODES.ok);
    expect(comment.edits).toHaveLength(1);
    expect(comment.edits[0]).not.toContain("<details>");
    expect(comment.edits[0]).toContain("left as a draft by `jj`");
  });

  test.each([
    {
      comment: () =>
        liveComment({
          revisions: [
            {
              diff: onlyA(),
              editedAt: EDITED_AT,
              editor: { login: "github-actions" },
            },
          ],
          states: [ready("kb/a.md")],
        }),
      description: "a line shown after the person asked",
      reason:
        "was listed in the sign-off comment after you asked, so read it, then post the command again.",
    },
    {
      comment: () => liveComment({ isBlocked: true }),
      description: "a record in a repo that blocks drafts",
      reason:
        "can't merge as a draft, since this repo blocks drafts with `drafts: block` in its okf config; verify it instead.",
    },
  ])("refuses $description", async ({ comment: make, reason }) => {
    // Given - the comment
    const comment = make();

    // When - kb/a.md is asked for
    const code = await leave({ body: "/okf leave-draft kb/a.md", comment });

    // Then - refused, with no edit or status
    expect(code).toBe(EXIT_CODES.failure);
    expect(comment.edits).toStrictEqual([]);
    expect(comment.statuses).toStrictEqual([]);
    expect(HARNESS.comments[0]).toContain(`- \`kb/a.md\` ${reason}`);
  });

  test.each([
    {
      body: "/okf leave-draft",
      description: "no records",
      reason: "Name the records, or all.",
    },
    {
      body: "/okf leave-draft all",
      description: "a pull request that isn't open",
      reason: "The pull request isn't open, so there's nothing to do on it.",
      routes: {
        [PULL]: {
          body: {
            head: {
              ref: "topic",
              repo: { full_name: "acme/kb" },
              sha: HEAD_SHA,
            },
            state: "closed",
          },
        },
      },
    },
    {
      body: "/okf leave-draft all",
      description: "a run with no workflow token",
      env: { OKF_ACTIONS_TOKEN: "" },
      reason: NO_ACTIONS_TOKEN,
    },
    {
      body: "/okf leave-draft all",
      description: "a pull request with no sign-off comment",
      reason: NO_COMMENT,
      routes: { [PULL_COMMENTS]: { body: [] } },
    },
    {
      body: "/okf leave-draft all",
      description: "a sign-off comment someone else edited",
      reason: EDITED_COMMENT,
      routes: {
        [HISTORY]: historyAnswer({ author: "ann", body: onlyA() }),
      },
    },
    {
      body: "/okf leave-draft all",
      comment: () => liveComment({ commitId: "f".repeat(40) }),
      description: "a sign-off comment as of an older head",
      reason:
        "The sign-off comment lists the drafts as of an older commit than the pull request's head, so nothing was left as a draft; post the command again once the OKF check on the latest commit has run, or re-run that check if it already has.",
    },
    {
      body: "/okf leave-draft all",
      comment: () => liveComment({ states: [] }),
      description: "a sign-off comment with no draft ready",
      reason:
        "The sign-off comment lists no draft ready to leave, so there's nothing to leave as a draft.",
    },
  ])(
    "refuses $description on the pull request",
    async ({ body, comment: make, env = {}, reason, routes = {} }) => {
      // Given - the comment
      const comment = make?.() ?? liveComment({});

      // When - the signer posts the command
      const code = await leave({ body, comment, env, routes });

      // Then - why, posted and printed, with a thumbs down and no edit
      expect(code).toBe(EXIT_CODES.failure);

      expect(HARNESS.comments).toStrictEqual([
        `**OKF leave-draft for \`jj\`**: refused. ${reason}`,
      ]);

      expect(HARNESS.errors).toStrictEqual([reason]);
      expect(HARNESS.reactions).toStrictEqual(["-1"]);
      expect(comment.edits).toStrictEqual([]);
    }
  );

  test("leaves no record the comment marks to verify again", async () => {
    // Given - kb/a.md ready, and kb/b.md signed off, to verify again
    const comment = liveComment({
      states: [
        ready("kb/a.md"),
        {
          blob: HARNESS.blob("kb/b.md"),
          cited: ["src/b.ts"],
          path: "kb/b.md",
          signedOffAt: "2026-10-02T15:00:00Z",
          signedOffBy: "human:a",
          state: "renew",
        },
      ],
    });

    // When - the signer leaves all
    const code = await leave({ body: "/okf leave-draft all", comment });

    // Then - kb/a.md left, and kb/b.md's line as it was
    expect(code).toBe(EXIT_CODES.ok);

    expect(comment.edits[0]).toContain(
      `<!-- okf-draft: kb%2Fa.md ${HARNESS.blob("kb/a.md")} ${HEAD_SHA} left jj 9 -->`
    );

    expect(comment.edits[0]).toContain(
      `<!-- okf-renew: kb%2Fb.md ${HARNESS.blob("kb/b.md")} ${HEAD_SHA} -->`
    );
  });

  test("refuses when the conversation can't be read", async () => {
    // When - GitHub fails the conversation
    const code = await leave({
      body: "/okf leave-draft all",
      routes: { [PULL_COMMENTS]: { status: 500 } },
    });

    // Then - why, posted
    expect(code).toBe(EXIT_CODES.failure);

    expect(HARNESS.comments[0]).toContain(
      "refused. Couldn't read the sign-off comment: "
    );
  });

  test("refuses a record it can't read at the head", async () => {
    // When - GitHub fails the read of kb/a.md
    const code = await leave({
      body: "/okf leave-draft kb/a.md",
      routes: {
        [contentsRoute({ path: "kb/a.md", ref: HEAD_SHA })]: { status: 500 },
      },
    });

    // Then - refused
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.comments[0]).toContain("- `kb/a.md` couldn't be read");
  });

  test("prints why when it can't comment, and keeps the outcome", async () => {
    // Given - kb/b.md outdated
    const comment = liveComment({
      states: [
        ready("kb/a.md"),
        {
          blob: "eeee",
          isNew: false,
          path: "kb/b.md",
          state: "sign-off",
        },
      ],
    });

    // When - GitHub refuses the comment on a partial run
    const code = await leave({
      body: "/okf leave-draft all",
      comment,
      routes: { [COMMENTS]: { status: 403 } },
    });

    // Then - kb/a.md still left, with why printed
    expect(code).toBe(EXIT_CODES.ok);
    expect(comment.edits).toHaveLength(1);

    expect(HARNESS.errors).toStrictEqual([
      expect.stringMatching(/^Couldn't comment on the pull request: /u),
    ]);
  });
});

describe("leaveChecked", () => {
  test("refuses a login a record's line can't hold, touching nothing", async () => {
    // Given - a login with a space, which no line reads back
    const posted: string[] = [];
    const client = {
      createPullComment: (body: string) => {
        posted.push(body);

        return Promise.resolve({ isOk: true as const, value: undefined });
      },
      listPullComments: () => Promise.reject(new Error("not read")),
      readCommentHistory: () => Promise.reject(new Error("not read")),
      readFile: () => Promise.reject(new Error("not read")),
    };

    // When - it's asked to leave all
    const end = await leaveChecked({
      actions: {
        isOk: true,
        value: {
          createCommitStatus: () => Promise.reject(new Error("not posted")),
          listPullComments: () => Promise.reject(new Error("not read")),
          readCommentHistory: () => Promise.reject(new Error("not read")),
          updatePullComment: () => Promise.reject(new Error("not edited")),
        },
      },
      client,
      fullName: "acme/kb",
      output: {
        data: () => undefined,
        error: () => undefined,
        info: () => undefined,
      },
      pull: {
        isOk: true,
        value: { branch: "b", isOpen: true, repo: "acme/kb", sha: HEAD_SHA },
      },
      request: {
        askedBy: {
          askedAt: "2026-12-09T20:00:00Z",
          commentId: 9,
          kind: "comment",
        },
        command: "leave-draft",
        defaultBranch: "main",
        login: "j j",
        number: 5,
        requested: { isOk: true, value: "all" },
      },
      retry: "post the command again",
    });

    // Then - refused on the pull request, with nothing read or edited
    expect(end).toStrictEqual({ code: EXIT_CODES.failure, isAllDone: false });

    expect(posted).toStrictEqual([
      "**OKF leave-draft for `j j`**: refused. The login `j j` can't be written on a record's line in the sign-off comment, so nothing was left as a draft; run `okf verify` in a terminal, or merge the drafts another way.",
    ]);
  });
});
