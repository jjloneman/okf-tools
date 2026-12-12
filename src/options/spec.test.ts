import { describe, expect, test } from "vitest";

import { normalizeSectionId, parseSpecArgs } from "./spec.ts";

describe("parseSpecArgs", () => {
  test.each([
    {
      args: [],
      description: "no arguments",
      expected: { kind: "spec", section: undefined },
    },
    {
      args: ["--section", "7"],
      description: "a section",
      expected: { kind: "spec", section: "7" },
    },
    {
      args: ["--section=§5.2"],
      description: "a section written as the spec cites it",
      expected: { kind: "spec", section: "5.2" },
    },
    { args: ["--path"], description: "--path", expected: { kind: "path" } },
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
      args: ["SPEC.md"],
      description: "a positional argument",
      expected: {
        kind: "invalid",
        message: "okf spec takes no paths, but was given SPEC.md.",
      },
    },
    {
      args: ["--section="],
      description: "an empty section",
      expected: {
        kind: "invalid",
        message: "--section needs a value, not an empty string.",
      },
    },
    {
      args: ["--section", "5", "--section", "7"],
      description: "two sections",
      expected: { kind: "invalid", message: "Pass --section once." },
    },
    {
      args: ["--path", "--section", "7"],
      description: "--path with a section",
      expected: {
        kind: "invalid",
        message: "--path prints the file's path, so it takes no --section.",
      },
    },
    {
      args: ["--section", "open"],
      description: "a section that isn't an id",
      expected: {
        kind: "invalid",
        message:
          "--section takes a section number, such as 7 or 5.2, or an appendix letter, such as A, but was given open.",
      },
    },
  ])("reads $description", ({ args, expected }) => {
    // Given/When/Then - the spec, its path, help, or why the line can't run
    expect(parseSpecArgs(args)).toStrictEqual(expected);
  });
});

describe("normalizeSectionId", () => {
  test.each([
    { description: "a number", expected: "7", value: "7" },
    { description: "a trailing dot", expected: "7", value: "7." },
    { description: "a subsection", expected: "13.1", value: "13.1" },
    { description: "a section sign", expected: "5.2", value: "§ 5.2" },
    { description: "a lowercase appendix", expected: "A", value: "a" },
    { description: "an appendix's name", expected: "B", value: "Appendix B" },
    { description: "an appendix subsection", expected: "B.1", value: "b.1" },
    { description: "spaces around it", expected: "7", value: " 7 " },
    { description: "a word", expected: undefined, value: "open" },
    { description: "two letters", expected: undefined, value: "AB" },
    { description: "a dot alone", expected: undefined, value: "." },
    { description: "a double dot", expected: undefined, value: "5..2" },
  ])("reads $description", ({ expected, value }) => {
    // Given/When/Then - the id a heading carries, or none
    expect(normalizeSectionId(value)).toBe(expected);
  });
});
