import { describe, expect, test } from "vitest";

import {
  parseCheckArgs,
  parseCliArgs,
  parseCommand,
  parseDeprecateArgs,
  parseDiffArgs,
  parseFormatArgs,
  parseGuideArgs,
  parseIndexArgs,
  parseInitArgs,
  parseMergeDriverArgs,
  parseMigrateArgs,
  parseNewArgs,
  parseReviewCommentsArgs,
  parseStatusArgs,
  parseTagsArgs,
  parseTouchArgs,
} from "./options.ts";

/** The `okf status` options when no flag is passed. */
const STATUS_DEFAULTS = {
  bundles: [],
  by: undefined,
  filters: [],
  format: "text",
  recordPaths: [],
};

/** The verify options when no flag is passed. */
const DEFAULTS = {
  bundles: [],
  by: undefined,
  isChanged: false,
  isYes: false,
  recordPaths: [],
  shouldCommit: true,
  staleIn: undefined,
};

describe("parseCliArgs", () => {
  test.each([
    { args: [], description: "no arguments", options: {} },
    {
      args: [
        "--bundle",
        "a",
        "--bundle",
        "b",
        "--by",
        "human:x",
        "--no-commit",
      ],
      description: "every interactive flag",
      options: { bundles: ["a", "b"], by: "human:x", shouldCommit: false },
    },
    {
      args: ["-y", "--changed"],
      description: "--yes with --changed",
      options: { isChanged: true, isYes: true },
    },
    {
      args: ["--yes", "docs/a.md", "docs/b.md"],
      description: "--yes with record paths",
      options: { isYes: true, recordPaths: ["docs/a.md", "docs/b.md"] },
    },
    {
      args: ["--yes", "docs/a.md", "--stale-in", "P90D"],
      description: "--stale-in in days",
      options: { isYes: true, recordPaths: ["docs/a.md"], staleIn: "P90D" },
    },
    {
      args: ["--stale-in", "P1Y2M"],
      description: "--stale-in in years and months",
      options: { staleIn: "P1Y2M" },
    },
  ])("reads $description", ({ args, options }) => {
    // When - parsing the arguments
    const parsed = parseCliArgs(args);

    // Then - the options, with every other flag at its default
    expect(parsed).toStrictEqual({
      kind: "options",
      options: { ...DEFAULTS, ...options },
    });
  });

  test.each([
    { args: ["--help"], description: "--help" },
    { args: ["-h", "--yes"], description: "-h alongside other flags" },
    {
      args: ["--help", "--bogus"],
      description: "--help beside an unknown flag",
    },
    { args: ["--by", "-h"], description: "-h where a flag's value should be" },
  ])("asks for help with $description", ({ args }) => {
    // When/Then - help, whatever else was passed
    expect(parseCliArgs(args)).toStrictEqual({ kind: "help" });
  });

  test.each([
    {
      args: ["--nope"],
      description: "an unknown flag",
      message: expect.stringContaining("--nope") as unknown,
    },
    {
      args: ["--yes", "--changed", "--bundle", ""],
      description: "an empty --bundle",
      message: "--bundle needs a directory, not an empty string.",
    },
    {
      args: ["--yes"],
      description: "--yes with no selection",
      message: "--yes needs --changed or at least one record path.",
    },
    {
      args: ["--yes", "--changed", "docs/a.md"],
      description: "--changed with record paths",
      message: "Pass --changed or record paths, not both.",
    },
    {
      args: ["--changed"],
      description: "--changed without --yes",
      message:
        "--changed and record paths need --yes; without it, records are picked in the prompts.",
    },
    {
      args: ["docs/a.md"],
      description: "a record path without --yes",
      message:
        "--changed and record paths need --yes; without it, records are picked in the prompts.",
    },
    {
      args: ["--stale-in", "90d"],
      description: "a --stale-in that isn't an ISO 8601 duration",
      message:
        '--stale-in "90d" isn\'t an ISO 8601 duration from a second to the year 9999, such as P90D or P6M.',
    },
    {
      args: ["--stale-in", "P0D"],
      description: "a --stale-in of nothing",
      message:
        '--stale-in "P0D" isn\'t an ISO 8601 duration from a second to the year 9999, such as P90D or P6M.',
    },
    {
      args: ["--stale-in", "P2M-1D"],
      description: "a --stale-in that goes back in part",
      message:
        '--stale-in "P2M-1D" isn\'t an ISO 8601 duration from a second to the year 9999, such as P90D or P6M.',
    },
    {
      args: ["--stale-in", "PT0.5S"],
      description: "a --stale-in under a second",
      message:
        '--stale-in "PT0.5S" isn\'t an ISO 8601 duration from a second to the year 9999, such as P90D or P6M.',
    },
    {
      args: ["--stale-in", "P8000Y"],
      description: "a --stale-in past the year 9999",
      message:
        '--stale-in "P8000Y" isn\'t an ISO 8601 duration from a second to the year 9999, such as P90D or P6M.',
    },
    {
      args: ["--stale-in", "P300000Y"],
      description: "a --stale-in past what a date can hold",
      message:
        '--stale-in "P300000Y" isn\'t an ISO 8601 duration from a second to the year 9999, such as P90D or P6M.',
    },
    {
      args: ["--stale-in", "P-1D"],
      description: "a --stale-in that goes back",
      message:
        '--stale-in "P-1D" isn\'t an ISO 8601 duration from a second to the year 9999, such as P90D or P6M.',
    },
  ])("rejects $description", ({ args, message }) => {
    // When/Then - a usage error saying why
    expect(parseCliArgs(args)).toStrictEqual({ kind: "invalid", message });
  });
});

