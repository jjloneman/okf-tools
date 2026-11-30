import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { useTestRepo } from "#test/repo";

import type { GitHubClient } from "./github-client.ts";

import { readCheckoutBlobs, setGitIdentity } from "./sign-off-checks.ts";

/** The current test's scratch repo. */
const { repo } = useTestRepo();

describe("readCheckoutBlobs", () => {
  test("reads each file's blob, leaving out one the commit doesn't have", () => {
    // Given - one committed record, its name holding a space
    repo.write("kb/my a.md", "a\n");
    repo.commitAll("record");

    // When - reading it and a missing one
    const blobs = readCheckoutBlobs({
      paths: ["kb/my a.md", "kb/gone.md"],
      repoRoot: repo.root,
    });

    // Then - only the committed one, at its blob
    expect(blobs).toStrictEqual({
      isOk: true,
      value: new Map([
        ["kb/my a.md", repo.git("rev-parse", "HEAD:kb/my a.md").trim()],
      ]),
    });
  });

  test("reads nothing for no paths", () => {
    // When/Then - an empty map, with no git call
    expect(
      readCheckoutBlobs({ paths: [], repoRoot: "/nowhere" })
    ).toStrictEqual({ isOk: true, value: new Map() });
  });

  test("says why when git can't read the checkout", () => {
    // Given - a folder that isn't a repo
    const folder = mkdtempSync(path.join(tmpdir(), "okf-blobs-"));

    // When - reading from it
    const blobs = readCheckoutBlobs({ paths: ["kb/a.md"], repoRoot: folder });

    rmSync(folder, { force: true, recursive: true });

    // Then - the reason
    expect(blobs).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining(
        "Couldn't read the checkout's records:"
      ) as unknown,
    });
  });
});

describe("setGitIdentity", () => {
  test("says why when git can't write the identity", async () => {
    // Given - a bot user's ID, and a folder that isn't a repo
    const folder = mkdtempSync(path.join(tmpdir(), "okf-identity-"));
    const client: Pick<GitHubClient, "readUserId"> = {
      readUserId: () => Promise.resolve({ isOk: true, value: 41 }),
    };

    // When - setting the identity there
    const outcome = await setGitIdentity({
      client,
      repoRoot: folder,
      slug: "okf-bot",
    }).finally(() => {
      rmSync(folder, { force: true, recursive: true });
    });

    // Then - git's reason
    expect(outcome.isOk).toBe(false);
  });
});
