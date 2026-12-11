import { describe, expect, test } from "vitest";

import { relayEvent, replyNode, replyReactionRoute } from "#test/relay";
import { record } from "#test/repo";
import {
  commentRoutes,
  COMMIT,
  contentsRoute,
  type FakeRoute,
  GRAPHQL,
  HEAD_SHA,
  HISTORY,
  OBJECT_IDS,
  PERMISSION,
  PULL,
  PULL_COMMENTS,
  REPLY,
  RESOLVE,
  type RunOptions,
  threadNode,
  threadsAnswer,
  useSignOff,
} from "#test/sign-off";

import { EXIT_CODES } from "./exit-codes.ts";
import { toGitBlobId } from "./github-contents.ts";
import { DRAFT_NOTE } from "./review-wording.ts";
import { NO_COMMENT } from "./sign-off-anchors.ts";

/** The fake GitHub each test runs against. */
const HARNESS = useSignOff();

/** A relay run's job environment. */
const RELAY_ENV = { GITHUB_EVENT_NAME: "workflow_run" };

/** The thread on `kb/b.md`, whose blob the head no longer holds. */
const OUTDATED_BLOB = "eeee";

/** A route GitHub refuses the first time, and answers after. */
function failFirst(): FakeRoute {
  let calls = 0;

  return () => {
    calls += 1;

    return calls === 1 ? { status: 500 } : { body: { data: {} } };
  };
}

/** Run `okf sign-off` for a relay run, over the threads given. */
function runReplies(params: {
  /** The review thread nodes GitHub answers. @example `[threadNode(…)]` */
  nodes: readonly unknown[];

  /** The rest of the run's options. @example `{ routes: {} }` */
  options?: RunOptions;
}): ReturnType<typeof HARNESS.run> {
  const { nodes, options = {} } = params;

  return HARNESS.run({
    ...options,
    env: RELAY_ENV,
    event: options.event ?? relayEvent(),
    routes: {
      [GRAPHQL]: { body: threadsAnswer(nodes) },
      ...options.routes,
    },
  });
}

/** The current thread on `kb/a.md`, holding the replies given. */
function threadA(replies: readonly unknown[]): unknown {
  return threadNode({
    blob: HARNESS.blob("kb/a.md"),
    path: "kb/a.md",
    replies,
  });
}

/** The outdated thread on `kb/b.md`, holding the replies given. */
function threadB(replies: readonly unknown[]): unknown {
  return threadNode({ blob: OUTDATED_BLOB, path: "kb/b.md", replies });
}