describe("parseCommand", () => {
  test.each([
    {
      args: ["verify", "--yes", "--changed"],
      description: "verify, with the arguments after it",
      expected: { args: ["--yes", "--changed"], kind: "verify" },
    },
    {
      args: ["diff", "docs/decisions/a.md"],
      description: "diff, with the arguments after it",
      expected: { args: ["docs/decisions/a.md"], kind: "diff" },
    },
    {
      args: ["init", "--check"],
      description: "init, with the arguments after it",
      expected: { args: ["--check"], kind: "init" },
    },
    {
      args: ["new", "docs/decisions/a.md"],
      description: "new, with the arguments after it",
      expected: { args: ["docs/decisions/a.md"], kind: "new" },
    },
    {
      args: ["touch", "docs/decisions/a.md"],
      description: "touch, with the arguments after it",
      expected: { args: ["docs/decisions/a.md"], kind: "touch" },
    },
    {
      args: ["deprecate", "docs/decisions/a.md"],
      description: "deprecate, with the arguments after it",
      expected: { args: ["docs/decisions/a.md"], kind: "deprecate" },
    },
    {
      args: ["--help"],
      description: "--help",
      expected: { kind: "help" },
    },
    {
      args: ["-h", "verify"],
      description: "-h before a command",
      expected: { kind: "help" },
    },
    {
      args: [],
      description: "no command",
      expected: { kind: "invalid", message: "Name a command." },
    },
    {
      args: ["sign"],
      description: "an unknown command",
      expected: { kind: "invalid", message: "Unknown command: sign." },
    },
    {
      args: ["--yes", "verify"],
      description: "a flag before the command",
      expected: {
        kind: "invalid",
        message:
          "--yes isn't a command; options follow the command, as in okf <command> --yes.",
      },
    },
    {
      args: ["status", "--draft"],
      description: "status, with the arguments after it",
      expected: { args: ["--draft"], kind: "status" },
    },
    {
      args: ["guide"],
      description: "guide, with no arguments",
      expected: { args: [], kind: "guide" },
    },
    {
      args: ["index", "--check"],
      description: "index, with the arguments after it",
      expected: { args: ["--check"], kind: "index" },
    },
    {
      args: ["check", "--strict"],
      description: "check, with the arguments after it",
      expected: { args: ["--strict"], kind: "check" },
    },
    {
      args: ["tags", "--format", "json"],
      description: "tags, with the arguments after it",
      expected: { args: ["--format", "json"], kind: "tags" },
    },
    {
      args: ["migrate", "--write"],
      description: "migrate, with the arguments after it",
      expected: { args: ["--write"], kind: "migrate" },
    },
    {
      args: ["--version"],
      description: "--version",
      expected: { kind: "version" },
    },
  ])("reads $description", ({ args, expected }) => {
    // Given/When/Then - the command and its arguments, or why there's none
    expect(parseCommand(args)).toStrictEqual(expected);
  });
});

