import { describe, expect, test } from "vitest";

import { parseCliArgs } from "./verify.ts";

/** The verify options when no flag is passed. */
const DEFAULTS = {
  bundles: [],
  by: undefined,
  isChanged: false,
  isDryRun: false,
  isRevoke: false,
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
      args: ["--yes", "--revoke", "--no-commit", "--by", "human:x", "a.md"],
      description: "--revoke with --yes, a record path and other flags",
      options: {
        by: "human:x",
        isRevoke: true,
        isYes: true,
        recordPaths: ["a.md"],
        shouldCommit: false,
      },
    },
    {
      args: ["--stale-in", "P1Y2M"],
      description: "--stale-in in years and months",
      options: { staleIn: "P1Y2M" },
    },
    {
      args: ["--yes", "--changed", "--dry-run"],
      description: "--dry-run with --yes",
      options: { isChanged: true, isDryRun: true, isYes: true },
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
      args: ["--yes", "--by", "-h", "a.md"],
      description: "-h where a flag's value should be",
      message: expect.stringContaining("--by=-XYZ") as unknown,
    },
    {
      args: ["--yes", "--changed", "--bundle", ""],
      description: "an empty --bundle",
      message: "--bundle needs a directory, not an empty string.",
    },
    {
      args: ["--dry-run"],
      description: "--dry-run without --yes",
      message:
        "--dry-run needs --yes; without it, the prompts ask before anything is written.",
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
    {
      args: ["--revoke", "a.md"],
      description: "--revoke without --yes",
      message: "--revoke needs --yes and at least one record path.",
    },
    {
      args: ["--yes", "--revoke"],
      description: "--revoke with no record path",
      message: "--revoke needs --yes and at least one record path.",
    },
    {
      args: ["--revoke"],
      description: "--revoke alone",
      message: "--revoke needs --yes and at least one record path.",
    },
    {
      args: ["--yes", "--revoke", "--changed"],
      description: "--revoke with --changed",
      message: "--revoke takes the record paths to revoke, not --changed.",
    },
    {
      args: ["--yes", "--revoke", "--stale-in", "P90D", "a.md"],
      description: "--revoke with --stale-in",
      message: "--stale-in dates a sign-off, so it doesn't go with --revoke.",
    },
  ])("rejects $description", ({ args, message }) => {
    // When/Then - a usage error saying why
    expect(parseCliArgs(args)).toStrictEqual({ kind: "invalid", message });
  });
});
