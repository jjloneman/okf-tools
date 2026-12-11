import { describe, expect, test } from "vitest";

import {
  checkboxBody,
  checkboxEvent,
  SIGN_OFF_COMMENT_ID,
  TICKED_AT,
  tickedRoutes,
} from "#test/checkbox";
import { HEAD_COMMIT } from "#test/review";
import {
  COMMENTS,
  historyAnswer,
  PULL_COMMENTS,
  type RunOptions,
  useSignOff,
} from "#test/sign-off";

import { EXIT_CODES } from "./exit-codes.ts";
import { formatDraftLine } from "./sign-off-lines.ts";
import { MISSING_TICK } from "./sign-off-tick.ts";

/** The fake GitHub each test runs against. */
const HARNESS = useSignOff();

/** An edit's job environment. */
const EDIT_ENV = { GITHUB_EVENT_NAME: "issue_comment" };

/** What a run for an edit that doesn't tick the checkbox prints. */
const NOT_TICKED =
  "Nothing to do: this edit doesn't leave the sign-off comment's checkbox ticked.";

/** Run `okf sign-off` for an edit of the sign-off comment. */
function runEdit(
  params: {
    /** The edit's event. @example `checkboxEvent()` */
    event?: unknown;
  } & RunOptions = {}
): ReturnType<typeof HARNESS.run> {
  const { event = checkboxEvent(), ...options } = params;

  return HARNESS.run({
    ...options,
    env: { ...EDIT_ENV, ...options.env },
    event,
  });
}

describe("readSignOffAsk, for an edit of the sign-off comment", () => {
  test.each([
    {
      description: "an edit that leaves the checkbox unticked",
      event: checkboxEvent({
        body: checkboxBody({ isTicked: false, lines: [] }),
      }),
    },
    {
      description: "an edit of a bot's comment that isn't the sign-off comment",
      event: checkboxEvent({
        body: "- [x] **Sign off every record listed as ready**",
      }),
    },
    {
      description: "an edit of a bot's comment with no text",
      event: checkboxEvent({
        overrides: {
          comment: { id: 11, user: { type: "Bot" } },
        },
      }),
    },
    {
      description: "an edit on an issue",
      event: checkboxEvent({ overrides: { issue: { number: 5 } } }),
    },
    {
      description: "an edit on an issue whose pull_request is null",
      event: checkboxEvent({
        overrides: { issue: { number: 5, pull_request: null } },
      }),
    },
  ])("ignores $description", async ({ event }) => {
    // When - run for the edit
    const code = await runEdit({ event });

    // Then - nothing asked of GitHub, and a clean exit
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.infos).toStrictEqual([NOT_TICKED]);
    expect(HARNESS.requests).toStrictEqual([]);
  });

  test.each([
    {
      description: "no time",
      overrides: {
        comment: {
          body: checkboxBody({ isTicked: true, lines: [] }),
          id: 11,
          user: { type: "Bot" },
        },
      },
    },
    {
      description: "no pull request number",
      overrides: { issue: { number: 0, pull_request: {} } },
    },
  ])(
    "fails, asking GitHub nothing, for an edit with $description",
    async ({ overrides }) => {
      // When - run for the edit
      const code = await runEdit({ event: checkboxEvent({ overrides }) });

      // Then - why, printed, with nothing posted
      expect(code).toBe(EXIT_CODES.failure);

      expect(HARNESS.errors).toStrictEqual([
        "The edit's event needs its sender, the comment's ID and time, the pull request's number, and the default branch.",
      ]);

      expect(HARNESS.requests).toStrictEqual([]);
    }
  );
});

