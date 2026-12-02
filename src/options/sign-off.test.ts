import { describe, expect, test } from "vitest";

import { parseSignOffArgs } from "./sign-off.ts";

describe("parseSignOffArgs", () => {
  test("takes no paths or flags", () => {
    // When/Then - no options
    expect(parseSignOffArgs([])).toStrictEqual({
      kind: "options",
      options: {},
    });
  });

  test.each([
    { args: ["--help"], description: "--help" },
    { args: ["-h", "--all"], description: "-h beside a flag it doesn't take" },
  ])("asks for help with $description", ({ args }) => {
    // When/Then - help, whatever else was passed
    expect(parseSignOffArgs(args)).toStrictEqual({ kind: "help" });
  });

  test.each([
    {
      args: ["kb/a.md"],
      description: "a path",
      text: "okf sign-off takes no paths, but was given kb/a.md.",
    },
    { args: ["--all"], description: "a flag it doesn't take", text: "--all" },
  ])("rejects $description", ({ args, text }) => {
    // When/Then - a usage error naming it
    expect(parseSignOffArgs(args)).toStrictEqual({
      kind: "invalid",
      message: expect.stringContaining(text) as unknown,
    });
  });
});
