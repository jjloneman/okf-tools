import { describe, expect, test, vi } from "vitest";

import { listDirtyPaths } from "./git-paths.ts";

/** Holds the error the mocked `execFileSync` throws; each test sets it. */
const { failure } = vi.hoisted(() => ({
  failure: { error: new Error("unset") },
}));

// Stands in for git failing in ways no real test machine shows.
vi.mock(import("node:child_process"), () => ({
  execFileSync: () => {
    throw failure.error;
  },
}));

describe("listDirtyPaths when git status prints nothing", () => {
  test.for([
    { description: "no stderr", error: new Error("killed") },
    {
      description: "an empty stderr",
      error: Object.assign(new Error("killed"), { stderr: "  \n" }),
    },
  ])("names the path and the error, given $description", ({ error }) => {
    // Given - git status failing without a message
    failure.error = error;

    // When/Then - the error's own message
    expect(
      listDirtyPaths({ filePaths: ["a.md"], repoRoot: "/" })
    ).toStrictEqual({
      isOk: false,
      reason: "Couldn't read git status for a.md: killed",
    });
  });
});
