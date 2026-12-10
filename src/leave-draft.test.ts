import { describe, expect, test } from "vitest";

import {
  COMMENT_URL,
  commentEvent,
  COMMENTS,
  contentsRoute,
  type FakeAnswer,
  GRAPHQL,
  HEAD_SHA,
  PULL,
  REPLY,
  RESOLVE,
  threadNode,
  threadsAnswer,
  useSignOff,
} from "#test/sign-off";

import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";

/** The fake GitHub each test runs against. */
const HARNESS = useSignOff();

/** A comment run's environment. */
const COMMENT_ENV = { GITHUB_EVENT_NAME: "issue_comment" };

/** The reply a run posts for `jj`, by the comment `COMMENT_URL`. */
const REPLY_TEXT = [
  `📝 Leaving this record as a draft on purpose, as \`jj\` asked in [this comment](${COMMENT_URL}).`,
  "",
  "The list of drafts on the conversation, if there is one, shows it after the next CI run.",
].join("\n");

/** Run a `/okf leave-draft` comment, over the given routes. */
function leave(params: {
  /** The comment's text. @example "/okf leave-draft all" */
  body: string;

  /** The event, when not a plain comment's. @example `commentEvent(…)` */
  event?: unknown;

  /** Answers by route, over the defaults. @example `{}` */
  routes?: Record<string, FakeAnswer>;
}): Promise<ExitCode> {
  const { body, event = commentEvent({ body }), routes = {} } = params;

  return HARNESS.run({ env: COMMENT_ENV, event, routes });
}

/** The threads route, answering with the given nodes. */
function threads(...nodes: unknown[]): Record<string, FakeAnswer> {
  return { [GRAPHQL]: { body: threadsAnswer(nodes) } };
}

