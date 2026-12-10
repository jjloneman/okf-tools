import { describe, expect, test } from "vitest";

import { parseReviewCommentsArgs } from "./review-comments.ts";

describe("parseReviewCommentsArgs", () => {
  test.each([
    {
      args: ["drafts.json"],
      canReplyInThread: false,
      description: "alone",
      isSignOffComment: false,
    },
    {
      args: ["--sign-off-comment", "drafts.json"],
      canReplyInThread: false,
      description: "with --sign-off-comment",
      isSignOffComment: true,
    },
    {
      args: ["--sign-off-comment", "--thread-replies", "drafts.json"],
      canReplyInThread: true,
      description: "with --thread-replies",
      isSignOffComment: true,
    },
  ])(
    "reads the drafts file $description",
    ({ args, canReplyInThread, isSignOffComment }) => {
      // When/Then - the file, and which lines each thread gives
      expect(parseReviewCommentsArgs(args)).toStrictEqual({
        kind: "options",
        options: {
          canReplyInThread,
          draftsFile: "drafts.json",
          isSignOffComment,
        },
      });
    }
  );

  test.each([
    { args: ["--help"], description: "--help" },
    {
      args: ["-h", "--check"],
      description: "-h beside a flag it doesn't take",
    },
  ])("asks for help with $description", ({ args }) => {
    // When/Then - help, whatever else was passed
    expect(parseReviewCommentsArgs(args)).toStrictEqual({ kind: "help" });
  });

  test.each([
    {
      args: [],
      description: "no file",
      message: "Name one file, as okf check --review-file wrote.",
    },
    {
      args: ["a.json", "b.json"],
      description: "two files",
      message: "Name one file, as okf check --review-file wrote.",
    },
    {
      args: ["--thread-replies", "drafts.json"],
      description: "--thread-replies without --sign-off-comment",
      message:
        "Pass --thread-replies with --sign-off-comment, whose lines it offers as replies.",
    },
    {
      args: ["--check"],
      description: "a flag it doesn't take",
      message: expect.stringContaining("--check") as unknown,
    },
  ])("rejects $description", ({ args, message }) => {
    // When/Then - a usage error saying why
    expect(parseReviewCommentsArgs(args)).toStrictEqual({
      kind: "invalid",
      message,
    });
  });
});
