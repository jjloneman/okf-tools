import { describe, expect, test } from "vitest";

import { parseIndexArgs } from "./index-command.ts";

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