describe("runSignOff, for /okf leave-draft", () => {
  test("replies in a record's thread and resolves it, reacting with a thumbs up", async () => {
    // When - the signer leaves kb/a.md
    const code = await leave({ body: "/okf leave-draft kb/a.md" });

    // Then - one reply naming them, the thread resolved, nothing committed
    expect(code).toBe(EXIT_CODES.ok);

    expect(HARNESS.replies).toStrictEqual([
      { body: REPLY_TEXT, threadId: "T-kb/a.md" },
    ]);

    expect(HARNESS.resolved).toStrictEqual(["T-kb/a.md"]);
    expect(HARNESS.commits).toStrictEqual([]);
    expect(HARNESS.comments).toStrictEqual([]);
    expect(HARNESS.reactions).toStrictEqual(["+1"]);
    expect(HARNESS.infos).toStrictEqual(["1 left as drafts for jj, 0 not."]);
  });

  test("leaves part of all, saying on the pull request what it didn't", async () => {
    // When - all is asked for, with kb/b.md outdated
    const code = await leave({ body: "/okf leave-draft all" });

    // Then - kb/a.md left, the refusal posted, and a thumbs down
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.resolved).toStrictEqual(["T-kb/a.md"]);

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
        "- `kb/b.md` changed after its review comment was posted; try again once the OKF check on the latest commit has run.",
      ].join("\n"),
    ]);

    expect(HARNESS.reactions).toStrictEqual(["-1"]);
  });

  test("only resolves a thread that already holds the note", async () => {
    // Given - kb/a.md's thread, replied in by a run that couldn't resolve it
    const routes = threads(
      threadNode({
        blob: HARNESS.blob("kb/a.md"),
        lastBody: REPLY_TEXT,
        path: "kb/a.md",
      })
    );

    // When - the signer asks again
    const code = await leave({ body: "/okf leave-draft kb/a.md", routes });

    // Then - no second reply, and the thread resolved
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.replies).toStrictEqual([]);
    expect(HARNESS.resolved).toStrictEqual(["T-kb/a.md"]);
  });

  test("counts a record already left as done, touching nothing", async () => {
    // Given - kb/a.md's thread at its blob, resolved
    const routes = threads(
      threadNode({
        blob: HARNESS.blob("kb/a.md"),
        isResolved: true,
        path: "kb/a.md",
      })
    );

    // When - the signer asks for it
    const code = await leave({ body: "/okf leave-draft kb/a.md", routes });

    // Then - left, with no call to GitHub's threads
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.replies).toStrictEqual([]);
    expect(HARNESS.resolved).toStrictEqual([]);
    expect(HARNESS.reactions).toStrictEqual(["+1"]);
  });

  test("says on the conversation when the event gives no link to the comment", async () => {
    // Given - a comment whose event has no page
    const event = commentEvent({
      body: "/okf leave-draft kb/a.md",
      overrides: {
        comment: {
          body: "/okf leave-draft kb/a.md",
          created_at: "2026-11-30T12:00:00Z",
          id: 9,
          user: { id: 42, login: "jj" },
        },
      },
    });

    // When - the signer asks
    await leave({ body: "", event });

    // Then - the reply says where without a link
    expect(HARNESS.replies[0]?.body).toContain(
      "as `jj` asked on the conversation."
    );
  });

  test.each([
    {
      body: "/okf leave-draft",
      description: "no records",
      reason: "Name the records, or all.",
      routes: {},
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
      description: "no open draft review comment",
      reason:
        "The pull request has no open draft review comment, so there's nothing to leave as a draft.",
      routes: threads(),
    },
  ])(
    "refuses $description on the pull request",
    async ({ body, reason, routes }) => {
      // When - the signer posts the command
      const code = await leave({ body, routes });

      // Then - why, posted and printed, with a thumbs down
      expect(code).toBe(EXIT_CODES.failure);

      expect(HARNESS.comments).toStrictEqual([
        `**OKF leave-draft for \`jj\`**: refused. ${reason}`,
      ]);

      expect(HARNESS.errors).toStrictEqual([reason]);
      expect(HARNESS.reactions).toStrictEqual(["-1"]);
      expect(HARNESS.resolved).toStrictEqual([]);
    }
  );

  test("refuses when the review threads can't be read", async () => {
    // When - GitHub fails the threads query
    const code = await leave({
      body: "/okf leave-draft all",
      routes: { [GRAPHQL]: { status: 500 } },
    });

    // Then - why, posted
    expect(code).toBe(EXIT_CODES.failure);

    expect(HARNESS.comments[0]).toContain(
      "refused. Couldn't read the review threads: "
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

    // Then - refused, with nothing resolved
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.resolved).toStrictEqual([]);
    expect(HARNESS.comments[0]).toContain("- `kb/a.md` couldn't be read");
  });

  test.each([
    {
      description: "the reply",
      expected: "- `kb/a.md` couldn't be replied to in its review comment: ",
      resolved: [],
      routes: { [REPLY]: { status: 500 } },
    },
    {
      description: "the resolve",
      expected:
        "- `kb/a.md` got the note, but its review comment couldn't be resolved: ",
      resolved: ["T-kb/a.md"],
      routes: { [RESOLVE]: { status: 500 } },
    },
  ])(
    "says to ask again when GitHub fails $description",
    async ({ expected, resolved, routes }) => {
      // When - GitHub fails the call
      const code = await leave({ body: "/okf leave-draft kb/a.md", routes });

      // Then - not left, saying to post the command again
      expect(code).toBe(EXIT_CODES.failure);
      expect(HARNESS.resolved).toStrictEqual(resolved);
      expect(HARNESS.comments[0]).toContain(expected);
      expect(HARNESS.comments[0]).toMatch(/; post the command again\.$/u);
      expect(HARNESS.reactions).toStrictEqual(["-1"]);
    }
  );

  test("prints why when it can't comment, and keeps the outcome", async () => {
    // When - GitHub refuses the comment on a partial run
    const code = await leave({
      body: "/okf leave-draft all",
      routes: { [COMMENTS]: { status: 403 } },
    });

    // Then - kb/a.md still left, with why printed
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.resolved).toStrictEqual(["T-kb/a.md"]);

    expect(HARNESS.errors).toStrictEqual([
      expect.stringMatching(/^Couldn't comment on the pull request: /u),
    ]);
  });
});
