import { describe, expect, test } from "vitest";

import { parseReviewCommentsArgs } from "./review-comments.ts";

describe("parseReviewCommentsArgs", () => {
  test.each([
    { args: ["drafts.json"], description: "alone", isSignOffComment: false },
    {
      args: ["--sign-off-comment", "drafts.json"],
      description: "with --sign-off-comment",
      isSignOffComment: true,
    },
  ])("reads the drafts file $description", ({ args, isSignOffComment }) => {
    // When/Then - the file, and whether to keep the sign-off comment
    expect(parseReviewCommentsArgs(args)).toStrictEqual({
      kind: "options",
      options: { draftsFile: "drafts.json", isSignOffComment },
    });
  });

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
