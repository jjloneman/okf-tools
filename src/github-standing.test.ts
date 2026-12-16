import { describe, expect, test } from "vitest";

import {
  createStandingClient,
  type StandingClient,
} from "./github-standing.ts";

/** Build a client GitHub gives the same answer to, whatever it asks. */
function clientFor(body: unknown, status = 200): StandingClient {
  return createStandingClient({
    apiUrl: "https://api.github.com",
    fetch: () => Promise.resolve(Response.json(body, { status })),
    owner: "o",
    repo: "r",
    token: "t",
  });
}

/** A commit of one file. */
const COMMIT = {
  files: [{ path: "docs/a.md", text: "A\n" }],
  message: "m",
  parent: "4c2a",
};

describe("createStandingClient", () => {
  test.each([
    {
      answer: { data: { repository: { object: null } } },
      description: "the commit isn't there",
      reason: "without the tree of 4c2a",
    },
    {
      answer: {
        data: { repository: { object: { f0: null, tree: { oid: "9f3c" } } } },
      },
      description: "a file isn't there",
      reason: "without the mode of docs/a.md",
    },
  ])("makes no commit when $description", async ({ answer, reason }) => {
    // When/Then - refused, saying what's missing
    expect(await clientFor(answer).commitFiles(COMMIT)).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining(reason) as unknown,
    });
  });

  test("reads no changes when GitHub lists none", async () => {
    // When/Then - an empty map
    expect(
      await clientFor({}).readChanges({ base: "4c2a", commit: "4c2a" })
    ).toStrictEqual({ isOk: true, value: new Map() });
  });

  test("reads no branch only when GitHub says it isn't there", async () => {
    // When/Then - nothing for a 404, and a failure for the rest
    expect(await clientFor({}, 404).readBranch("b")).toStrictEqual({
      isOk: true,
      value: undefined,
    });

    expect((await clientFor({}, 500).readBranch("b")).isOk).toBe(false);
  });

  test.each([
    { description: "a fork", head: { ref: "b", repo: { full_name: "e/r" } } },
    { description: "a deleted repo", head: { ref: "b", repo: null } },
    { description: "a branch", head: { ref: "c", repo: { full_name: "o/r" } } },
  ])(
    "finds no pull request from $description that isn't ours",
    async ({ head }) => {
      // When/Then - none
      expect(
        await clientFor([
          { base: { ref: "main" }, head, number: 4 },
        ]).findOpenPull({ base: "main", branch: "b" })
      ).toStrictEqual({ isOk: true, value: undefined });
    }
  );

  test("finds no pull request into another branch", async () => {
    // When/Then - none
    expect(
      await clientFor([
        {
          base: { ref: "next" },
          head: { ref: "b", repo: { full_name: "o/r" } },
          number: 4,
        },
      ]).findOpenPull({ base: "main", branch: "b" })
    ).toStrictEqual({ isOk: true, value: undefined });
  });
});
