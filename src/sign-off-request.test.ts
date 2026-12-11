import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";

import {
  commentEvent,
  commentRoutes,
  COMMENTS,
  PERMISSION,
  REACTION,
  RUN,
  type RunOptions,
  SHOWN_AT,
  signOffBody,
  useSignOff,
} from "#test/sign-off";

import { EXIT_CODES } from "./exit-codes.ts";
import { readPath } from "./json.ts";
import {
  formatThreadCommands,
  OKF_COMMANDS,
  readSignOffAsk,
} from "./sign-off-request.ts";

/** The fake GitHub each test runs against. */
const HARNESS = useSignOff();

/** A comment's job environment. */
const COMMENT_ENV = { GITHUB_EVENT_NAME: "issue_comment" };

/** What a comment's run that ignores it prints. */
const IGNORED =
  "Nothing to do: this isn't a new /okf verify or /okf leave-draft comment on a pull request.";

/** The reason a comment's event missing a field fails with. */
const MISSING_FIELD =
  "The comment's event needs its author, its ID and time, the pull request's number, and the default branch.";

/** Run `okf sign-off` for an `issue_comment` event. */
function runComment(params: {
  /**
   * The comment's event.
   *
   * @example `commentEvent({ body: "/okf verify all" })`
   */
  event: unknown;

  /** The rest of the run's options. @example `{ routes: {} }` */
  options?: RunOptions;
}): ReturnType<typeof HARNESS.run> {
  const { event, options = {} } = params;

  return HARNESS.run({ ...options, env: COMMENT_ENV, event });
}

describe("readSignOffAsk, for a comment", () => {
  test.each([
    {
      description: "a comment with no command",
      event: commentEvent({ body: "Looks good to me." }),
    },
    {
      description: "a command run into a word",
      event: commentEvent({ body: "/okf verifyall" }),
    },
    {
      description: "a leave-draft command run into a word",
      event: commentEvent({ body: "/okf leave-draftall" }),
    },
    {
      description: "a command after a space",
      event: commentEvent({ body: " /okf leave-draft all" }),
    },
    {
      description: "an edited comment",
      event: commentEvent({
        body: "/okf verify all",
        overrides: { action: "edited" },
      }),
    },
    {
      description: "a comment on an issue",
      event: commentEvent({
        body: "/okf verify all",
        overrides: { issue: { number: 5 } },
      }),
    },
    {
      description: "a comment on an issue whose pull_request is null",
      event: commentEvent({
        body: "/okf verify all",
        overrides: { issue: { number: 5, pull_request: null } },
      }),
    },
    {
      description: "a comment with no body",
      event: commentEvent({ body: "", overrides: { comment: { id: 9 } } }),
    },
  ])("ignores $description", async ({ event }) => {
    // When - run for the comment
    const code = await runComment({ event });

    // Then - nothing asked of GitHub, and a clean exit
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.infos).toStrictEqual([IGNORED]);
    expect(HARNESS.requests).toStrictEqual([]);
  });

  test.each([
    {
      description: "its author missing",
      event: commentEvent({
        body: "/okf verify all",
        overrides: {
          comment: { body: "/okf verify all", created_at: "x", id: 9 },
        },
      }),
      reason: MISSING_FIELD,
    },
    {
      description: "no pull request number",
      event: commentEvent({
        body: "/okf verify all",
        overrides: { issue: { number: 0, pull_request: {} } },
      }),
      reason: MISSING_FIELD,
    },
    {
      description: "an author who isn't the sender",
      event: commentEvent({
        body: "/okf verify all",
        overrides: { sender: { id: 7, login: "jj" } },
      }),
      reason:
        "The comment's author isn't the event's sender, so it does nothing.",
    },
  ])("fails, asking GitHub nothing, for $description", async (row) => {
    // When - run for the comment
    const code = await runComment({ event: row.event });

    // Then - a failure printed, with nothing posted
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.errors).toStrictEqual([row.reason]);
    expect(HARNESS.requests).toStrictEqual([]);
  });

  test("fails when the event can't be read", async () => {
    // When - run for a comment with no event file
    const code = await HARNESS.run({
      env: { ...COMMENT_ENV, GITHUB_EVENT_PATH: "/nowhere/event.json" },
    });

    // Then - why, printed
    expect(code).toBe(EXIT_CODES.failure);

    expect(HARNESS.errors[0]).toMatch(
      /^Couldn't read the event at GITHUB_EVENT_PATH: /u
    );
  });
});

