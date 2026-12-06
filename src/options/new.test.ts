import { describe, expect, test } from "vitest";

import { parseNewArgs } from "./new.ts";

describe("parseNewArgs", () => {
  /** The flags every `okf new` run needs. */
  const REQUIRED = ["--type", "Decision", "--by", "claude-code/2.2.0"];

  test.each([
    {
      args: ["docs/decisions/a.md", ...REQUIRED],
      description: "only the record and the required flags",
      options: {
        bundles: [],
        by: "claude-code/2.2.0",
        description: undefined,
        isDryRun: false,
        recordPath: "docs/decisions/a.md",
        tags: [],
        title: undefined,
        type: "Decision",
      },
    },
    {
      args: [
        ...REQUIRED,
        "docs/decisions/a.md",
        "--title",
        "A title",
        "--description",
        "One sentence.",
        "--tag",
        "cli",
        "--tag",
        "api",
        "--tag",
        "cli",
        "--bundle",
        "docs/decisions",
        "--dry-run",
      ],
      description: "every flag, with tags sorted and each once",
      options: {
        bundles: ["docs/decisions"],
        by: "claude-code/2.2.0",
        description: "One sentence.",
        isDryRun: true,
        recordPath: "docs/decisions/a.md",
        tags: ["api", "cli"],
        title: "A title",
        type: "Decision",
      },
    },
  ])("reads $description", ({ args, options }) => {
    // When/Then - the options
    expect(parseNewArgs(args)).toStrictEqual({ kind: "options", options });
  });

  test.each([
    { args: ["--help"], description: "--help" },
    { args: ["-h", "a.md"], description: "-h beside a record" },
    {
      args: ["--help", "--yes"],
      description: "--help beside a flag new doesn't take",
    },
  ])("asks for help with $description", ({ args }) => {
    // When/Then - help, whatever else was passed
    expect(parseNewArgs(args)).toStrictEqual({ kind: "help" });
  });

  test.each([
    {
      args: ["a.md", ...REQUIRED, "--yes"],
      description: "a flag it doesn't take",
      message: expect.stringContaining("--yes") as unknown,
    },
    {
      args: ["a.md", "--type"],
      description: "--type with no value",
      message: expect.stringContaining("--type") as unknown,
    },
    {
      args: REQUIRED,
      description: "no record",
      message: "Name exactly one record to write.",
    },
    {
      args: ["a.md", "b.md", ...REQUIRED],
      description: "two records",
      message: "Name exactly one record to write.",
    },
    {
      args: ["a.md", "--by", "claude-code/2.2.0"],
      description: "no --type",
      message: "okf new needs --type and --by.",
    },
    {
      args: ["a.md", "--type", "Decision"],
      description: "no --by",
      message: "okf new needs --type and --by.",
    },
    {
      args: ["a.md", ...REQUIRED, "--bundle", ""],
      description: "an empty --bundle",
      message: "--bundle needs a directory, not an empty string.",
    },
    {
      args: ["a.md", "--type", " ", "--by", "claude-code/2.2.0"],
      description: "a blank --type",
      message: "--type needs a value, not an empty string.",
    },
    {
      args: ["a.md", ...REQUIRED, "--title", ""],
      description: "an empty --title",
      message: "--title needs a value, not an empty string.",
    },
    {
      args: ["a.md", ...REQUIRED, "--description", "One.\nTwo."],
      description: "a --description of two lines",
      message: "--description must be one line.",
    },
    {
      args: ["a.md", ...REQUIRED, "--tag", "a\rb"],
      description: "a --tag holding a carriage return",
      message: '--tag "a\\rb" can\'t hold whitespace or a backtick.',
    },
    {
      args: ["a.md", ...REQUIRED, "--tag", "cli", "--tag", "two words"],
      description: "a --tag holding a space",
      message: '--tag "two words" can\'t hold whitespace or a backtick.',
    },
    {
      args: ["a.md", ...REQUIRED, "--tag", "a\tb"],
      description: "a --tag holding a tab",
      message: '--tag "a\\tb" can\'t hold whitespace or a backtick.',
    },
    {
      args: ["a.md", ...REQUIRED, "--tag", "a`b"],
      description: "a --tag holding a backtick",
      message: '--tag "a`b" can\'t hold whitespace or a backtick.',
    },
    {
      args: ["a.md", ...REQUIRED, "--tag", ""],
      description: "an empty --tag",
      message: "--tag needs a value, not an empty string.",
    },
    {
      args: ["a.md", "--type", "Decision", "--by", "a\nb"],
      description: "a --by of two lines",
      message: "--by must be one line.",
    },
  ])("rejects $description", ({ args, message }) => {
    // When/Then - a usage error saying why
    expect(parseNewArgs(args)).toStrictEqual({ kind: "invalid", message });
  });
});
