import { describe, expect, test } from "vitest";

import { parseInitArgs } from "./init.ts";

describe("parseInitArgs", () => {
  const INIT_DEFAULTS = {
    bundles: [],
    by: undefined,
    gitConfig: "include",
    isCheck: false,
    shouldWriteClaudeHook: false,
    shouldWriteCopilot: false,
  };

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
        "--claude-hook",
        "--copilot",
      ],
      description: "every writing flag",
      options: {
        bundles: ["a", "b"],
        by: "human:x",
        shouldWriteClaudeHook: true,
        shouldWriteCopilot: true,
      },
    },
    {
      args: ["--check", "--claude-hook"],
      description: "--check with --claude-hook",
      options: { isCheck: true, shouldWriteClaudeHook: true },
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

  const command = String.raw`^--git-config-only sets only`;
  const scope = String.raw` this clone's git config,`;
  const refused = String.raw` so it takes no --bundle,`;
  const others = String.raw` --by, --claude-hook, or --copilot\.$`;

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
    ...[
      ["--bundle", "docs"],
      ["--by", "human:x"],
      ["--claude-hook"],
      ["--copilot"],
    ].map((flag) => ({
      args: ["--git-config-only", ...flag],
      description: `--git-config-only with ${flag[0] ?? ""}`,
      message: new RegExp(
        String.raw`${command}${scope}${refused}${others}`,
        "u"
      ),
    })),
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