describe("runSignOff, for a comment", () => {
  test.each([
    { body: "/okf verify all", description: "all" },
    { body: "/OKF Verify kb/a.md\r\nThanks!", description: "a path" },
    { body: "/okf verify kb/a.md\rThanks!", description: "a path, then a CR" },
    { body: "/okf verify `kb/a.md`", description: "a path set as code" },
  ])(
    "signs the current draft for $description, reacting with a thumbs up",
    async ({ body }) => {
      // Given - a sign-off comment listing only kb/a.md's current draft
      const routes = commentRoutes({
        lines: [{ blob: HARNESS.blob("kb/a.md"), path: "kb/a.md" }],
      });

      // When - the signer asks in a comment
      const code = await runComment({
        event: commentEvent({ body }),
        options: { routes },
      });

      // Then - signed, with no comment, a thumbs up, and the run never read
      expect(code).toBe(EXIT_CODES.ok);
      expect(HARNESS.commits).toHaveLength(1);
      expect(HARNESS.comments).toStrictEqual([]);
      expect(HARNESS.reactions).toStrictEqual(["+1"]);
      expect(HARNESS.requests).not.toContain(RUN);
    }
  );

  test("reads records set as one code span", async () => {
    // When - two records are asked for in one code span
    const code = await runComment({
      event: commentEvent({ body: "/okf verify `kb/a.md, kb/b.md`" }),
    });

    // Then - each read as its own path: one signed, the outdated one refused
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.commits).toHaveLength(1);
    expect(HARNESS.comments[0]).toContain("- `kb/b.md` changed after");
  });

  test("signs part, reacting with a thumbs down beside the refusals", async () => {
    // When - all is asked for, with one draft outdated
    const code = await runComment({
      event: commentEvent({ body: "/okf verify all" }),
    });

    // Then - the current one signed, the refusal posted, and a thumbs down
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.commits).toHaveLength(1);
    expect(HARNESS.comments).toHaveLength(1);
    expect(HARNESS.reactions).toStrictEqual(["-1"]);
  });

  test.each([
    {
      body: "/okf verify",
      description: "no records",
      reason: "Name the records, or all.",
    },
    {
      body: "/okf verify all, kb/a.md",
      description: "records and all",
      reason: "Name records, or all, not both.",
    },
  ])(
    "refuses $description on the pull request, once the signer is checked",
    async ({ body, reason }) => {
      // When - the signer posts the command
      const code = await runComment({ event: commentEvent({ body }) });

      // Then - why, posted, with a thumbs down
      expect(code).toBe(EXIT_CODES.failure);

      expect(HARNESS.comments).toStrictEqual([
        `**OKF sign-off for \`jj\`**: refused. ${reason}`,
      ]);

      expect(HARNESS.reactions).toStrictEqual(["-1"]);
      expect(HARNESS.requests).toContain(PERMISSION);
    }
  );

  test("refuses a draft the sign-off comment listed after the command, asking to post it again", async () => {
    // Given - the sign-off comment, which listed the draft only after the command was posted
    const lines = [{ blob: HARNESS.blob("kb/a.md"), path: "kb/a.md" }];
    const routes = commentRoutes({
      lines,
      revisions: [
        {
          diff: signOffBody(lines),
          editedAt: "2026-11-30T12:00:01Z",
          editor: { login: "github-actions" },
        },
        {
          diff: signOffBody([]),
          editedAt: SHOWN_AT,
          editor: { login: "github-actions" },
        },
      ],
    });

    // When - the signer asks for it
    const code = await runComment({
      event: commentEvent({ body: "/okf verify kb/a.md" }),
      options: { routes },
    });

    // Then - refused, saying to post the command again
    expect(code).toBe(EXIT_CODES.failure);

    expect(HARNESS.comments[0]).toContain(
      "after you asked, so read it, then post the command again."
    );

    expect(HARNESS.reactions).toStrictEqual(["-1"]);
  });

  test("neither comments nor reacts for someone okf.signers doesn't name", async () => {
    // Given - a command from someone with write access but no signer line
    const event = commentEvent({
      body: "/okf verify all",
      overrides: {
        comment: {
          body: "/okf verify all",
          created_at: "2026-11-30T12:00:00Z",
          id: 9,
          user: { id: 8, login: "ann" },
        },
        sender: { id: 8, login: "ann" },
      },
    });
    const routes = {
      "GET /repos/acme/kb/collaborators/ann/permission": {
        body: { permission: "write" },
      },
    };

    // When - the run reads it
    const code = await runComment({ event, options: { routes } });

    // Then - why, printed only
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.comments).toStrictEqual([]);
    expect(HARNESS.reactions).toStrictEqual([]);
    expect(HARNESS.requests).not.toContain(COMMENTS);
  });

  test("asks for the command again on a re-run", async () => {
    // When - a comment's run is re-run
    const code = await HARNESS.run({
      env: { ...COMMENT_ENV, GITHUB_RUN_ATTEMPT: "2" },
      event: commentEvent({ body: "/okf verify all" }),
    });

    // Then - refused, printed only
    expect(code).toBe(EXIT_CODES.failure);

    expect(HARNESS.errors).toStrictEqual([
      "This is a re-run, which keeps the first run's sender whoever re-runs it, so post the command again instead.",
    ]);

    expect(HARNESS.reactions).toStrictEqual([]);
  });

  test("says so when it can't react, and keeps the outcome", async () => {
    // When - GitHub refuses the reaction to a sign-off that worked
    const code = await runComment({
      event: commentEvent({ body: "/okf verify kb/a.md" }),
      options: { routes: { [REACTION]: { status: 403 } } },
    });

    // Then - signed, with why the reaction failed printed
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.commits).toHaveLength(1);
    expect(HARNESS.errors).toHaveLength(1);
    expect(HARNESS.errors[0]).toMatch(/^Couldn't react to the comment: /u);
  });
});

