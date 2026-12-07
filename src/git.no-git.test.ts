import { describe, expect, test, vi } from "vitest";

import { describeGitFailure, findRepoRoot } from "./git.ts";

/** Holds the error the mocked `execFileSync` throws; each test sets it. */
const { failure } = vi.hoisted(() => {
  /** What the mocked `execFileSync` throws. */
  const holder: {
    /** The thrown value, not always an Error. @example `new Error("x")` */
    error: unknown;
  } = { error: new Error("unset") };

  return { failure: holder };
});

// Stands in for git failing in ways no real test machine shows.
vi.mock(import("node:child_process"), () => ({
  execFileSync: () => {
    throw failure.error;
  },
}));

describe("findRepoRoot when git can't run", () => {
  test("says git is missing rather than blaming the directory", () => {
    // Given - no git binary
    failure.error = Object.assign(new Error("spawn git ENOENT"), {
      code: "ENOENT",
    });

    // When/Then - the missing binary named
    expect(findRepoRoot("/")).toStrictEqual({
      isOk: false,
      reason: "git isn't installed, or isn't on PATH.",
    });
  });

  test.each([
    {
      description: "no stderr, status, or signal, such as EACCES",
      error: Object.assign(new Error("spawnSync git EACCES"), {
        code: "EACCES",
      }),
      expected: "spawnSync git EACCES",
    },
    {
      description: "a thrown value that isn't an Error",
      error: "boom",
      expected: "boom",
    },
    {
      description: "a blank stderr and a signal",
      error: Object.assign(new Error("Command failed"), {
        signal: "SIGTERM",
        status: null,
        stderr: " \n",
      }),
      expected: "git was stopped by SIGTERM",
    },
    {
      description: "an empty stderr and an exit status",
      error: Object.assign(new Error("Command failed"), {
        signal: null,
        status: 3,
        stderr: "",
      }),
      expected: "git exited with status 3",
    },
  ])("says how git failed with $description", ({ error, expected }) => {
    // Given - git failing without printing why
    failure.error = error;

    // When/Then - the signal or status named, never a blank reason
    expect(findRepoRoot("/")).toStrictEqual({
      isOk: false,
      reason: `Couldn't find the repo root: ${expected}`,
    });
  });
});

describe("describeGitFailure", () => {
  test.each([
    {
      description: "stderr over a signal and a status",
      error: Object.assign(new Error("Command failed: git log"), {
        signal: "SIGTERM",
        status: 1,
        stderr: "fatal: bad revision\n",
      }),
      expected: "fatal: bad revision",
    },
    {
      description: "a signal over a status when stderr is blank",
      error: Object.assign(new Error("Command failed: git log"), {
        signal: "SIGKILL",
        status: 1,
        stderr: "\n",
      }),
      expected: "git was stopped by SIGKILL",
    },
    {
      description: "the status when stderr is empty and no signal",
      error: Object.assign(new Error("Command failed: git log"), {
        signal: null,
        status: 3,
        stderr: "",
      }),
      expected: "git exited with status 3",
    },
    {
      description: "the error when git left nothing else",
      error: new Error("Command failed: git log"),
      expected: "Command failed: git log",
    },
  ])("names $description", ({ error, expected }) => {
    // Given/When/Then - the most telling cause git left
    expect(describeGitFailure(error)).toBe(expected);
  });
});
