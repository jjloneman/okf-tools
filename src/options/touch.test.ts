import { describe, expect, test } from "vitest";

import { parseTouchArgs } from "./touch.ts";

describe("parseTouchArgs", () => {
  test.each([
    {
      args: ["a.md", "--by", "claude-code/2.2.0"],
      description: "one record",
      options: {
        bundles: [],
        by: "claude-code/2.2.0",
        isDryRun: false,
        reason: undefined,
        recordPaths: ["a.md"],
        shouldDraft: false,
      },
    },
    {
      args: [
        "a.md",
        "b.md",
        "--by",
        "claude-code/2.2.0",
        "--draft",
        "--bundle",
        "docs",
        "--reason",
        "the spec moved",
        "--dry-run",
      ],
      description: "two records, --draft, a bundle, a reason, and --dry-run",
      options: {
        bundles: ["docs"],
        by: "claude-code/2.2.0",
        isDryRun: true,
        reason: "the spec moved",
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
      args: ["a.md", "--by", "claude-code/2.2.0", "--yes"],
      description: "a flag it doesn't take",
      message: expect.stringContaining("--yes") as unknown,
    },
    {
      args: ["a.md", "--by"],
      description: "--by with no value",
      message: expect.stringContaining("--by") as unknown,
    },
    {
      args: ["--by", "claude-code/2.2.0"],
      description: "no record",
      message: "Name at least one record.",
    },
    {
      args: ["a.md"],
      description: "no --by",
      message: "okf touch needs --by.",
    },
    {
      args: ["a.md", "--by", "claude-code/2.2.0", "--bundle", ""],
      description: "an empty --bundle",
      message: "--bundle needs a directory, not an empty string.",
    },
    {
      args: ["a.md", "--by", "claude-code/2.2.0", "--reason", " "],
      description: "an empty --reason",
      message: "--reason needs a value, not an empty string.",
    },
    {
      args: ["a.md", "--by", "claude-code/2.2.0", "--reason", "a\nb"],
      description: "a --reason over two lines",
      message: "--reason must be one line.",
    },
  ])("rejects $description", ({ args, message }) => {
    // When/Then - a usage error saying why
    expect(parseTouchArgs(args)).toStrictEqual({ kind: "invalid", message });
  });
});