describe("parseDiffArgs", () => {
  test.each([
    {
      args: ["docs/decisions/a.md", "docs/decisions/b.md"],
      description: "record paths",
      expected: {
        bundles: [],
        by: undefined,
        recordPaths: ["docs/decisions/a.md", "docs/decisions/b.md"],
      },
    },
    {
      args: ["--bundle", "docs", "--by", "human:someone", "docs/a.md"],
      description: "a bundle and a signer",
      expected: {
        bundles: ["docs"],
        by: "human:someone",
        recordPaths: ["docs/a.md"],
      },
    },
  ])("reads $description", ({ args, expected }) => {
    // Given/When/Then - the options
    expect(parseDiffArgs(args)).toStrictEqual({
      kind: "options",
      options: expected,
    });
  });

  test.each([
    { args: ["--help"], description: "--help" },
    { args: ["-h", "--unknown"], description: "-h beside an unknown flag" },
  ])("asks for help on $description", ({ args }) => {
    // Given/When/Then - help
    expect(parseDiffArgs(args)).toStrictEqual({ kind: "help" });
  });

  test.each([
    {
      args: [],
      description: "no record",
      message: "Name at least one record.",
    },
    {
      args: ["--bundle", "", "docs/a.md"],
      description: "an empty --bundle",
      message: "--bundle needs a directory, not an empty string.",
    },
    {
      args: ["--yes", "docs/a.md"],
      description: "a verify flag",
      message: expect.stringContaining("--yes") as unknown,
    },
  ])("rejects $description", ({ args, message }) => {
    // Given/When/Then - a usage error saying why
    expect(parseDiffArgs(args)).toStrictEqual({ kind: "invalid", message });
  });
});

describe("parseGuideArgs", () => {
  test.each([
    { args: [], description: "no arguments", expected: { kind: "guide" } },
    { args: ["--help"], description: "--help", expected: { kind: "help" } },
    {
      args: ["-h", "--bogus"],
      description: "-h beside an unknown flag",
      expected: { kind: "help" },
    },
    {
      args: ["--bogus"],
      description: "an unknown flag",
      expected: {
        kind: "invalid",
        message: expect.stringContaining("--bogus") as unknown as string,
      },
    },
    {
      args: ["verify"],
      description: "a positional argument",
      expected: {
        kind: "invalid",
        message: "okf guide takes no arguments, but was given verify.",
      },
    },
  ])("reads $description", ({ args, expected }) => {
    // Given/When/Then - the guide, help, or why the arguments can't run
    expect(parseGuideArgs(args)).toStrictEqual(expected);
  });
});

describe("parseInitArgs", () => {
  const INIT_DEFAULTS = {
    bundles: [],
    by: undefined,
    gitConfig: "include",
    isCheck: false,
    shouldWriteCopilot: false,
  };

  test.each([
    { args: [], description: "no arguments", options: {} },
    {
      args: ["--bundle", "a", "--bundle", "b", "--by", "human:x", "--copilot"],
      description: "every writing flag",
      options: { bundles: ["a", "b"], by: "human:x", shouldWriteCopilot: true },
    },
    {
      args: ["--check", "--copilot"],
      description: "--check with --copilot",
      options: { isCheck: true, shouldWriteCopilot: true },
    },
    {
      args: ["--no-git-config"],
      description: "--no-git-config",
      options: { gitConfig: "skip" },
    },
    {
      args: ["--check", "--git-config-only"],
      description: "--check with --git-config-only",
      options: { gitConfig: "only", isCheck: true },
    },
  ])("reads $description", ({ args, options }) => {
    // When - parsing the arguments
    const parsed = parseInitArgs(args);

    // Then - the options, with every other flag at its default
    expect(parsed).toStrictEqual({
      kind: "options",
      options: { ...INIT_DEFAULTS, ...options },
    });
  });

  test.each([
    { args: ["--help"], description: "--help" },
    { args: ["-h", "--check"], description: "-h beside another flag" },
    { args: ["--bogus", "-h"], description: "-h beside an unknown flag" },
  ])("asks for help with $description", ({ args }) => {
    // When/Then - help, whatever else was passed
    expect(parseInitArgs(args)).toStrictEqual({ kind: "help" });
  });

  test.each([
    {
      args: ["--bogus"],
      description: "an unknown flag",
      message: /Unknown option '--bogus'/u,
    },
    {
      args: ["AGENTS.md"],
      description: "a path",
      message: /^okf init takes no paths, but was given AGENTS\.md\.$/u,
    },
    {
      args: ["--bundle", ""],
      description: "an empty --bundle",
      message: /^--bundle needs a directory, not an empty string\.$/u,
    },
    {
      args: ["--check", "--bundle", "docs"],
      description: "--check with --bundle",
      message: /^--check writes nothing, so it takes no --bundle or --by\.$/u,
    },
    {
      args: ["--check", "--by", "human:x"],
      description: "--check with --by",
      message: /^--check writes nothing, so it takes no --bundle or --by\.$/u,
    },
    {
      args: ["--git-config-only", "--no-git-config"],
      description: "both git config flags",
      message:
        /^--git-config-only and --no-git-config can't be used together\.$/u,
    },
    ...[["--bundle", "docs"], ["--by", "human:x"], ["--copilot"]].map(
      (flag) => ({
        args: ["--git-config-only", ...flag],
        description: `--git-config-only with ${flag[0] ?? ""}`,
        message:
          /^--git-config-only sets only this clone's git config, so it takes no --bundle, --by, or --copilot\.$/u,
      })
    ),
  ])("refuses $description", ({ args, message }) => {
    // When - parsing the arguments
    const parsed = parseInitArgs(args);

    // Then - a usage error that says why
    expect(parsed).toStrictEqual({
      kind: "invalid",
      message: expect.stringMatching(message) as unknown,
    });
  });
});

