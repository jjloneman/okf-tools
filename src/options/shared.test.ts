import { describe, expect, test } from "vitest";

import type { CommandFlags } from "./shared.ts";

import {
  findBundleFlagProblem,
  findBundlesProblem,
  findNoPathsProblem,
  findRecordPathsProblem,
  readCommandLine,
} from "./shared.ts";

/** `--help` and one string flag, as a command has. */
const PROBE_FLAGS = {
  by: { type: "string" },
  help: { short: "h", type: "boolean" },
} as const satisfies CommandFlags;

describe("readCommandLine", () => {
  test("hands back the line when it holds no --help", () => {
    // When - reading a valid line
    const read = readCommandLine({
      args: ["--by", "human:x", "a.md"],
      flags: PROBE_FLAGS,
    });

    // Then - the line, for the command's own checks, whose values parseArgs
    // builds with no prototype
    expect(read).toStrictEqual({
      kind: "line",
      line: {
        positionals: ["a.md"],
        values: Object.assign(Object.create(null) as object, {
          by: "human:x",
        }),
      },
    });
  });

  test.each([
    { args: ["--help"], description: "--help" },
    { args: ["a.md", "-h"], description: "-h after a path" },
    { args: ["--bogus", "--help"], description: "--help beside a bad flag" },
    { args: ["--help", "--by"], description: "--help beside a missing value" },
    {
      args: ["--by", "-h", "--help"],
      description: "--help after -h as a value",
    },
  ])("asks for help with $description", ({ args }) => {
    // When/Then - help, even where the strict parse throws
    expect(readCommandLine({ args, flags: PROBE_FLAGS })).toStrictEqual({
      kind: "help",
    });
  });

  test.each([
    { args: ["--by", "-h"], description: "-h" },
    { args: ["--by", "--help", "a.md"], description: "--help" },
  ])("refuses $description where a flag's value should be", ({ args }) => {
    // When - reading a flag whose value looks like help
    const read = readCommandLine({ args, flags: PROBE_FLAGS });

    // Then - a usage error that says how to pass the value, not help
    expect(read).toStrictEqual({
      kind: "invalid",
      message: expect.stringContaining("--by=-XYZ") as unknown,
    });
  });

  test("refuses --help after --bogus where a flag's value should be", () => {
    // When - reading an unknown flag, then --help as a known flag's value
    const read = readCommandLine({
      args: ["--bogus", "--by", "--help"],
      flags: PROBE_FLAGS,
    });

    // Then - a usage error, since --help is --by's value, not a request
    expect(read).toStrictEqual({
      kind: "invalid",
      message: expect.stringContaining("--bogus") as unknown,
    });
  });

  test("turns a refused flag into a usage error with its message", () => {
    // Given - a line with a flag the parser doesn't take
    const args = ["--bogus"];

    // When - reading it
    const read = readCommandLine({ args, flags: PROBE_FLAGS });

    // Then - the parser's own message, as a usage error
    expect(read).toStrictEqual({
      kind: "invalid",
      message: expect.stringContaining("--bogus") as unknown,
    });
  });
});

describe("findBundleFlagProblem", () => {
  test.each([
    { bundles: [], description: "no --bundle", problem: undefined },
    { bundles: ["docs"], description: "a directory", problem: undefined },
    {
      bundles: ["docs", ""],
      description: "an empty --bundle",
      problem: "--bundle needs a directory, not an empty string.",
    },
  ])("judges $description", ({ bundles, problem }) => {
    // When/Then - the problem, or none
    expect(findBundleFlagProblem(bundles)).toBe(problem);
  });
});

describe("findBundlesProblem", () => {
  test.each([
    {
      bundles: [],
      description: "no paths and no --bundle",
      positionals: [],
      problem: undefined,
    },
    {
      bundles: [""],
      description: "a path before an empty --bundle",
      positionals: ["a.md", "b.md"],
      problem: "okf tags takes no paths, but was given a.md.",
    },
    {
      bundles: [""],
      description: "an empty --bundle",
      positionals: [],
      problem: "--bundle needs a directory, not an empty string.",
    },
  ])("judges $description", ({ bundles, positionals, problem }) => {
    // When/Then - the first problem, the extra path before the bundle
    expect(
      findBundlesProblem({ bundles, command: "okf tags", positionals })
    ).toBe(problem);
  });
});

describe("findNoPathsProblem", () => {
  test.each([
    { description: "no path", positionals: [], problem: undefined },
    {
      description: "paths",
      positionals: ["verify", "a.md"],
      problem: "okf guide takes no paths, but was given verify.",
    },
  ])("judges $description", ({ positionals, problem }) => {
    // When/Then - the problem, naming the first path, or none
    expect(findNoPathsProblem({ command: "okf guide", positionals })).toBe(
      problem
    );
  });
});

describe("findRecordPathsProblem", () => {
  test.each([
    {
      description: "no path",
      positionals: [],
      problem: "Name at least one record.",
    },
    { description: "a path", positionals: ["a.md"], problem: undefined },
  ])("judges $description", ({ positionals, problem }) => {
    // When/Then - the problem, or none
    expect(findRecordPathsProblem(positionals)).toBe(problem);
  });
});
