import { describe, expect, test } from "vitest";

import { parseMvArgs } from "./mv.ts";

describe("parseMvArgs", () => {
  test.each([
    {
      args: ["a.md", "sub/"],
      description: "a record and where it goes",
      options: {
        bundles: [],
        from: "a.md",
        isDryRun: false,
        shouldStub: false,
        to: "sub/",
      },
    },
    {
      args: ["--stub", "a.md", "b.md"],
      description: "--stub before the paths, taking neither as its value",
      options: {
        bundles: [],
        from: "a.md",
        isDryRun: false,
        shouldStub: true,
        to: "b.md",
      },
    },
    {
      args: ["a.md", "b.md", "--dry-run", "--bundle", "docs", "--bundle", "kb"],
      description: "--dry-run and two bundles",
      options: {
        bundles: ["docs", "kb"],
        from: "a.md",
        isDryRun: true,
        shouldStub: false,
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
      args: ["a.md", "b.md", "--yes"],
      description: "a flag it doesn't take",
      message: expect.stringContaining("--yes") as unknown,
    },
    {
      args: [],
      description: "no record",
      message: "Name the record to move, then where to move it.",
    },
    {
      args: ["a.md"],
      description: "no destination",
      message: "Name the record to move, then where to move it.",
    },
    {
      args: ["a.md", "b.md", "c.md"],
      description: "a third path",
      message: "Name the record to move, then where to move it.",
    },
    {
      args: ["a.md", "b.md", "--by", "claude-code/2.1.316"],
      description: "--by, which it no longer takes",
      message: expect.stringContaining("--by") as unknown,
    },
    {
      args: ["a.md", "b.md", "--stub=c.md"],
      description: "--stub with a value",
      message: expect.stringContaining("--stub") as unknown,
    },
    {
      args: ["a.md", "b.md", "--bundle", ""],
      description: "an empty --bundle",
      message: "--bundle needs a directory, not an empty string.",
    },
  ])("rejects $description", ({ args, message }) => {
    // When/Then - a usage error saying why
    expect(parseMvArgs(args)).toStrictEqual({ kind: "invalid", message });
  });
});
