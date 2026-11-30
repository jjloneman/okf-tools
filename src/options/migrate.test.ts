import { describe, expect, test } from "vitest";

import { parseMigrateArgs } from "./migrate.ts";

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