describe("answerReplies, for /okf verify", () => {
  test("signs the thread's record off, and reacts with a thumbs up", async () => {
    // Given - a reply in the current draft's thread, beside a person's thread
    const nodes = [
      threadA([replyNode({ body: "/okf verify\nLooks right." })]),
      {
        comments: { nodes: [{ author: { login: "ann" }, body: "A note." }] },
        id: "T-note",
        isResolved: false,
      },
    ];

    // When - the relay's run answers it
    const code = await runReplies({ nodes });

    // Then - one commit, a thumbs up, and nothing said in the thread
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.commits).toHaveLength(1);
    expect(HARNESS.replyReactions).toStrictEqual(["101 +1"]);
    expect(HARNESS.replies).toStrictEqual([]);
    expect(HARNESS.reactions).toStrictEqual([]);
    expect(HARNESS.infos).toStrictEqual(["1 of 1 replies done for jj."]);
  });

  test("signs two threads' records in one commit, refusing the outdated one in its thread", async () => {
    // Given - a reply in each thread, the outdated one later
    const nodes = [
      threadA([replyNode({ body: "/okf verify" })]),
      threadB([
        replyNode({
          body: "/okf verify",
          databaseId: 102,
          publishedAt: "2026-11-30T12:00:01Z",
        }),
      ]),
    ];

    // When - the relay's run answers both
    const code = await runReplies({ nodes });

    // Then - kb/a.md signed, kb/b.md refused in its own thread
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.commits).toHaveLength(1);
    expect(HARNESS.replyReactions).toStrictEqual(["101 +1", "102 -1"]);
    expect(HARNESS.replies).toHaveLength(1);
    expect(HARNESS.replies[0]?.threadId).toBe("T-kb/b.md");
    expect(HARNESS.replies[0]?.body).toContain("`kb/b.md`");
    expect(HARNESS.infos).toStrictEqual(["1 of 2 replies done for jj."]);
  });

  test("refuses a reply that names records, in its thread", async () => {
    // Given - a reply that names a record
    const nodes = [threadA([replyNode({ body: "/okf verify kb/b.md" })])];

    // When - the relay's run answers it
    const code = await runReplies({ nodes });

    // Then - nothing signed, and why, in the thread
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.commits).toStrictEqual([]);
    expect(HARNESS.replyReactions).toStrictEqual(["101 -1"]);
    expect(HARNESS.replies[0]?.threadId).toBe("T-kb/a.md");

    expect(HARNESS.replies[0]?.body).toContain(
      "but a reply asks for its own thread's record alone, so reply with just `/okf verify`"
    );
  });

  test("refuses a record the signing refuses", async () => {
    // Given - a thread whose record isn't one, at the blob the head holds
    const bytes = "not a record\n";
    const nodes = [
      threadNode({
        blob: toGitBlobId(Buffer.from(bytes)),
        path: "kb/a.md",
        replies: [replyNode({ body: "/okf verify" })],
      }),
    ];

    // When - the relay's run answers it
    const code = await runReplies({
      nodes,
      options: { files: { "kb/a.md": bytes } },
    });

    // Then - nothing committed, and why, in the thread
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.commits).toStrictEqual([]);
    expect(HARNESS.replyReactions).toStrictEqual(["101 -1"]);
    expect(HARNESS.replies[0]?.body).toContain("`kb/a.md`");
  });

  test.each([
    {
      description: "someone else edited",
      node: { editor: "ann" },
      reason: "has no open draft review comment",
    },
    {
      description: "the bot edited after the reply",
      node: { editor: "github-actions", lastEditedAt: "2026-11-30T12:00:01Z" },
      reason:
        "has a review comment posted or edited after you asked, so read it, then reply in the review thread again",
    },
    {
      description: "GitHub gives no time for",
      node: { createdAt: null },
      reason:
        "has a review comment posted or edited after you asked, so read it, then reply in the review thread again",
    },
  ])(
    "refuses, in its thread, a reply in a thread $description",
    async ({ node, reason }) => {
      // Given - a reply in the current draft's thread
      const nodes = [
        threadNode({
          blob: HARNESS.blob("kb/a.md"),
          path: "kb/a.md",
          replies: [replyNode({ body: "/okf verify" })],
          ...node,
        }),
      ];

      // When - the relay's run answers it
      const code = await runReplies({ nodes });

      // Then - nothing committed, and why, in the thread
      expect(code).toBe(EXIT_CODES.failure);
      expect(HARNESS.commits).toStrictEqual([]);
      expect(HARNESS.replies[0]?.body).toContain(reason);
    }
  );

  test("refuses a record whose cited file changed after its thread's comment, in its thread", async () => {
    // Given - a reply in the thread of a draft citing a file that changed
    const bytes = record([
      "type: Decision",
      'title: "A"',
      "status: draft",
      "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
      "sources:",
      "  - id: x",
      "    resource: ../src/x.ts",
    ]);
    const nodes = [
      threadNode({
        blob: toGitBlobId(Buffer.from(bytes)),
        path: "kb/a.md",
        replies: [replyNode({ body: "/okf verify" })],
      }),
    ];
    const objects = { o0: { oid: "c" }, o1: { oid: "x1" }, o2: { oid: "x2" } };

    // When - the relay's run answers it
    const code = await runReplies({
      nodes,
      options: {
        files: { "kb/a.md": bytes },
        routes: {
          ...commentRoutes({
            lines: [{ blob: toGitBlobId(Buffer.from(bytes)), path: "kb/a.md" }],
          }),
          [OBJECT_IDS]: { body: { data: { repository: objects } } },
        },
      },
    });

    // Then - nothing committed, and the changed file named in the thread
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.commits).toStrictEqual([]);
    expect(HARNESS.replyReactions).toStrictEqual(["101 -1"]);

    expect(HARNESS.replies[0]?.body).toContain(
      "cites `src/x.ts`, which changed"
    );
  });

  test.each([
    {
      description: "the sign-off comment doesn't list",
      reason: "isn't listed as ready to sign off in the sign-off comment",
      routes: commentRoutes({ lines: [] }),
    },
    {
      description: "there's no sign-off comment for",
      reason: NO_COMMENT,
      routes: { [PULL_COMMENTS]: { body: [] } },
    },
  ])(
    "refuses, in its thread, a record $description",
    async ({ reason, routes }) => {
      // Given - a reply in the current draft's open thread
      const nodes = [threadA([replyNode({ body: "/okf verify" })])];

      // When - the relay's run answers it
      const code = await runReplies({ nodes, options: { routes } });

      // Then - nothing committed, and why, in the thread
      expect(code).toBe(EXIT_CODES.failure);
      expect(HARNESS.commits).toStrictEqual([]);
      expect(HARNESS.replyReactions).toStrictEqual(["101 -1"]);
      expect(HARNESS.replies[0]?.body).toContain(reason);
    }
  );

  test.each([
    {
      description: "the commit is refused",
      options: { routes: { [COMMIT]: { status: 500 } } },
      pattern: /Couldn't commit the sign-off/u,
    },
    {
      description: "the record can't be read",
      options: {
        routes: {
          [contentsRoute({ path: "kb/a.md", ref: HEAD_SHA })]: { status: 500 },
        },
      },
      pattern: /couldn't be read/u,
    },
    {
      description: "the head's config can't be read",
      options: { files: { "package.json": undefined } },
      pattern: /package\.json/u,
    },
  ])("refuses every reply to sign when $description", async (row) => {
    // Given - a reply to sign
    const nodes = [threadA([replyNode({ body: "/okf verify" })])];

    // When - the relay's run answers it
    const code = await runReplies({ nodes, options: row.options });

    // Then - why, in the thread
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.replyReactions).toStrictEqual(["101 -1"]);
    expect(HARNESS.replies[0]?.body).toMatch(row.pattern);
  });

  test("refuses every reply when the pull request can't be read", async () => {
    // Given - two replies, and a pull request GitHub won't give
    const nodes = [
      threadA([
        replyNode({ body: "/okf verify" }),
        replyNode({ body: "/okf leave-draft", databaseId: 102 }),
      ]),
    ];

    // When - the relay's run answers them
    const code = await runReplies({
      nodes,
      options: { routes: { [PULL]: { status: 404 } } },
    });

    // Then - each refused in its thread, with nothing done
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.commits).toStrictEqual([]);
    expect(HARNESS.resolved).toStrictEqual([]);
    expect(HARNESS.replyReactions).toStrictEqual(["101 -1", "102 -1"]);
    expect(HARNESS.replies).toHaveLength(2);
    expect(HARNESS.replies[0]?.body).toMatch(/Couldn't read the pull request/u);
  });

  test("prints why GitHub refused the thread reply and the reaction", async () => {
    // Given - a refused reply, and GitHub refusing both answers
    const nodes = [threadA([replyNode({ body: "/okf verify kb/a.md" })])];

    // When - the relay's run answers it
    const code = await runReplies({
      nodes,
      options: {
        routes: {
          [REPLY]: { status: 500 },
          [replyReactionRoute(101)]: { status: 403 },
        },
      },
    });

    // Then - the refusal and both failures, printed
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.errors).toHaveLength(3);
    expect(HARNESS.errors[1]).toMatch(/^Couldn't reply in the thread: /u);

    expect(HARNESS.errors[2]).toMatch(
      /^Couldn't react to the reply, so a later run may answer it again: /u
    );
  });
});

