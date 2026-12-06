import { describe, expect, test } from "vitest";

import { parseDeprecateArgs } from "./deprecate.ts";

describe("parseDeprecateArgs", () => {
  test.each([
    {
      args: ["a.md", "--by", "claude-code/2.2.0"],
      description: "one record",
      options: {
        bundles: [],
        by: "claude-code/2.2.0",
        isDryRun: false,
        recordPaths: ["a.md"],
        supersededBy: undefined,
      },
    },
    {
      args: [
        "a.md",
        "b.md",
        "--by",
        "claude-code/2.2.0",
        "--superseded-by",
        "c.md",
        "--bundle",
        "docs",
        "--dry-run",
      ],
      description: "two records, a replacement, a bundle, and --dry-run",
      options: {
        bundles: ["docs"],
        by: "claude-code/2.2.0",
        isDryRun: true,
        recordPaths: ["a.md", "b.md"],
        supersededBy: "c.md",
      },
    },
  ])("reads $description", ({ args, options }) => {
    // When/Then - the options
    expect(parseDeprecateArgs(args)).toStrictEqual({
      kind: "options",
      options,
    });
  });

  test.each([
    { args: ["--help"], description: "--help" },
    { args: ["-h", "a.md"], description: "-h beside a record" },
    {
      args: ["--help", "--yes"],
      description: "--help beside a flag deprecate doesn't take",
    },
  ])("asks for help with $description", ({ args }) => {
    // When/Then - help, whatever else was passed
    expect(parseDeprecateArgs(args)).toStrictEqual({ kind: "help" });
  });

  test.each([
    {
      args: ["a.md", "--by", "claude-code/2.2.0", "--yes"],
      description: "a flag it doesn't take",
      message: expect.stringContaining("--yes") as unknown,
    },
    {
      args: ["a.md", "--by", "claude-code/2.2.0", "--superseded-by"],
      description: "--superseded-by with no value",
      message: expect.stringContaining("--superseded-by") as unknown,
    },
    {
      args: ["--by", "claude-code/2.2.0"],
      description: "no record",
      message: "Name at least one record.",
    },
    {
      args: ["a.md"],
      description: "no --by",
      message: "okf deprecate needs --by.",
    },
    {
      args: ["a.md", "--by", "claude-code/2.2.0", "--bundle", ""],
      description: "an empty --bundle",
      message: "--bundle needs a directory, not an empty string.",
    },
    {
      args: ["a.md", "--by", "claude-code/2.2.0", "--superseded-by", ""],
      description: "an empty --superseded-by",
      message: "--superseded-by needs a value, not an empty string.",
    },
    {
      args: ["a.md", "--by", "claude-code/2.2.0", "--superseded-by", "c\nd.md"],
      description: "a --superseded-by on two lines",
      message: "--superseded-by must be one line.",
    },
  ])("rejects $description", ({ args, message }) => {
    // When/Then - a usage error saying why
    expect(parseDeprecateArgs(args)).toStrictEqual({
      kind: "invalid",
      message,
    });
  });
});
