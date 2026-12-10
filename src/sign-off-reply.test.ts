import { describe, expect, test } from "vitest";

import { RELAY_CREATED_AT, replyNode } from "#test/relay";
import { threadNode } from "#test/sign-off";

import { pickReplies, wordReplyRefusal } from "./sign-off-reply.ts";

/** The signer's account ID, as the fake relay run names it. */
const ACTOR_ID = 42;

/** Pick the replies in one thread on `kb/a.md`, for the fake relay run. */
function pickFrom(replies: readonly unknown[]): ReturnType<typeof pickReplies> {
  return pickReplies({
    actorId: ACTOR_ID,
    nodes: [threadNode({ blob: "aaaa", path: "kb/a.md", replies })],
    runCreatedAt: RELAY_CREATED_AT,
  });
}

describe("pickReplies", () => {
  test("reads a reply's command, time, ID, page and thread", () => {
    // When - picking a reply that counts
    const asks = pickFrom([replyNode({ body: "/OKF Verify\r\nThanks!" })]);

    // Then - the reply, as asked
    expect(asks).toMatchObject([
      {
        askedAt: "2026-11-30T12:00:00Z",
        command: "verify",
        commentId: 101,
        hasPaths: false,
        thread: { id: "T-kb/a.md", path: "kb/a.md" },
        url: "https://github.com/acme/kb/pull/5#discussion_r101",
      },
    ]);
  });

  test("reads a reply that names records, so it can be refused", () => {
    // When/Then - the paths are noted
    expect(
      pickFrom([replyNode({ body: "/okf leave-draft kb/b.md" })])
    ).toMatchObject([{ command: "leave-draft", hasPaths: true }]);
  });

  test("puts the replies oldest first, then by ID", () => {
    // Given - three replies across two threads, out of order
    const nodes = [
      threadNode({
        blob: "aaaa",
        path: "kb/a.md",
        replies: [
          replyNode({
            body: "/okf verify",
            databaseId: 103,
            publishedAt: "2026-11-30T12:00:02Z",
          }),
          replyNode({ body: "/okf verify", databaseId: 102 }),
        ],
      }),
      threadNode({
        blob: "bbbb",
        path: "kb/b.md",
        replies: [replyNode({ body: "/okf leave-draft", databaseId: 101 })],
      }),
    ];

    // When - picking them
    const asks = pickReplies({
      actorId: ACTOR_ID,
      nodes,
      runCreatedAt: RELAY_CREATED_AT,
    });

    // Then - by time, a tie by ID
    expect(asks.map(({ commentId }) => commentId)).toStrictEqual([
      101, 102, 103,
    ]);
  });

  test.each([
    { description: "no command", reply: replyNode({ body: "Thanks!" }) },
    {
      description: "a command after other text",
      reply: replyNode({ body: "Thanks!\n/okf verify" }),
    },
    { description: "no text", reply: replyNode({ body: undefined as never }) },
    {
      description: "no ID",
      reply: replyNode({ body: "/okf verify", databaseId: null }),
    },
    {
      description: "another person's",
      reply: replyNode({ authorId: 7, body: "/okf verify" }),
    },
    {
      description: "a bot's",
      reply: replyNode({ authorId: null, body: "/okf verify" }),
    },
    {
      description: "an edited one",
      reply: replyNode({
        body: "/okf verify",
        lastEditedAt: "2026-11-30T12:00:02Z",
      }),
    },
    {
      description: "one with no time",
      reply: replyNode({ body: "/okf verify", publishedAt: null }),
    },
    {
      description: "one with a time that isn't one",
      reply: replyNode({ body: "/okf verify", publishedAt: "soon" }),
    },
    {
      description: "one shown after the run was created",
      reply: replyNode({
        body: "/okf verify",
        publishedAt: "2026-11-30T12:00:05Z",
      }),
    },
    {
      description: "one shown over ten minutes before the run",
      reply: replyNode({
        body: "/okf verify",
        publishedAt: "2026-11-30T11:50:03Z",
      }),
    },
    {
      description: "one the app already reacted to",
      reply: replyNode({ body: "/okf verify", hasReacted: true }),
    },
  ])("leaves out $description", ({ reply }) => {
    // When/Then - nothing to answer
    expect(pickFrom([reply])).toStrictEqual([]);
  });

  test("keeps one shown exactly ten minutes before the run", () => {
    // When/Then - the window's edge counts
    expect(
      pickFrom([
        replyNode({ body: "/okf verify", publishedAt: "2026-11-30T11:50:04Z" }),
      ])
    ).toHaveLength(1);
  });

  test("leaves out a reply with no page's link, keeping the reply", () => {
    // Given - a reply whose page GitHub didn't give
    const reply = { ...(replyNode({ body: "/okf verify" }) as object), url: 3 };

    // When/Then - the reply, with no page
    expect(pickFrom([reply])).toMatchObject([{ url: undefined }]);
  });

  test.each([
    {
      description: "a thread okf didn't start",
      nodes: [{ comments: { nodes: [] }, replies: { nodes: [] } }],
    },
    {
      description: "a thread with no replies",
      nodes: [
        {
          ...(threadNode({ blob: "aaaa", path: "kb/a.md" }) as object),
          replies: null,
        },
      ],
    },
  ])("reads nothing from $description", ({ nodes }) => {
    // When/Then - nothing to answer
    expect(
      pickReplies({ actorId: ACTOR_ID, nodes, runCreatedAt: RELAY_CREATED_AT })
    ).toStrictEqual([]);
  });

  test("reads nothing when the run's time isn't one", () => {
    // When/Then - no window, so nothing counts
    expect(
      pickReplies({
        actorId: ACTOR_ID,
        nodes: [
          threadNode({
            blob: "aaaa",
            path: "kb/a.md",
            replies: [replyNode({ body: "/okf verify" })],
          }),
        ],
        runCreatedAt: "later",
      })
    ).toStrictEqual([]);
  });
});

describe("wordReplyRefusal", () => {
  test("words a record's refusal as a sign-off comment does", () => {
    // When - wording a refused sign-off
    const text = wordReplyRefusal({
      command: "verify",
      login: "jj",
      reason: { clause: "has no open draft review comment", path: "kb/a.md" },
    });

    // Then - the record and why
    expect(text).toContain("`jj`");
    expect(text).toContain("`kb/a.md` has no open draft review comment.");
  });

  test("words a run's refusal as a leave-draft comment does", () => {
    // When - wording a refused leave-draft
    const text = wordReplyRefusal({
      command: "leave-draft",
      login: "jj",
      reason: "The pull request isn't open, so there's nothing to do on it.",
    });

    // Then - the sentence, as it is
    expect(text).toContain(
      "The pull request isn't open, so there's nothing to do on it."
    );
  });
});