describe("parseStatusArgs", () => {
  test.each([
    { args: [], description: "no arguments", options: {} },
    {
      args: ["--bundle", "a", "--bundle", "b", "--by", "human:x"],
      description: "bundles and a signer",
      options: { bundles: ["a", "b"], by: "human:x" },
    },
    {
      args: ["--stale", "--draft", "--changed"],
      description: "every filter, in any order",
      options: { filters: ["changed", "draft", "stale"] },
    },
    {
      args: ["--format", "json", "docs/a.md", "docs/b.md"],
      description: "--format json with record paths",
      options: { format: "json", recordPaths: ["docs/a.md", "docs/b.md"] },
    },
    {
      args: ["--format", "text"],
      description: "--format text",
      options: { format: "text" },
    },
  ])("reads $description", ({ args, options }) => {
    // When - parsing the arguments
    const parsed = parseStatusArgs(args);

    // Then - the options, with every other flag at its default
    expect(parsed).toStrictEqual({
      kind: "options",
      options: { ...STATUS_DEFAULTS, ...options },
    });
  });

  test.each([
    { args: ["--help"], description: "--help" },
    { args: ["-h", "--draft"], description: "-h alongside other flags" },
    {
      args: ["--help", "--yes"],
      description: "--help beside a flag status doesn't take",
    },
  ])("asks for help with $description", ({ args }) => {
    // When/Then - help, whatever else was passed
    expect(parseStatusArgs(args)).toStrictEqual({ kind: "help" });
  });

  test.each([
    {
      args: ["--yes"],
      description: "a verify flag",
      message: expect.stringContaining("--yes") as unknown,
    },
    {
      args: ["--format"],
      description: "--format with no value",
      message: expect.stringContaining("--format") as unknown,
    },
    {
      args: ["--format", "yaml"],
      description: "a format it doesn't print",
      message: '--format takes json or text, not "yaml".',
    },
    {
      args: ["--bundle", ""],
      description: "an empty --bundle",
      message: "--bundle needs a directory, not an empty string.",
    },
  ])("rejects $description", ({ args, message }) => {
    // When/Then - a usage error saying why
    expect(parseStatusArgs(args)).toStrictEqual({ kind: "invalid", message });
  });
});

describe("parseIndexArgs", () => {
  test.each([
    {
      args: [],
      description: "no arguments",
      options: { bundles: [], isCheck: false },
    },
    {
      args: ["--bundle", "a", "--bundle", "b", "--check"],
      description: "bundles and --check",
      options: { bundles: ["a", "b"], isCheck: true },
    },
  ])("reads $description", ({ args, options }) => {
    // When/Then - the options
    expect(parseIndexArgs(args)).toStrictEqual({ kind: "options", options });
  });

  test.each([
    { args: ["--help"], description: "--help" },
    { args: ["-h", "--check"], description: "-h alongside other flags" },
    {
      args: ["--help", "--yes"],
      description: "--help beside a flag index doesn't take",
    },
  ])("asks for help with $description", ({ args }) => {
    // When/Then - help, whatever else was passed
    expect(parseIndexArgs(args)).toStrictEqual({ kind: "help" });
  });

  test.each([
    {
      args: ["--yes"],
      description: "a flag it doesn't take",
      message: expect.stringContaining("--yes") as unknown,
    },
    {
      args: ["--bundle"],
      description: "--bundle with no value",
      message: expect.stringContaining("--bundle") as unknown,
    },
    {
      args: ["docs/decisions/index.md"],
      description: "a path",
      message:
        "okf index takes no paths, but was given docs/decisions/index.md.",
    },
    {
      args: ["--bundle", ""],
      description: "an empty --bundle",
      message: "--bundle needs a directory, not an empty string.",
    },
  ])("rejects $description", ({ args, message }) => {
    // When/Then - a usage error saying why
    expect(parseIndexArgs(args)).toStrictEqual({ kind: "invalid", message });
  });
});

