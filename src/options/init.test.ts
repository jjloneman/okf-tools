import { describe, expect, test } from "vitest";

import { INIT_PARTS } from "../init-parts.ts";
import { INIT_USAGE, parseInitArgs } from "./init.ts";

describe("parseInitArgs", () => {
  const INIT_DEFAULTS = {
    bundles: [],
    by: undefined,
    gitConfig: "include",
    isCheck: false,
    listFormat: undefined,
    shouldWriteClaudeHook: false,
    shouldWriteCopilot: false,
    shouldWriteDashboard: false,
    shouldWriteWorkflows: false,
    signOffEnvironment: undefined,
    skippedParts: [],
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
    {
      args: ["--dashboard"],
      description: "--dashboard, which implies no other caller",
      options: { shouldWriteDashboard: true },
    },
    {
      args: ["--check", "--dashboard"],
      description: "--check with --dashboard",
      options: { isCheck: true, shouldWriteDashboard: true },
    },
    {
      args: ["--workflows"],
      description: "--workflows",
      options: { shouldWriteWorkflows: true },
    },
    {
      args: ["--check", "--workflows"],
      description: "--check with --workflows",
      options: { isCheck: true, shouldWriteWorkflows: true },
    },
    {
      args: ["--sign-off-environment", "okf-sign-off"],
      description: "--sign-off-environment, which implies --workflows",
      options: {
        shouldWriteWorkflows: true,
        signOffEnvironment: "okf-sign-off",
      },
    },
    {
      args: ["--skip", "skills", "--skip", "agent-block", "--skip", "skills"],
      description: "--skip, each part once, sorted",
      options: { skippedParts: ["agent-block", "skills"] },
    },
    {
      args: ["--list"],
      description: "--list, as text",
      options: { listFormat: "text" },
    },
    {
      args: ["--list", "--format", "json"],
      description: "--list with --format",
      options: { listFormat: "json" },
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
    {
      args: ["--list", "--check"],
      description: "--list with --check",
      message: "--list only reports, so it takes no other flag but --format.",
    },
    {
      args: ["--list", "--bundle", "docs/decisions"],
      description: "--list with a flag that writes",
      message: "--list only reports, so it takes no other flag but --format.",
    },
    {
      args: ["--format", "json"],
      description: "--format without --list",
      message: "--format sets how --list prints, so pass it with --list.",
    },
    {
      args: ["--list", "--format", "yaml"],
      description: "an unknown format",
      message: '--format takes json or text, not "yaml".',
    },
    {
      args: ["--list", "docs"],
      description: "--list with a path",
      message: "okf init takes no paths, but was given docs.",
    },
  ])("refuses $description", ({ args, message }) => {
    // When/Then - a usage error that says what to pass instead
    expect(parseInitArgs(args)).toStrictEqual({ kind: "invalid", message });
  });

  test("names every part --skip takes in the help", () => {
    // When/Then - a line for each, so a new part isn't left out
    for (const { name } of INIT_PARTS) {
      expect(INIT_USAGE).toContain(`\n  - ${name}, `);
    }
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
  const others = String.raw` --by, --claude-hook, --copilot, --dashboard,`;
  const workflowFlags = String.raw` --workflows, --sign-off-environment,`;
  const skipFlag = String.raw` or --skip\.$`;

  /** The refusal of any other flag beside `--git-config-only`. */
  const onlyRefusal = new RegExp(
    [command, scope, refused, others, workflowFlags, skipFlag].join(""),
    "u"
  );

  const checkCommand = String.raw`^--check writes nothing,`;
  const checkRefused = String.raw` so it takes no --bundle, --by,`;
  const checkFlag = String.raw` --sign-off-environment, or --skip;`;
  const checkPass = String.raw` pass --workflows or --dashboard`;
  const checkHint = String.raw` to check the callers\.$`;

  /** The refusal of a writing flag beside `--check`. */
  const checkRefusal = new RegExp(
    `${checkCommand}${checkRefused}${checkFlag}${checkPass}${checkHint}`,
    "u"
  );

  const skipTakes = String.raw`^--skip takes one part at a time,`;
  const skipEach = String.raw` each one of agent-block,`;
  const skipRest = String.raw` merge-driver, skills\.$`;

  const environmentNeeds = String.raw`^--sign-off-environment needs the name`;
  const environmentWhat = String.raw` of the environment that holds the`;
  const environmentExample = String.raw` app's secrets, such as okf-sign-off\.$`;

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
      message: checkRefusal,
    },
    {
      args: ["--check", "--by", "human:x"],
      description: "--check with --by",
      message: checkRefusal,
    },
    {
      args: ["--check", "--sign-off-environment", "okf-sign-off"],
      description: "--check with --sign-off-environment",
      message: checkRefusal,
    },
    {
      args: ["--check", "--skip", "skills"],
      description: "--check with --skip",
      message: checkRefusal,
    },
    ...["bogus", "", "Skills", "agent-block,skills"].map((part) => ({
      args: ["--skip", "skills", "--skip", part],
      description: `--skip ${JSON.stringify(part)}`,
      message: new RegExp(`${skipTakes}${skipEach}${skipRest}`, "u"),
    })),
    {
      args: ["--sign-off-environment", " "],
      description: "a blank --sign-off-environment",
      message: new RegExp(
        `${environmentNeeds}${environmentWhat}${environmentExample}`,
        "u"
      ),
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
      ["--dashboard"],
      ["--workflows"],
      ["--sign-off-environment", "okf-sign-off"],
      ["--skip", "skills"],
    ].map((flag) => ({
      args: ["--git-config-only", ...flag],
      description: `--git-config-only with ${flag[0] ?? ""}`,
      message: onlyRefusal,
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
