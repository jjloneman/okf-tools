import { describe, expect, test } from "vitest";

import { parseGuideArgs } from "./guide.ts";

describe("parseGuideArgs", () => {
  test.each([
    { args: [], description: "no arguments", expected: { kind: "guide" } },
    { args: ["--help"], description: "--help", expected: { kind: "help" } },
    {
      args: ["-h", "--bogus"],
      description: "-h beside an unknown flag",
      expected: { kind: "help" },
    },
    {
      args: ["--bogus"],
      description: "an unknown flag",
      expected: {
        kind: "invalid",
        message: expect.stringContaining("--bogus") as unknown as string,
      },
    },
    {
      args: ["verify"],
      description: "a positional argument",
      expected: {
        kind: "invalid",
        message: "okf guide takes no arguments, but was given verify.",
      },
    },
  ])("reads $description", ({ args, expected }) => {
    // Given/When/Then - the guide, help, or why the arguments can't run
    expect(parseGuideArgs(args)).toStrictEqual(expected);
  });
});