describe("parseMigrateArgs", () => {
  test.each([
    {
      args: [],
      description: "no arguments, as a dry run",
      options: { bundles: [], mode: "dry-run" },
    },
    {
      args: ["--bundle", "a", "--bundle", "b", "--write"],
      description: "bundles and --write",
      options: { bundles: ["a", "b"], mode: "write" },
    },
    {
      args: ["--check"],
      description: "--check",
      options: { bundles: [], mode: "check" },
    },
  ])("reads $description", ({ args, options }) => {
    // When/Then - the options
    expect(parseMigrateArgs(args)).toStrictEqual({ kind: "options", options });
  });

  test.each([
    { args: ["--help"], description: "--help" },
    { args: ["-h", "--write"], description: "-h alongside other flags" },
    {
      args: ["--help", "--yes"],
      description: "--help beside a flag migrate doesn't take",
    },
  ])("asks for help with $description", ({ args }) => {
    // When/Then - help, whatever else was passed
    expect(parseMigrateArgs(args)).toStrictEqual({ kind: "help" });
  });

  test.each([
    {
      args: ["--yes"],
      description: "a flag it doesn't take",
      message: expect.stringContaining("--yes") as unknown,
    },
    {
      args: ["--bundle"],
      description: "--bundle with no value",
      message: expect.stringContaining("--bundle") as unknown,
    },
    {
      args: ["docs/decisions"],
      description: "a path",
      message: "okf migrate takes no paths, but was given docs/decisions.",
    },
    {
      args: ["--bundle", ""],
      description: "an empty --bundle",
      message: "--bundle needs a directory, not an empty string.",
    },
    {
      args: ["--check", "--write"],
      description: "--check with --write",
      message: "--check writes nothing, so it can't be passed with --write.",
    },
  ])("rejects $description", ({ args, message }) => {
    // When/Then - a usage error saying why
    expect(parseMigrateArgs(args)).toStrictEqual({ kind: "invalid", message });
  });
});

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

