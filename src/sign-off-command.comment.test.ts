import { describe, expect, test } from "vitest";

import {
  commentRoutes,
  GRAPHQL,
  HISTORY,
  ONLY_A,
  PULL_COMMENTS,
  SHOWN_AT,
  signOffBody,
  threadNode,
  threadsAnswer,
  useSignOff,
} from "#test/sign-off";

import { EXIT_CODES } from "./exit-codes.ts";
import { NO_COMMENT } from "./sign-off-anchors.ts";
import { EDITED_COMMENT } from "./sign-off-history.ts";

/** The fake GitHub each test runs against. */
const HARNESS = useSignOff();

describe("runSignOff's sign-off comment", () => {
  test("refuses a record the sign-off comment doesn't list", async () => {
    // Given - a comment listing only the outdated draft
    const routes = commentRoutes({
      lines: [{ blob: "eeee", path: "kb/b.md" }],
    });

    // When - run for the current draft
    const code = await HARNESS.run({ event: ONLY_A, routes });

    // Then - refused as not listed
    expect(code).toBe(EXIT_CODES.failure);

    expect(HARNESS.comments).toStrictEqual([
      expect.stringContaining(
        "- `kb/a.md` isn't listed as ready to sign off in the sign-off comment"
      ) as unknown,
    ]);
  });

  test("refuses everything when someone else edited the sign-off comment, even once", async () => {
    // Given - a comment someone else edited, then the bot edited back
    const lines = [{ blob: HARNESS.blob("kb/a.md"), path: "kb/a.md" }];
    const routes = commentRoutes({
      lines,
      revisions: [
        {
          diff: signOffBody(lines),
          editedAt: "2026-11-30T11:00:00Z",
          editor: { login: "github-actions" },
        },
        {
          diff: signOffBody(lines),
          editedAt: "2026-11-30T10:30:00Z",
          editor: { login: "ann" },
        },
        {
          diff: signOffBody([]),
          editedAt: SHOWN_AT,
          editor: { login: "github-actions" },
        },
      ],
    });

    // When - run
    const code = await HARNESS.run({ routes });

    // Then - nothing committed, and why
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.commits).toStrictEqual([]);

    expect(HARNESS.comments).toStrictEqual([
      expect.stringContaining(EDITED_COMMENT) as unknown,
    ]);
  });

  test("refuses everything when the pull request has no sign-off comment", async () => {
    // When - run with no comment on the conversation
    const code = await HARNESS.run({
      routes: { [PULL_COMMENTS]: { body: [] } },
    });

    // Then - nothing committed, and how to get one
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.commits).toStrictEqual([]);

    expect(HARNESS.comments).toStrictEqual([
      expect.stringContaining(NO_COMMENT) as unknown,
    ]);
  });

  test.each([
    {
      description: "the conversation can't be read",
      routes: { [PULL_COMMENTS]: { status: 500 } },
    },
    {
      description: "the comment's history can't be read",
      routes: { [HISTORY]: { status: 500 } },
    },
  ])("refuses everything when $description", async ({ routes }) => {
    // When - run
    const code = await HARNESS.run({ routes });

    // Then - nothing committed, and why
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.commits).toStrictEqual([]);

    expect(HARNESS.comments).toStrictEqual([
      expect.stringContaining("Couldn't read the sign-off comment:") as unknown,
    ]);
  });

  test("says so when every record the comment lists was left as a draft", async () => {
    // Given - a comment listing only the current draft, whose thread is now resolved
    const routes = {
      ...commentRoutes({
        lines: [{ blob: HARNESS.blob("kb/a.md"), path: "kb/a.md" }],
      }),
      [GRAPHQL]: {
        body: threadsAnswer([
          threadNode({
            blob: HARNESS.blob("kb/a.md"),
            isResolved: true,
            path: "kb/a.md",
          }),
        ]),
      },
    };

    // When - run for all
    const code = await HARNESS.run({ routes });

    // Then - refused, saying how to sign it
    expect(code).toBe(EXIT_CODES.failure);

    expect(HARNESS.comments).toStrictEqual([
      expect.stringContaining(
        "Every record the sign-off comment lists as ready was left as a draft, so `all` has nothing to sign off"
      ) as unknown,
    ]);
  });

  test("trusts a sign-off comment the bot itself edited", async () => {
    // Given - the comment, which listed the current draft before the run
    const lines = [{ blob: HARNESS.blob("kb/a.md"), path: "kb/a.md" }];
    const routes = commentRoutes({
      lines,
      revisions: [
        {
          diff: signOffBody(lines),
          editedAt: "2026-11-30T11:00:00Z",
          editor: { login: "github-actions" },
        },
        {
          diff: signOffBody([]),
          editedAt: SHOWN_AT,
          editor: { login: "github-actions" },
        },
      ],
    });

    // When - run
    const code = await HARNESS.run({ routes });

    // Then - committed
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.commits).toHaveLength(1);
  });
});