describe("answerReplies, for /okf leave-draft", () => {
  test("leaves the record as a draft once, for two replies asking it", async () => {
    // Given - two replies asking to leave the same record
    const nodes = [
      threadA([
        replyNode({ body: "/okf leave-draft\nNot ready." }),
        replyNode({
          body: "/okf leave-draft",
          databaseId: 102,
          publishedAt: "2026-11-30T12:00:01Z",
        }),
      ]),
    ];

    // When - the relay's run answers them
    const code = await runReplies({ nodes });

    // Then - one note and one resolve, linking the first reply, and two thumbs up
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.commits).toStrictEqual([]);
    expect(HARNESS.resolved).toStrictEqual(["T-kb/a.md"]);
    expect(HARNESS.replies).toHaveLength(1);
    expect(HARNESS.replies[0]?.body).toContain("#discussion_r101");
    expect(HARNESS.replyReactions).toStrictEqual(["101 +1", "102 +1"]);

    // Then - and the sign-off comment, which only a sign-off reads, unread
    expect(HARNESS.requests).not.toContain(HISTORY);
  });

  test("does neither to a record one run is asked both to sign and to leave", async () => {
    // Given - a /okf verify reply, then a /okf leave-draft one, on one record
    const nodes = [
      threadA([
        replyNode({ body: "/okf verify" }),
        replyNode({
          body: "/okf leave-draft\nChanged my mind.",
          databaseId: 102,
          publishedAt: "2026-11-30T12:00:02Z",
        }),
      ]),
    ];

    // When - one relay run answers both
    const code = await runReplies({ nodes });

    // Then - no commit, no resolve, and each reply refused in the thread
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.commits).toStrictEqual([]);
    expect(HARNESS.resolved).toStrictEqual([]);
    expect(HARNESS.replyReactions).toStrictEqual(["101 -1", "102 -1"]);
    expect(HARNESS.replies).toHaveLength(2);

    expect(HARNESS.replies[1]?.body).toContain(
      "so it was neither signed off nor left as a draft; reply again with just the one you mean"
    );
  });

  test("only resolves a thread that already holds the note", async () => {
    // Given - an open thread a run replied in but couldn't resolve
    const nodes = [
      threadNode({
        blob: HARNESS.blob("kb/a.md"),
        lastBody: `${DRAFT_NOTE}, as \`jj\` asked in an earlier reply.`,
        path: "kb/a.md",
        replies: [replyNode({ body: "/okf leave-draft" })],
      }),
    ];

    // When - the relay's run answers the reply
    const code = await runReplies({ nodes });

    // Then - no second note, and the thread resolved
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.replies).toStrictEqual([]);
    expect(HARNESS.resolved).toStrictEqual(["T-kb/a.md"]);
  });

  test("counts a record already left as done", async () => {
    // Given - a resolved thread with the note, and a reply in it
    const nodes = [
      threadNode({
        blob: HARNESS.blob("kb/a.md"),
        isResolved: true,
        lastBody: `${DRAFT_NOTE}, as jj asked.`,
        path: "kb/a.md",
        replies: [replyNode({ body: "/okf leave-draft" })],
      }),
    ];

    // When - the relay's run answers it
    const code = await runReplies({ nodes });

    // Then - nothing to do, and a thumbs up
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.resolved).toStrictEqual([]);
    expect(HARNESS.replyReactions).toStrictEqual(["101 +1"]);
  });

  test.each([
    {
      description: "an outdated thread",
      nodes: () => [threadB([replyNode({ body: "/okf leave-draft" })])],
      options: {},
      pattern: /changed after its review comment was posted/u,
    },
    {
      description: "a record the head no longer holds",
      nodes: () => [threadA([replyNode({ body: "/okf leave-draft" })])],
      options: { files: { "kb/a.md": undefined } },
      pattern: /`kb\/a\.md`/u,
    },
    {
      description: "a thread GitHub won't resolve",
      nodes: () => [threadA([replyNode({ body: "/okf leave-draft" })])],
      options: { routes: { [RESOLVE]: { status: 500 } } },
      pattern: /couldn't be resolved/u,
    },
    {
      description: "a thread GitHub won't take the note in",
      nodes: () => [threadA([replyNode({ body: "/okf leave-draft" })])],
      options: { routes: { [REPLY]: failFirst() } },
      pattern: /couldn't be replied to in its review comment/u,
    },
  ])("refuses $description, in its thread", async (row) => {
    // When - the relay's run answers the reply
    const code = await runReplies({ nodes: row.nodes(), options: row.options });

    // Then - why, in the thread, and a thumbs down
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.replyReactions).toStrictEqual(["101 -1"]);
    expect(HARNESS.replies.at(-1)?.body).toMatch(row.pattern);
  });
});

