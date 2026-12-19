import { expect, test } from "vitest";

import type { StandingClient } from "./github-standing.ts";
import type { Outcome } from "./outcome.ts";

import { syncStandingPull } from "./sign-off-branch.ts";

test("opens no other pull request when someone settles the one open meanwhile", async () => {
  // Given - a pull request open at the start, and none once the branch moved
  const calls: string[] = [];
  const note =
    <T>(name: string, value: T) =>
    (): Promise<Outcome<T>> => {
      calls.push(name);

      return Promise.resolve({ isOk: true, value });
    };
  const client: StandingClient = {
    closePull: note("closePull", undefined),
    commitFiles: note("commitFiles", "9f3c"),
    createPull: note("createPull", 513),
    findOpenPull: note("findOpenPull", undefined),
    moveBranch: note("moveBranch", undefined),
    readBranch: note("readBranch", undefined),
    readChanges: note("readChanges", new Map<string, string>()),
    updatePull: note("updatePull", undefined),
  };

  // When - bringing it in line with one sign-off
  const synced = await syncStandingPull({
    base: "main",
    client,
    files: [{ path: "docs/a.md", text: "A\n" }],
    head: "4c2a",
    message: "docs: verify",
    repoUrl: "https://github.com/o/r",
    signOffs: [
      {
        at: "2026-12-16T20:00:00Z",
        blob: "3b18",
        issue: 1,
        login: "jj",
        path: "docs/a.md",
      },
    ],
    state: { branchCommit: "8e2b", openPull: 512, recorded: undefined },
  });

  // Then - nothing waits, and none opens
  expect(synced).toStrictEqual({ isOk: true, value: undefined });
  expect(calls).toStrictEqual(["commitFiles", "moveBranch", "findOpenPull"]);
});

test("links each record in the pull request's text at the default branch's commit the branch is built on", async () => {
  // Given - no pull request yet, and a client that keeps the text it's given
  const bodies: string[] = [];
  const done =
    <T>(value: T) =>
    (): Promise<Outcome<T>> =>
      Promise.resolve({ isOk: true, value });
  const client: StandingClient = {
    closePull: done(undefined),
    commitFiles: done("9f3c"),
    createPull: ({ body }) => {
      bodies.push(body);

      return Promise.resolve({ isOk: true, value: 513 });
    },
    findOpenPull: done(undefined),
    moveBranch: done(undefined),
    readBranch: done(undefined),
    readChanges: done(new Map<string, string>()),
    updatePull: done(undefined),
  };

  // When - bringing it in line with one sign-off on main's 4c2a
  await syncStandingPull({
    base: "main",
    client,
    files: [{ path: "docs/a.md", text: "A\n" }],
    head: "4c2a",
    message: "docs: verify",
    repoUrl: "https://github.com/o/r",
    signOffs: [
      {
        at: "2026-12-16T20:00:00Z",
        blob: "3b18",
        issue: 1,
        login: "jj",
        path: "docs/a.md",
      },
    ],
    state: {
      branchCommit: undefined,
      openPull: undefined,
      recorded: undefined,
    },
  });

  // Then - the record links to its page at 4c2a
  expect(bodies[0]).toContain(
    "1. [`docs/a.md`](https://github.com/o/r/blob/4c2a/docs/a.md)"
  );
});

test("opens no second pull request when it can't look for the first", async () => {
  // Given - a branch it can move, and a list of pull requests it can't read
  const calls: string[] = [];
  const note =
    <T>(name: string, value: T) =>
    (): Promise<Outcome<T>> => {
      calls.push(name);

      return Promise.resolve({ isOk: true, value });
    };
  const client: StandingClient = {
    closePull: note("closePull", undefined),
    commitFiles: note("commitFiles", "9f3c"),
    createPull: note("createPull", 512),
    findOpenPull: () => Promise.resolve({ isOk: false, reason: "502" }),
    moveBranch: note("moveBranch", undefined),
    readBranch: note("readBranch", undefined),
    readChanges: note("readChanges", new Map<string, string>()),
    updatePull: note("updatePull", undefined),
  };

  // When - bringing it in line with one sign-off
  const synced = await syncStandingPull({
    base: "main",
    client,
    files: [{ path: "docs/a.md", text: "A\n" }],
    head: "4c2a",
    message: "docs: verify",
    repoUrl: "https://github.com/o/r",
    signOffs: [
      {
        at: "2026-12-16T20:00:00Z",
        blob: "3b18",
        issue: 1,
        login: "jj",
        path: "docs/a.md",
      },
    ],
    state: {
      branchCommit: undefined,
      openPull: undefined,
      recorded: undefined,
    },
  });

  // Then - it fails, with none opened
  expect(synced).toStrictEqual({ isOk: false, reason: "502" });
  expect(calls).toStrictEqual(["commitFiles", "moveBranch"]);
});
