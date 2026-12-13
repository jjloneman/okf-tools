import { describe, expect, test } from "vitest";

import { STAMP_BY } from "#test/records";

import { parseTouchArgs } from "./touch.ts";

describe("parseTouchArgs", () => {
  test.each([
    {
      args: ["a.md", "--by", STAMP_BY],
      description: "one record",
      options: {
        bundles: [],
        by: STAMP_BY,
        isDryRun: false,
        recordPaths: ["a.md"],
        shouldDraft: false,
      },
    },
    {
      args: [
        "a.md",
        "b.md",
        "--by",
        STAMP_BY,
        "--draft",
        "--bundle",
        "docs",
        "--dry-run",
      ],
      description: "two records, --draft, a bundle, and --dry-run",
      options: {
        bundles: ["docs"],
        by: STAMP_BY,
        isDryRun: true,
        recordPaths: ["a.md", "b.md"],
        shouldDraft: true,
      },
    },
  ])("reads $description", ({ args, options }) => {
    // When/Then - the options
    expect(parseTouchArgs(args)).toStrictEqual({ kind: "options", options });
  });

  test.each([
    { args: ["--help"], description: "--help" },
    { args: ["-h", "a.md"], description: "-h beside a record" },
    {
      args: ["--help", "--yes"],
      description: "--help beside a flag touch doesn't take",
    },
  ])("asks for help with $description", ({ args }) => {
    // When/Then - help, whatever else was passed
    expect(parseTouchArgs(args)).toStrictEqual({ kind: "help" });
  });

  test.each([
    {
      args: ["a.md", "--by", STAMP_BY, "--yes"],
      description: "a flag it doesn't take",
      message: expect.stringContaining("--yes") as unknown,
    },
    {
      args: ["a.md", "--by"],
      description: "--by with no value",
      message: expect.stringContaining("--by") as unknown,
    },
    {
      args: ["--by", STAMP_BY],
      description: "no record",
      message: "Name at least one record.",
    },
    {
      args: ["a.md"],
      description: "no --by",
      message: "okf touch needs --by.",
    },
    {
      args: ["a.md", "--by", STAMP_BY, "--bundle", ""],
      description: "an empty --bundle",
      message: "--bundle needs a directory, not an empty string.",
    },
    {
      args: ["a.md", "--by", STAMP_BY, "--reason", "a cited file changed"],
      description: "--reason, which it no longer takes",
      message:
        "okf touch takes no --reason. Re-stamp a record only when you change its text; when only a file it cites changed, leave it, and the person signs it off again with okf verify.",
    },
  ])("rejects $description", ({ args, message }) => {
    // When/Then - a usage error saying why
    expect(parseTouchArgs(args)).toStrictEqual({ kind: "invalid", message });
  });
});
