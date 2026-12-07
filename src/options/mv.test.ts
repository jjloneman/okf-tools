import { describe, expect, test } from "vitest";

import { parseMvArgs } from "./mv.ts";

describe("parseMvArgs", () => {
  test.each([
    {
      args: ["a.md", "sub/", "--by", "claude-code/2.2.0"],
      description: "a record and where it goes",
      options: {
        bundles: [],
        by: "claude-code/2.2.0",
        from: "a.md",
        isDryRun: false,
        shouldDraft: false,
        to: "sub/",
      },
    },
    {
      args: [
        "a.md",
        "b.md",
        "--by",
        "claude-code/2.2.0",
        "--draft",
        "--dry-run",
        "--bundle",
        "docs",
        "--bundle",
        "kb",
      ],
      description: "--draft, --dry-run, and two bundles",
      options: {
        bundles: ["docs", "kb"],
        by: "claude-code/2.2.0",
        from: "a.md",
        isDryRun: true,
        shouldDraft: true,
        to: "b.md",
      },
    },
  ])("reads $description", ({ args, options }) => {
    // When/Then - the options
    expect(parseMvArgs(args)).toStrictEqual({ kind: "options", options });
  });

  test.each([
    { args: ["--help"], description: "--help" },
    { args: ["-h", "a.md"], description: "-h beside a record" },
    {
      args: ["--help", "--yes"],
      description: "--help beside a flag mv doesn't take",
    },
  ])("asks for help with $description", ({ args }) => {
    // When/Then - help, whatever else was passed
    expect(parseMvArgs(args)).toStrictEqual({ kind: "help" });
  });

  test.each([
    {
      args: ["a.md", "b.md", "--by", "claude-code/2.2.0", "--yes"],
      description: "a flag it doesn't take",
      message: expect.stringContaining("--yes") as unknown,
    },
    {
      args: ["--by", "claude-code/2.2.0"],
      description: "no record",
      message: "Name the record to move, then where to move it.",
    },
    {
      args: ["a.md", "--by", "claude-code/2.2.0"],
      description: "no destination",
      message: "Name the record to move, then where to move it.",
    },
    {
      args: ["a.md", "b.md", "c.md", "--by", "claude-code/2.2.0"],
      description: "a third path",
      message: "Name the record to move, then where to move it.",
    },
    {
      args: ["a.md", "b.md"],
      description: "no --by",
      message: "okf mv needs --by.",
    },
    {
      args: ["a.md", "b.md", "--by", "claude-code/2.2.0", "--bundle", ""],
      description: "an empty --bundle",
      message: "--bundle needs a directory, not an empty string.",
    },
  ])("rejects $description", ({ args, message }) => {
    // When/Then - a usage error saying why
    expect(parseMvArgs(args)).toStrictEqual({ kind: "invalid", message });
  });
});
