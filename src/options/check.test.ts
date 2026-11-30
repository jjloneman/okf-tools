import { describe, expect, test } from "vitest";

import { parseCheckArgs, parseFormatArgs } from "./check.ts";

describe("parseFormatArgs", () => {
  test("reads okf check's flags, naming itself in a usage error", () => {
    // When/Then - the options, and a path refused as okf format's
    expect(parseFormatArgs(["--changed"])).toStrictEqual({
      kind: "options",
      options: {
        bundles: [],
        format: "text",
        isChanged: true,
        isFix: false,
        isStrict: false,
        reviewFile: undefined,
      },
    });
    expect(parseFormatArgs(["kb/a.md"])).toStrictEqual({
      kind: "invalid",
      message: "okf format takes no paths, but was given kb/a.md.",
    });
  });
});

describe("parseCheckArgs", () => {
  test.each([
    {
      args: [],
      description: "no arguments",
      options: {
        bundles: [],
        format: "text",
        isChanged: false,
        isFix: false,
        isStrict: false,
        reviewFile: undefined,
      },
    },
    {
      args: ["--review-file", "drafts.json"],
      description: "--review-file",
      options: {
        bundles: [],
        format: "text",
        isChanged: false,
        isFix: false,
        isStrict: false,
        reviewFile: "drafts.json",
      },
    },
    {
      args: [
        "--bundle",
        "a",
        "--bundle",
        "b",
        "--changed",
        "--fix",
        "--format",
        "json",
        "--strict",
      ],
      description: "bundles, --changed, --fix, --format json, and --strict",
      options: {
        bundles: ["a", "b"],
        format: "json",
        isChanged: true,
        isFix: true,
        isStrict: true,
        reviewFile: undefined,
      },
    },
  ])("reads $description", ({ args, options }) => {
    // When/Then - the options
    expect(parseCheckArgs(args)).toStrictEqual({ kind: "options", options });
  });

  test.each([
    { args: ["--help"], description: "--help" },
    { args: ["-h", "--strict"], description: "-h alongside other flags" },
    {
      args: ["-h", "--check"],
      description: "-h beside a flag check doesn't take",
    },
  ])("asks for help with $description", ({ args }) => {
    // When/Then - help, whatever else was passed
    expect(parseCheckArgs(args)).toStrictEqual({ kind: "help" });
  });

  test.each([
    {
      args: ["--check"],
      description: "a flag it doesn't take",
      message: expect.stringContaining("--check") as unknown,
    },
    {
      args: ["--format"],
      description: "--format with no value",
      message: expect.stringContaining("--format") as unknown,
    },
    {
      args: ["--format", "sarif"],
      description: "a format it doesn't print",
      message: '--format takes json or text, not "sarif".',
    },
    {
      args: ["--review-file", "d.json", "--format", "json"],
      description: "--review-file with --format json",
      message: "--review-file takes the text format, not --format json.",
    },
    {
      args: ["docs/decisions/a.md"],
      description: "a path",
      message: "okf check takes no paths, but was given docs/decisions/a.md.",
    },
    {
      args: ["--bundle", ""],
      description: "an empty --bundle",
      message: "--bundle needs a directory, not an empty string.",
    },
  ])("rejects $description", ({ args, message }) => {
    // When/Then - a usage error saying why
    expect(parseCheckArgs(args)).toStrictEqual({ kind: "invalid", message });
  });
});
