import { describe, expect, test } from "vitest";

import { parseTagsArgs } from "./tags.ts";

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
