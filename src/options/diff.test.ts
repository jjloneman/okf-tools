import { describe, expect, test } from "vitest";

import { parseDiffArgs } from "./diff.ts";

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
