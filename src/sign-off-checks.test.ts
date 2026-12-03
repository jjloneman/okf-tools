import { describe, expect, test } from "vitest";

import type { GitHubClient, PullHead } from "./github-client.ts";
import type { RepoFile } from "./github-contents.ts";
import type { Outcome } from "./outcome.ts";

import { toGitBlobId } from "./github-contents.ts";
import { checkHead, checkSigner } from "./sign-off-checks.ts";

/** An open pull request's head, with its branch in `acme/kb`. */
const OPEN: PullHead = {
  branch: "topic",
  isOpen: true,
  repo: "acme/kb",
  sha: "4c2a",
};

/** The commit the signer list is read at. */
const SHA = "0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c";

/** A client whose default branch holds the file, and whose access is set. */
function clientWith(params: {
  /** The default branch's package.json, if any. @example `fileOf("{}")` */
  file: RepoFile | undefined;

  /** The signer's access. @example "write" */
  permission?: string;
}): {
  /** Each ref a file was read at. @example ["0f1e…"] */
  refs: string[];
} & Pick<GitHubClient, "readBranchCommit" | "readFile" | "readPermission"> {
  const { file, permission = "write" } = params;
  const refs: string[] = [];

  return {
    readBranchCommit: () => Promise.resolve({ isOk: true, value: SHA }),
    readFile: ({ ref }) => {
      refs.push(ref);

      return Promise.resolve({ isOk: true, value: file });
    },
    readPermission: () => Promise.resolve({ isOk: true, value: permission }),
    refs,
  };
}

/** A file as the contents API answers for this text. */
function fileOf(text: string): RepoFile {
  const bytes = Buffer.from(text);

  return { bytes, sha: toGitBlobId(bytes), type: "file" };
}

describe("checkHead", () => {
  test.each([
    {
      description: "a head it couldn't read",
      head: { isOk: false, reason: "GitHub answered 404" },
      reason: "Couldn't read the pull request: GitHub answered 404",
    },
    {
      description: "a closed pull request",
      head: { isOk: true, value: { ...OPEN, isOpen: false } },
      reason: "The pull request isn't open",
    },
    {
      description: "a fork's branch",
      head: { isOk: true, value: { ...OPEN, repo: "fork/kb" } },
      reason: "The pull request's branch isn't in this repo",
    },
  ] satisfies {
    /** The row's name. @example "a fork's branch" */
    description: string;

    /** GitHub's answer. @example `{ isOk: true, value }` */
    head: Outcome<PullHead>;

    /** The start of why. @example "The pull request isn't open" */
    reason: string;
  }[])("refuses $description", ({ head, reason }) => {
    // When/Then - refused, saying why
    expect(checkHead({ fullName: "acme/kb", head })).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining(reason) as unknown,
    });
  });

  test("gives an open pull request's branch and commit in this repo", () => {
    // When/Then - the branch and the commit
    expect(
      checkHead({ fullName: "acme/kb", head: { isOk: true, value: OPEN } })
    ).toStrictEqual({ isOk: true, value: { branch: "topic", sha: "4c2a" } });
  });
});

describe("checkSigner", () => {
  test("gives the actor a writer's login maps to, read at the branch's commit", async () => {
    // Given - a default branch naming jj
    const client = clientWith({
      file: fileOf(JSON.stringify({ okf: { signers: { jj: "human:jj" } } })),
    });

    // When - checking jj
    const signer = await checkSigner({
      client,
      defaultBranch: "main",
      login: "jj",
    });

    // Then - their actor, read at the commit
    expect(signer).toStrictEqual({ isOk: true, value: "human:jj" });
    expect(client.refs).toStrictEqual([SHA]);
  });

  test.each([
    {
      description: "no package.json",
      file: undefined,
      reason: "main has no package.json",
    },
    {
      description: "a package.json that isn't a file",
      file: { bytes: undefined, sha: "aaaa", type: "symlink" },
      reason: "package.json on main isn't a file",
    },
    {
      description: "a package.json too big to send",
      file: { bytes: undefined, sha: "aaaa", type: "file" },
      reason: "package.json on main is over 1 megabyte",
    },
    {
      description: "a login okf.signers doesn't name",
      file: fileOf(JSON.stringify({ okf: { signers: {} } })),
      reason: "jj isn't in `okf.signers` on main",
    },
  ])("refuses $description", async ({ file, reason }) => {
    // When - checking jj
    const signer = await checkSigner({
      client: clientWith({ file }),
      defaultBranch: "main",
      login: "jj",
    });

    // Then - refused, saying why
    expect(signer).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining(reason) as unknown,
    });
  });
});