describe("runSignOff, for a tick of the sign-off comment's checkbox", () => {
  test("signs every record listed as ready in one commit, reacting to nothing", async () => {
    // Given - the comment listing kb/a.md's current draft, ticked by jj
    const routes = tickedRoutes({
      lines: [{ blob: HARNESS.blob("kb/a.md"), path: "kb/a.md" }],
    });

    // When - the tick's run
    const code = await runEdit({ routes });

    // Then - one commit, no comment and no reaction
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.commits).toHaveLength(1);
    expect(HARNESS.comments).toStrictEqual([]);
    expect(HARNESS.reactions).toStrictEqual([]);
  });

  test("signs what it can, and posts what it refused", async () => {
    // Given - the comment listing kb/a.md's current draft and kb/b.md's old one
    const routes = tickedRoutes({
      lines: [
        { blob: HARNESS.blob("kb/a.md"), path: "kb/a.md" },
        { blob: "bbbb", path: "kb/b.md" },
      ],
    });

    // When - the tick's run
    const code = await runEdit({ routes });

    // Then - kb/a.md signed, kb/b.md's refusal posted
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.commits).toHaveLength(1);
    expect(HARNESS.comments[0]).toContain("- `kb/b.md` changed after");
    expect(HARNESS.reactions).toStrictEqual([]);
  });

  test("refuses a record the comment listed after the tick, saying to tick again", async () => {
    // Given - the bot listing kb/a.md a second after jj ticked
    const lines = [{ blob: HARNESS.blob("kb/a.md"), path: "kb/a.md" }];
    const later = checkboxBody({ isTicked: true, lines });
    const routes = {
      ...tickedRoutes({ lines: [] }),
      "POST /graphql CommentHistory": {
        body: {
          data: {
            node: {
              author: { login: "github-actions" },
              body: later,
              createdAt: "2026-11-30T10:00:00Z",
              userContentEdits: {
                nodes: [
                  {
                    diff: later,
                    editedAt: "2026-11-30T12:00:01Z",
                    editor: { login: "github-actions" },
                  },
                  {
                    diff: checkboxBody({ isTicked: true, lines: [] }),
                    editedAt: TICKED_AT,
                    editor: { login: "jj" },
                  },
                  {
                    diff: checkboxBody({ isTicked: false, lines: [] }),
                    editedAt: "2026-11-30T10:00:00Z",
                    editor: { login: "github-actions" },
                  },
                ],
                pageInfo: { endCursor: null, hasNextPage: false },
              },
            },
          },
        },
      },
    };

    // When - the tick's run
    const code = await runEdit({ routes });

    // Then - refused, saying how to ask again
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.commits).toStrictEqual([]);

    expect(HARNESS.comments[0]).toContain(
      "after you asked, so read it, then untick the checkbox and tick it again, or post `/okf verify all`."
    );
  });

  test("says the checkbox has nothing to sign when every ready record was left", async () => {
    // Given - the comment's one ready line left by /okf leave-draft
    const line = { blob: HARNESS.blob("kb/a.md"), path: "kb/a.md" };
    const ready = formatDraftLine({ ...line, commit: HEAD_COMMIT });
    const left = formatDraftLine({
      ...line,
      commit: HEAD_COMMIT,
      left: { commentId: 9, login: "jj" },
    });
    const routes = tickedRoutes({
      edited: checkboxBody({ isTicked: true, lines: [line] }).replace(
        ready,
        left
      ),
      lines: [line],
      posted: checkboxBody({ isTicked: false, lines: [line] }).replace(
        ready,
        left
      ),
    });

    // When - the tick's run
    const code = await runEdit({ routes });

    // Then - why, posted
    expect(code).toBe(EXIT_CODES.failure);

    expect(HARNESS.comments[0]).toContain(
      "so the checkbox has nothing to sign off; to sign one off anyway, post `/okf verify <path>`"
    );
  });

  test.each([
    {
      description: "a tick that changes something else too",
      routes: tickedRoutes({
        edited: checkboxBody({ isTicked: true, lines: [] }).replace(
          "## 📝 Draft records",
          "## 📝 Draft records, thanks!"
        ),
        lines: [],
      }),
    },
  ])("ends quietly for $description", async ({ routes }) => {
    // When - the edit's run
    const code = await runEdit({ routes });

    // Then - nothing posted, signed or reacted
    expect(code).toBe(EXIT_CODES.ok);

    expect(HARNESS.infos).toStrictEqual([
      "Nothing to do: jj's edit of the sign-off comment doesn't tick its checkbox and change nothing else.",
    ]);

    expect(HARNESS.commits).toStrictEqual([]);
    expect(HARNESS.requests).not.toContain(COMMENTS);
  });

  test("ends quietly for an edit of another comment", async () => {
    // When - an edit of an older sign-off comment, not the one kept now
    const code = await runEdit({
      event: checkboxEvent({
        overrides: {
          comment: {
            body: checkboxBody({ isTicked: true, lines: [] }),
            id: SIGN_OFF_COMMENT_ID + 1,
            updated_at: TICKED_AT,
            user: { type: "Bot" },
          },
        },
      }),
      routes: tickedRoutes({ lines: [] }),
    });

    // Then - nothing posted
    expect(code).toBe(EXIT_CODES.ok);

    expect(HARNESS.infos).toStrictEqual([
      "Nothing to do: the edited comment isn't the sign-off comment the OKF check keeps now.",
    ]);

    expect(HARNESS.requests).not.toContain(COMMENTS);
  });

  test.each([
    {
      description: "the history's newest edit is from before the event's",
      routes: tickedRoutes({ editedAt: "2026-11-30T11:59:00Z", lines: [] }),
    },
    {
      description: "only someone else's edit has the event's time",
      routes: tickedRoutes({ editor: "ann", lines: [] }),
    },
    {
      description: "the sender's edit has no time",
      routes: {
        ...tickedRoutes({ lines: [] }),
        "POST /graphql CommentHistory": historyAnswer({
          body: checkboxBody({ isTicked: true, lines: [] }),
          revisions: [
            {
              diff: checkboxBody({ isTicked: true, lines: [] }),
              editedAt: null,
              editor: { login: "jj" },
            },
          ],
        }),
      },
    },
  ])(
    "refuses a tick the history doesn't show yet: $description",
    async ({ routes }) => {
      // When - the tick's run
      const code = await runEdit({ routes });

      // Then - why, posted once the signer passed
      expect(code).toBe(EXIT_CODES.failure);

      expect(HARNESS.comments).toStrictEqual([
        `**OKF sign-off for \`jj\`**: refused. ${MISSING_TICK}`,
      ]);

      expect(HARNESS.errors).toStrictEqual([MISSING_TICK]);
    }
  );

  test("refuses a tick when the history's revisions have no time", async () => {
    // Given - a history whose newest revision GitHub sent without its time
    const ticked = checkboxBody({ isTicked: true, lines: [] });
    const routes = {
      ...tickedRoutes({ lines: [] }),
      "POST /graphql CommentHistory": historyAnswer({
        body: ticked,
        revisions: [{ diff: ticked, editedAt: null, editor: null }],
      }),
    };

    // When - the tick's run
    const code = await runEdit({ routes });

    // Then - the tick taken as not shown yet
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.errors).toStrictEqual([MISSING_TICK]);
  });

  test("refuses when it can't read the sign-off comment, saying why", async () => {
    // When - GitHub can't list the conversation
    const code = await runEdit({
      routes: { [PULL_COMMENTS]: { status: 500 } },
    });

    // Then - why, posted, without the run's start
    expect(code).toBe(EXIT_CODES.failure);

    expect(HARNESS.comments[0]).toMatch(
      /refused\. Couldn't read the sign-off comment: /u
    );
  });

  test("neither comments nor signs for someone okf.signers doesn't name", async () => {
    // Given - a tick by someone with write access but no signer line
    const routes = {
      ...tickedRoutes({ editor: "ann", lines: [] }),
      "GET /repos/acme/kb/collaborators/ann/permission": {
        body: { permission: "write" },
      },
    };

    // When - their tick's run
    const code = await runEdit({
      event: checkboxEvent({
        overrides: { sender: { id: 8, login: "ann", type: "User" } },
      }),
      routes,
    });

    // Then - why, printed only
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.comments).toStrictEqual([]);
    expect(HARNESS.commits).toStrictEqual([]);
  });

  test("asks for a new tick on a re-run", async () => {
    // When - a tick's run is re-run
    const code = await runEdit({ env: { GITHUB_RUN_ATTEMPT: "2" } });

    // Then - refused, printed only
    expect(code).toBe(EXIT_CODES.failure);

    expect(HARNESS.errors).toStrictEqual([
      "This is a re-run, which keeps the first run's sender whoever re-runs it, so untick the checkbox and tick it again, or post `/okf verify all` instead.",
    ]);
  });
});
