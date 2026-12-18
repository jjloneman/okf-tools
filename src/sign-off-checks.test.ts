import { describe, expect, test } from "vitest";

import { MAIN_REF } from "#test/sign-off";

import type { GitHubClient, PullHead } from "./github-client.ts";
import type { Outcome } from "./outcome.ts";

import { type RepoFile, toGitBlobId } from "./github-contents.ts";
import { checkHead, checkSigner } from "./sign-off-checks.ts";

/** The config file's path, as the default branch holds it. */
const CONFIG = "okf.config.json";

/** The manifest's path, as the default branch holds it. */
const PACKAGE = "package.json";

/** An open pull request's head, with its branch in `acme/kb`. */
const OPEN: PullHead = {
  branch: "topic",
  isOpen: true,
  repo: "acme/kb",
  sha: "4c2a",
};

/**
 * A client whose default branch holds these files, by path, and whose
 * access is set; a read of one it names as a string fails with that reason.
 */
function clientWith(params: {
  /** The default branch's files. @example `{ "package.json": fileOf("{}") }` */
  files: Readonly<Record<string, RepoFile | string>>;

  /** The signer's access. @example "write" */
  permission?: string;
}): {
  /** Each ref a file was read at. @example ["0f1e…"] */
  refs: string[];
} & Pick<GitHubClient, "readBranchCommit" | "readFile" | "readPermission"> {
  const { files, permission = "write" } = params;
  const refs: string[] = [];

  return {
    readBranchCommit: () => Promise.resolve({ isOk: true, value: MAIN_REF }),
    readFile: ({ path, ref }) => {
      refs.push(ref);

      const file = files[path];

      return Promise.resolve(
        typeof file === "string"
          ? { isOk: false, reason: file }
          : { isOk: true, value: file }
      );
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
      files: {
        [PACKAGE]: fileOf(
          JSON.stringify({ okf: { signers: { jj: "human:jj" } } })
        ),
      },
    });

    // When - checking jj
    const signer = await checkSigner({
      client,
      defaultBranch: "main",
      login: "jj",
    });

    // Then - their actor, read at the commit, with no display name
    expect(signer).toStrictEqual({
      isOk: true,
      value: {
        actor: "human:jj",
        displayName: { isOk: true, value: undefined },
      },
    });

    expect(client.refs).toStrictEqual([MAIN_REF, MAIN_REF]);
  });

  test("reads the signers from okf.config.json", async () => {
    // Given - a default branch naming jj in the config file, with comments
    const client = clientWith({
      files: {
        [CONFIG]: fileOf(
          '{\n  // Who signs.\n  "signers": { "jj": "human:jj" },\n}\n'
        ),
        [PACKAGE]: fileOf('{"name":"kb"}'),
      },
    });

    // When - checking jj
    const signer = await checkSigner({
      client,
      defaultBranch: "main",
      login: "jj",
    });

    // Then - their actor
    expect(signer).toMatchObject({ isOk: true, value: { actor: "human:jj" } });
  });

  test("gives the display name the default branch maps the actor to", async () => {
    // Given - a default branch naming jj, with a display name
    const okf = {
      displayNames: { "human:jj": "Wolfgang Amadeus Mozart" },
      signers: { jj: "human:jj" },
    };
    const client = clientWith({
      files: { [PACKAGE]: fileOf(JSON.stringify({ okf })) },
    });

    // When - checking jj
    const signer = await checkSigner({
      client,
      defaultBranch: "main",
      login: "jj",
    });

    // Then - the actor, and the name beside it
    expect(signer).toStrictEqual({
      isOk: true,
      value: {
        actor: "human:jj",
        displayName: { isOk: true, value: "Wolfgang Amadeus Mozart" },
      },
    });
  });

  test("lets a signer through a display-name map it can't read, saying why", async () => {
    // Given - a default branch whose display names are a list
    const okf = { displayNames: ["Wolfgang"], signers: { jj: "human:jj" } };
    const client = clientWith({
      files: { [PACKAGE]: fileOf(JSON.stringify({ okf })) },
    });

    // When - checking jj
    const signer = await checkSigner({
      client,
      defaultBranch: "main",
      login: "jj",
    });

    // Then - the actor, and why no name can be read, which only a sign-off
    // stops on
    expect(signer).toMatchObject({
      isOk: true,
      value: {
        actor: "human:jj",
        displayName: {
          isOk: false,
          reason: expect.stringMatching(
            /^On main: `okf\.displayNames` in package\.json must map/u
          ) as string,
        },
      },
    });
  });

  test.each([
    {
      description: "no config file",
      files: {},
      reason:
        "main has no okf config, in okf.config.json or package.json, so it names no one who signs.",
    },
    {
      description: "a package.json that isn't a file",
      files: { [PACKAGE]: { bytes: undefined, sha: "aaaa", type: "symlink" } },
      reason: "On main: package.json isn't a file.",
    },
    {
      description: "a package.json too big to send",
      files: { [PACKAGE]: { bytes: undefined, sha: "aaaa", type: "file" } },
      reason: "On main: package.json is over 1 megabyte",
    },
    {
      description: "an okf.config.json that's a symlink",
      files: {
        [CONFIG]: { bytes: Buffer.from("x"), sha: "aaaa", type: "file" },
      },
      reason: "On main: okf.config.json is a symlink",
    },
    {
      description: "settings in both files",
      files: {
        [CONFIG]: fileOf('{"signers":{"jj":"human:jj"}}'),
        [PACKAGE]: fileOf('{"okf":{}}'),
      },
      reason: "On main: Both okf.config.json and the `okf` key",
    },
    {
      description: "a login okf.signers doesn't name",
      files: { [PACKAGE]: fileOf(JSON.stringify({ okf: { signers: {} } })) },
      reason: "jj isn't in `okf.signers` in package.json on main",
    },
    {
      description: "a login signers in okf.config.json doesn't name",
      files: { [CONFIG]: fileOf('{"signers":{}}') },
      reason: "jj isn't in `signers` in okf.config.json on main",
    },
  ] satisfies {
    /** The row's name. @example "no config file" */
    description: string;

    /** The default branch's files. @example `{}` */
    files: Readonly<Record<string, RepoFile>>;

    /** The start of why. @example "On main: package.json isn't a file." */
    reason: string;
  }[])("refuses $description", async ({ files, reason }) => {
    // When - checking jj
    const signer = await checkSigner({
      client: clientWith({ files }),
      defaultBranch: "main",
      login: "jj",
    });

    // Then - refused, saying why
    expect(signer).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining(reason) as unknown,
    });
  });

  test.each([
    { description: "okf.config.json", path: CONFIG },
    { description: "package.json", path: PACKAGE },
  ])(
    "calls the config unread when $description can't be read",
    async ({ path }) => {
      // When - checking jj, with one file's read failing
      const signer = await checkSigner({
        client: clientWith({ files: { [path]: "GitHub answered 502" } }),
        defaultBranch: "main",
        login: "jj",
      });

      // Then - unread, never absent, naming the file
      expect(signer).toStrictEqual({
        isOk: false,
        isUnread: true,
        reason: `Couldn't read main's ${path}: GitHub answered 502`,
      });
    }
  );
});
