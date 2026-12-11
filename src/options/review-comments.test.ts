import { describe, expect, test } from "vitest";

import { parseReviewCommentsArgs } from "./review-comments.ts";

describe("parseReviewCommentsArgs", () => {
  test.each([
    { args: ["drafts.json"], description: "alone", hasCheckbox: false },
    {
      args: ["--sign-off-checkbox", "drafts.json"],
      description: "with --sign-off-checkbox alone",
      hasCheckbox: true,
    },
  ])("reads the drafts file $description", ({ args, hasCheckbox }) => {
    // When/Then - the file, and whether the comment offers the checkbox
    expect(parseReviewCommentsArgs(args)).toStrictEqual({
      kind: "options",
      options: { draftsFile: "drafts.json", hasCheckbox },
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
      args: ["--sign-off-comment", "drafts.json"],
      description: "the removed --sign-off-comment",
      message: expect.stringContaining(
        "Unknown option '--sign-off-comment'"
      ) as unknown,
    },
    {
      args: ["--thread-replies", "drafts.json"],
      description: "the removed --thread-replies",
      message: expect.stringContaining(
        "Unknown option '--thread-replies'"
      ) as unknown,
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