/** Read a comment's first line as a new comment's run reads it. */
function readBack(line: string): unknown {
  const folder = mkdtempSync(path.join(tmpdir(), "okf-ask-"));
  const eventPath = path.join(folder, "event.json");

  try {
    writeFileSync(eventPath, JSON.stringify(commentEvent({ body: line })));

    const ask = readSignOffAsk({
      GITHUB_EVENT_NAME: "issue_comment",
      GITHUB_EVENT_PATH: eventPath,
    });

    return ask.isOk &&
      ask.value.kind === "request" &&
      ask.value.request.command !== "reply"
      ? {
          command: ask.value.request.command,
          requested: ask.value.request.requested,
        }
      : ask;
  } finally {
    rmSync(folder, { force: true, recursive: true });
  }
}

describe("readSignOffAsk, for a /okf leave-draft comment", () => {
  test.each([
    { body: "/okf leave-draft all", requested: "all" },
    { body: "/OKF Leave-Draft kb/a.md\nBecause.", requested: ["kb/a.md"] },
    {
      body: "/okf leave-draft\tkb/a.md, kb/b.md",
      requested: ["kb/a.md", "kb/b.md"],
    },
  ])("reads $body as leave-draft", ({ body, requested }) => {
    // When/Then - the command, and the records after it
    expect(readBack(body)).toStrictEqual({
      command: "leave-draft",
      requested: { isOk: true, value: requested },
    });
  });

  test("reads the comment's page for the reply to link", async () => {
    // Given - a command whose event gives its page
    const folder = mkdtempSync(path.join(tmpdir(), "okf-ask-"));
    const eventPath = path.join(folder, "event.json");
    const url = "https://github.com/acme/kb/pull/5#issuecomment-9";
    const event = commentEvent({ body: "/okf leave-draft all" });

    writeFileSync(
      eventPath,
      JSON.stringify({
        ...(event as Record<string, unknown>),
        comment: {
          ...(readPath({ keys: ["comment"], value: event }) as object),
          html_url: url,
        },
      })
    );

    // When - reading it
    const ask = readSignOffAsk({
      GITHUB_EVENT_NAME: "issue_comment",
      GITHUB_EVENT_PATH: eventPath,
    });

    rmSync(folder, { force: true, recursive: true });

    // Then - the page, on how they asked
    expect(ask).toMatchObject({
      value: { request: { askedBy: { kind: "comment", url } } },
    });

    await Promise.resolve();
  });
});