describe("runSignOff, for a relay run", () => {
  test("ends quietly when no reply asks anything", async () => {
    // Given - only replies that don't count
    const nodes = [
      threadA([
        replyNode({ body: "Thanks!" }),
        replyNode({ authorId: 7, body: "/okf verify", databaseId: 102 }),
      ]),
    ];

    // When - the relay's run looks
    const code = await runReplies({ nodes });

    // Then - nothing posted, reacted or committed
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.replies).toStrictEqual([]);
    expect(HARNESS.replyReactions).toStrictEqual([]);
    expect(HARNESS.commits).toStrictEqual([]);

    expect(HARNESS.infos).toStrictEqual([
      "Nothing to do: jj has no new /okf verify or /okf leave-draft reply in a review thread okf started.",
    ]);
  });

  test("fails when the threads can't be read", async () => {
    // When - GitHub won't give the threads
    const code = await runReplies({
      nodes: [],
      options: { routes: { [GRAPHQL]: { status: 500 } } },
    });

    // Then - why, printed
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.errors[0]).toMatch(/^Couldn't read the review threads: /u);
  });

  test("fails for someone who can't sign, answering nothing", async () => {
    // Given - a reply from someone with read access
    const nodes = [threadA([replyNode({ body: "/okf verify" })])];

    // When - the relay's run answers it
    const code = await runReplies({
      nodes,
      options: { routes: { [PERMISSION]: { body: { permission: "read" } } } },
    });

    // Then - nothing posted or reacted
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.replies).toStrictEqual([]);
    expect(HARNESS.replyReactions).toStrictEqual([]);
    expect(HARNESS.commits).toStrictEqual([]);
  });
});