describe("parseReviewCommentsArgs", () => {
  test("reads the drafts file", () => {
    // When/Then - the file
    expect(parseReviewCommentsArgs(["drafts.json"])).toStrictEqual({
      kind: "options",
      options: { draftsFile: "drafts.json" },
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

describe("parseTagsArgs", () => {
  test.each([
    {
      args: [],
      description: "no arguments",
      options: { bundles: [], format: "text" },
    },
    {
      args: ["--bundle", "a", "--format", "json"],
      description: "a bundle and --format json",
      options: { bundles: ["a"], format: "json" },
    },
  ])("reads $description", ({ args, options }) => {
    // When/Then - the options
    expect(parseTagsArgs(args)).toStrictEqual({ kind: "options", options });
  });

  test.each([
    { args: ["--help"], description: "--help" },
    {
      args: ["-h", "--format", "json"],
      description: "-h alongside other flags",
    },
    {
      args: ["--help", "--check"],
      description: "--help beside a flag tags doesn't take",
    },
  ])("asks for help with $description", ({ args }) => {
    // When/Then - help, whatever else was passed
    expect(parseTagsArgs(args)).toStrictEqual({ kind: "help" });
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
      args: ["--format", "yaml"],
      description: "a format it doesn't print",
      message: '--format takes json or text, not "yaml".',
    },
    {
      args: ["cli"],
      description: "a path",
      message: "okf tags takes no paths, but was given cli.",
    },
    {
      args: ["--bundle", ""],
      description: "an empty --bundle",
      message: "--bundle needs a directory, not an empty string.",
    },
  ])("rejects $description", ({ args, message }) => {
    // When/Then - a usage error saying why
    expect(parseTagsArgs(args)).toStrictEqual({ kind: "invalid", message });
  });
});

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
      ],
      description: "every flag, with tags sorted and each once",
      options: {
        bundles: ["docs/decisions"],
        by: "claude-code/2.2.0",
        description: "One sentence.",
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

describe("parseTouchArgs", () => {
  test.each([
    {
      args: ["a.md", "--by", "claude-code/2.2.0"],
      description: "one record",
      options: {
        bundles: [],
        by: "claude-code/2.2.0",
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
      ],
      description: "two records, --draft, a bundle, and a reason",
      options: {
        bundles: ["docs"],
        by: "claude-code/2.2.0",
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

describe("parseDeprecateArgs", () => {
  test.each([
    {
      args: ["a.md", "--by", "claude-code/2.2.0"],
      description: "one record",
      options: {
        bundles: [],
        by: "claude-code/2.2.0",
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
      ],
      description: "two records, a replacement, and a bundle",
      options: {
        bundles: ["docs"],
        by: "claude-code/2.2.0",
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
      message: "--superseded-by needs a record, not an empty string.",
    },
  ])("rejects $description", ({ args, message }) => {
    // When/Then - a usage error saying why
    expect(parseDeprecateArgs(args)).toStrictEqual({
      kind: "invalid",
      message,
    });
  });
});

describe("parseMergeDriverArgs", () => {
  test("reads the files git passes, with git's defaults", () => {
    // When/Then - the four files, labels and marker size by default
    expect(parseMergeDriverArgs(["o", "a", "b", "docs/a.md"])).toStrictEqual({
      kind: "options",
      options: {
        basePath: "o",
        labels: { base: "base", ours: "ours", theirs: "theirs" },
        markerSize: 7,
        oursPath: "a",
        recordPath: "docs/a.md",
        theirsPath: "b",
      },
    });
  });

  test("reads the marker size and labels", () => {
    // Given - every flag git's placeholders fill
    const args = [
      "--marker-size",
      "9",
      "--base-label",
      "merged common ancestors",
      "--ours-label",
      "HEAD",
      "--theirs-label",
      "main",
      "o",
      "a",
      "b",
      "docs/a.md",
    ];

    // When/Then - each as given
    expect(parseMergeDriverArgs(args)).toMatchObject({
      kind: "options",
      options: {
        labels: {
          base: "merged common ancestors",
          ours: "HEAD",
          theirs: "main",
        },
        markerSize: 9,
      },
    });
  });

  test("reads a label that starts with a dash, and files after --", () => {
    // Given - a patch subject as their label, as git am -3 passes it
    const args = ["--theirs-label=- fix typo", "--", "-o", "a", "b", "p"];

    // When/Then - the label, and the files as files
    expect(parseMergeDriverArgs(args)).toMatchObject({
      kind: "options",
      options: { basePath: "-o", labels: { theirs: "- fix typo" } },
    });
  });

  test.each([
    { args: ["--help"], description: "--help" },
    { args: ["-h", "--yes"], description: "-h beside a flag it doesn't take" },
  ])("asks for help with $description", ({ args }) => {
    // When/Then - help, whatever else was passed
    expect(parseMergeDriverArgs(args)).toStrictEqual({ kind: "help" });
  });

  test.each([
    {
      args: ["o", "a", "b"],
      description: "three files and no path",
      message: "Name the base, ours and theirs files, then the path.",
    },
    {
      args: ["o", "a", "b", "p", "q"],
      description: "five arguments",
      message: "Name the base, ours and theirs files, then the path.",
    },
    {
      args: ["--marker-size", "0", "o", "a", "b", "p"],
      description: "a marker size of 0",
      message: "--marker-size takes a whole number above 0.",
    },
    {
      args: ["--marker-size", "7.5", "o", "a", "b", "p"],
      description: "a marker size that isn't whole",
      message: "--marker-size takes a whole number above 0.",
    },
    {
      args: ["--marker-size=1e1", "o", "a", "b", "p"],
      description: "a marker size in exponent form",
      message: "--marker-size takes a whole number above 0.",
    },
    {
      args: ["--yes", "o", "a", "b", "p"],
      description: "a flag it doesn't take",
      message: expect.stringContaining("--yes") as unknown,
    },
  ])("rejects $description", ({ args, message }) => {
    // When/Then - a usage error saying why
    expect(parseMergeDriverArgs(args)).toStrictEqual({
      kind: "invalid",
      message,
    });
  });
});
