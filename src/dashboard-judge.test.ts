import { describe, expect, test } from "vitest";

import { dashboardRecord } from "#test/dashboard";
import { VERIFIED_BY } from "#test/records";
import { RECORD } from "#test/standing";

import type { GitHubClient } from "./github-client.ts";

import { judgeSignOffs } from "./dashboard-judge.ts";
import { type RepoFile, toGitBlobId } from "./github-contents.ts";

/** The commit the run read the default branch at, with a good map. */
const OLD_HEAD = "1111111111111111111111111111111111111111";

/** The commit the default branch moved to since, with a bad map. */
const NEW_TIP = "2222222222222222222222222222222222222222";

/** The signer's login. */
const LOGIN = "jj";

/**
 * A client whose default branch has moved on to a commit with a blank name
 * for the signer, while the commit the run read at has a good map.
 */
function clientAfterABadMap(): Pick<
  GitHubClient,
  "readBranchCommit" | "readFile" | "readObjectIds" | "readPermission"
> {
  const record = fileOf(dashboardRecord({ status: "draft" }));

  return {
    readBranchCommit: () => Promise.resolve({ isOk: true, value: NEW_TIP }),
    readFile: ({ path, ref }) => {
      // The repo keeps its config in package.json, with no okf.config.json.
      if (path === "okf.config.json") {
        return Promise.resolve({ isOk: true, value: undefined });
      }

      return Promise.resolve({
        isOk: true,
        value:
          path === "package.json"
            ? manifest({ [VERIFIED_BY]: ref === OLD_HEAD ? "Ada" : " " })
            : record,
      });
    },
    readObjectIds: () => Promise.resolve({ isOk: true, value: new Map() }),
    readPermission: () => Promise.resolve({ isOk: true, value: "write" }),
  };
}

/** A file as the contents API answers for this text. */
function fileOf(text: string): RepoFile {
  const bytes = Buffer.from(text);

  return { bytes, sha: toGitBlobId(bytes), type: "file" };
}

/** A `package.json` that lets `jj` sign, with the map given. */
function manifest(displayNames: unknown): RepoFile {
  return fileOf(
    JSON.stringify({
      okf: {
        bundles: ["docs/decisions"],
        displayNames,
        signers: { [LOGIN]: VERIFIED_BY },
      },
    })
  );
}

describe("judgeSignOffs", () => {
  test("refuses a new check whose signer's display names can't be read", async () => {
    // Given - a check, and a default branch whose map has since broken
    const client = clientAfterABadMap();

    // When - judging it
    const judged = await judgeSignOffs({
      client,
      defaultBranch: "main",
      head: OLD_HEAD,
      histories: new Map(),
      repoUrl: "https://github.com/acme/kb",
      ticks: [
        {
          askedAt: "2026-12-15T10:02:00Z",
          issue: 1,
          login: LOGIN,
          path: RECORD,
        },
      ],
      waiting: [],
    });

    // Then - refused with the reason, and nothing signed
    expect(judged).toStrictEqual({
      isOk: true,
      value: expect.objectContaining({
        dropped: [],
        refused: [
          {
            login: LOGIN,
            path: RECORD,
            reason: expect.stringMatching(
              /^can't be verified: .*On main: .*okf\.displayNames/u
            ) as string,
          },
        ],
        signOffs: [],
      }) as unknown,
    });
  });

  test("takes off a waiting sign-off whose signer's display names can't be read", async () => {
    // Given - a sign-off waiting to merge, and a map that has since broken
    const client = clientAfterABadMap();

    // When - judging it
    const judged = await judgeSignOffs({
      client,
      defaultBranch: "main",
      head: OLD_HEAD,
      histories: new Map(),
      repoUrl: "https://github.com/acme/kb",
      ticks: [],
      waiting: [
        {
          at: "2026-12-15T10:02:00Z",
          blob: "0".repeat(40),
          issue: 1,
          login: LOGIN,
          path: RECORD,
        },
      ],
    });

    // Then - dropped with the reason, and not refused
    expect(judged).toStrictEqual({
      isOk: true,
      value: expect.objectContaining({
        dropped: [
          {
            login: LOGIN,
            path: RECORD,
            reason: expect.stringMatching(
              /^can't be verified: .*On main: .*okf\.displayNames/u
            ) as string,
          },
        ],
        refused: [],
        signOffs: [],
      }) as unknown,
    });
  });
});
