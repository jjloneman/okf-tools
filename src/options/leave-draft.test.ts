import { describe, expect, test } from "vitest";

import { parseLeaveDraftArgs } from "./leave-draft.ts";

describe("parseLeaveDraftArgs", () => {
  test.each([
    {
      args: [],
      description: "nothing, for the prompts",
      options: {
        isDryRun: false,
        isYes: false,
        pr: undefined,
        requested: undefined,
      },
    },
    {
      args: ["--yes", "ALL", "--pr", "147"],
      description: "--yes with all in any case, and --pr",
      options: { isDryRun: false, isYes: true, pr: 147, requested: "all" },
    },
    {
      args: ["-y", "--dry-run", "./kb/a.md", "kb/b.md", "kb/a.md"],
      description: "--yes with paths, deduplicated, and --dry-run",
      options: {
        isDryRun: true,
        isYes: true,
        pr: undefined,
        requested: ["kb/a.md", "kb/b.md"],
      },
    },
  ])("reads $description", ({ args, options }) => {
    // Given - a command line

    // When - it's parsed
    const parsed = parseLeaveDraftArgs(args);

    // Then - it's a run with those options
    expect(parsed).toStrictEqual({ kind: "options", options });
  });

  test.each([
    {
      args: ["--pr", "#147"],
      description: "--pr with no number",
      message: "--pr takes a pull request's number, such as 147.",
    },
    {
      args: ["--pr", "0147"],
      description: "--pr with a leading zero",
      message: "--pr takes a pull request's number, such as 147.",
    },
    {
      args: ["--yes", "all", "kb/a.md"],
      description: "all and a path",
      message: "Pass all or record paths, not both.",
    },
    {
      args: ["kb/a.md"],
      description: "a path without --yes",
      message:
        "all and record paths need --yes; without it, drafts are picked in the prompts.",
    },
    {
      args: ["--yes"],
      description: "--yes alone",
      message: "--yes needs all or at least one record path.",
    },
    {
      args: ["--dry-run"],
      description: "--dry-run without --yes",
      message:
        "--dry-run needs --yes; without it, the prompts ask before anything is posted.",
    },
  ])("refuses $description", ({ args, message }) => {
    // Given - a command line that can't run

    // When - it's parsed
    const parsed = parseLeaveDraftArgs(args);

    // Then - it says why
    expect(parsed).toStrictEqual({ kind: "invalid", message });
  });

  test("answers --help", () => {
    // Given - --help with other flags

    // When - it's parsed
    const parsed = parseLeaveDraftArgs(["--yes", "--help"]);

    // Then - help wins
    expect(parsed).toStrictEqual({ kind: "help" });
  });
});