describe("okf-sign-off.yml's job if", () => {
  /** The prefixes the job's `if` starts for, read from the workflow. */
  const PREFIXES = [
    ...readFileSync(
      new URL("../.github/workflows/okf-sign-off.yml", import.meta.url),
      "utf8"
    ).matchAll(
      /startsWith\(github\.event\.comment\.body, '(?<prefix>[^']+)'\)/gu
    ),
  ].map((match) => String(match.groups?.prefix));

  test("starts for each command the parser reads, and only those", () => {
    // Then - one prefix per command, in any order
    expect([...PREFIXES].sort()).toStrictEqual(
      OKF_COMMANDS.map((command) => `/okf ${command}`).sort()
    );
  });

  test.each([
    "/okf verify all",
    "/OKF VERIFY kb/a.md",
    "/okf leave-draft all",
    "/Okf Leave-Draft kb/a.md",
    "/okf leave-draft",
    "/okf leave-draft\tkb/a.md",
    "/okf leave-draftall",
    "/okf verifyall",
    " /okf verify all",
    "/okf  verify all",
    "/okf leave_draft all",
  ])("never skips a comment the parser reads as a command: %j", (body) => {
    // Given - whether the job starts, as GitHub's case-blind startsWith reads it
    const doesStart = PREFIXES.some((prefix) =>
      body.toLowerCase().startsWith(prefix.toLowerCase())
    );
    const read = readBack(body);

    // Then - a command the parser reads always starts the job
    expect(
      doesStart ||
        !(typeof read === "object" && read !== null && "command" in read)
    ).toBe(true);
  });
});

describe("formatThreadCommands", () => {
  test.each([
    "kb/a.md",
    "kb/My Notes.md",
    "kb/@ann.md",
    "kb/ünïcode.md",
    "kb/all.md",
  ])("writes lines for %j that read back as it", (record) => {
    // When - writing the lines
    const lines = formatThreadCommands({ canReply: false, path: record });

    // Then - each command, which a comment's run reads as that record alone
    expect(lines).toStrictEqual({
      canReply: false,
      leaveDraft: `/okf leave-draft ${record}`,
      verify: `/okf verify ${record}`,
    });

    expect(readBack(lines?.verify ?? "")).toStrictEqual({
      command: "verify",
      requested: { isOk: true, value: [record] },
    });

    expect(readBack(lines?.leaveDraft ?? "")).toStrictEqual({
      command: "leave-draft",
      requested: { isOk: true, value: [record] },
    });
  });

  test.each([
    { description: "a comma", record: "kb/a,b.md" },
    { description: "a backtick", record: "kb/a`b.md" },
    { description: "a line break", record: "kb/a\nb.md" },
    { description: "a tab", record: "kb/a\tb.md" },
    { description: "a bidi override", record: "kb/a‮b.md" },
    { description: "a zero-width space", record: "kb/a​b.md" },
    { description: "a line separator", record: "kb/a b.md" },
    { description: "a paragraph separator", record: "kb/a b.md" },
    { description: "a leading space", record: " kb/a.md" },
    { description: "a trailing space", record: "kb/a.md " },
    { description: "a leading ./", record: "./kb/a.md" },
    { description: "the word all", record: "ALL" },
    { description: "nothing", record: "" },
  ])("writes none for a path with $description", ({ record }) => {
    // When/Then - nothing, since it wouldn't read back as the record
    expect(
      formatThreadCommands({ canReply: false, path: record })
    ).toBeUndefined();
  });
});
