import { describe, expect, test } from "vitest";

import {
  commentRoutes,
  COMMENTS,
  contentsRoute,
  DISPATCH,
  type FakeAnswer,
  fileAnswer,
  HEAD_SHA,
  MAIN_BRANCH,
  MAIN_REF,
  PERMISSION,
  PULL,
  RUN,
  useSignOff,
} from "#test/sign-off";

import { EXIT_CODES } from "./exit-codes.ts";

/** The fake GitHub each test runs against. */
const HARNESS = useSignOff();

/** The head the fake pull request is at, over its open state and branch. */
function pullAt(params: {
  /** Its branch's repo, or `null` once deleted. @example "acme/kb" */
  repo?: null | string;

  /** Its head commit. @example "4c2a9f0e" */
  sha?: string;

  /** Its state. @example "closed" */
  state?: string;
}): FakeAnswer {
  const { repo = "acme/kb", sha = HEAD_SHA, state = "open" } = params;

  return {
    body: {
      head: {
        ref: "topic",
        repo: repo === null ? null : { full_name: repo },
        sha,
      },
      state,
    },
  };
}

describe("runSignOff's refusals", () => {
  test.each([
    {
      description: "a run started from another branch",
      env: { GITHUB_REF: "refs/heads/topic" },
      isPosted: false,
      reason: "This run started from refs/heads/topic",
      routes: () => ({}),
    },
    {
      description: "a run with no ref",
      env: { GITHUB_REF: undefined },
      isPosted: false,
      reason: "This run started from no ref",
      routes: () => ({}),
    },
    {
      description: "a re-run",
      env: { GITHUB_RUN_ATTEMPT: "2" },
      isPosted: false,
      reason: "This is a re-run, which keeps the first run's sender",
      routes: () => ({}),
    },
    {
      description: "read access",
      env: {},
      isPosted: false,
      reason:
        "jj has read access, and verifying or leaving drafts needs write.",
      routes: () => ({ [PERMISSION]: { body: { permission: "read" } } }),
    },
    {
      description: "access it can't read",
      env: {},
      isPosted: false,
      reason: "Couldn't read jj's access:",
      routes: () => ({ [PERMISSION]: { status: 404 } }),
    },
    {
      description:
        "read access, on a closed pull request, before the pull request",
      env: {},
      isPosted: false,
      reason:
        "jj has read access, and verifying or leaving drafts needs write.",
      routes: () => ({
        [PERMISSION]: { body: { permission: "read" } },
        [PULL]: pullAt({ state: "closed" }),
      }),
    },
    {
      description: "a closed pull request",
      env: {},
      reason: "The pull request isn't open",
      routes: () => ({ [PULL]: pullAt({ state: "closed" }) }),
    },
    {
      description: "a fork's branch",
      env: {},
      reason: "The pull request's branch isn't in this repo",
      routes: () => ({ [PULL]: pullAt({ repo: "fork/kb" }) }),
    },
    {
      description: "a deleted head repo",
      env: {},
      reason: "The pull request's branch isn't in this repo",
      routes: () => ({ [PULL]: pullAt({ repo: null }) }),
    },
    {
      description: "a pull request it can't read",
      env: {},
      reason: "Couldn't read the pull request:",
      routes: () => ({ [PULL]: { status: 404 } }),
    },
    {
      description: "a run whose start it can't read",
      env: {},
      reason: "Couldn't read when this run started:",
      routes: () => ({ [RUN]: { status: 404 } }),
    },
    {
      description: "all, with no record listed in the sign-off comment",
      env: {},
      reason:
        'The sign-off comment marks no record "not verified" or "verify again"',
      routes: () => commentRoutes({ lines: [] }),
    },
  ])("refuses $description", async (row) => {
    // When - run
    const code = await HARNESS.run({ env: row.env, routes: row.routes() });

    // Then - refused there, saying why, with nothing signed
    expect(code).toBe(EXIT_CODES.failure);

    const saysWhy = expect.stringContaining(row.reason) as unknown;

    expect(HARNESS.errors).toStrictEqual([saysWhy]);

    expect(HARNESS.comments).toStrictEqual(
      row.isPosted === false ? [] : [saysWhy]
    );

    expect(HARNESS.commits).toStrictEqual([]);
  });

  test("refuses, posting why, when the default branch's display names can't be read", async () => {
    // Given - main's package.json maps a signer to a blank name
    const routes = {
      [contentsRoute({ path: "package.json", ref: MAIN_REF })]: fileAnswer(
        `${JSON.stringify({
          okf: {
            displayNames: { "human:jj": " " },
            signers: { JJ: "human:jj" },
          },
        })}\n`
      ),
    };

    // When - run
    const code = await HARNESS.run({ routes });

    // Then - refused with the reason, nothing signed, and the reason posted
    const saysWhy = expect.stringContaining(
      "On main: `okf.displayNames`"
    ) as unknown;

    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.errors).toStrictEqual([saysWhy]);
    expect(HARNESS.comments).toStrictEqual([saysWhy]);
    expect(HARNESS.commits).toStrictEqual([]);
  });

  test("refuses a signer okf.signers doesn't name", async () => {
    // Given - a dispatch from someone unlisted
    const event = { ...DISPATCH, sender: { login: "constructor" } };

    // When - run
    const code = await HARNESS.run({ event });

    // Then - refused as unlisted, not read from Object's prototype
    expect(code).toBe(EXIT_CODES.failure);

    expect(HARNESS.errors).toStrictEqual([
      "constructor isn't in `okf.signers` in package.json on main, so can't verify or leave drafts from GitHub.",
    ]);
  });

  test.each([
    {
      answer: { status: 500 },
      description: "a default branch it can't read",
      reason: "Couldn't read main's package.json:",
    },
    {
      branch: { status: 404 },
      description: "a default branch it can't find",
      reason: "Couldn't find main to read its okf config:",
    },
    {
      branch: {
        body: { object: { sha: "x", type: "commit" }, ref: "refs/heads/m" },
      },
      description: "a default branch GitHub answers for another ref",
      reason: "GitHub answered for another ref than main",
    },
    {
      answer: { status: 404 },
      description: "a default branch with no package.json",
      reason:
        "main has no okf config, in okf.config.json or package.json, so it names no one who signs.",
    },
    {
      answer: { body: { sha: "aaaa", type: "symlink" } },
      description: "a default branch whose package.json isn't a file",
      reason: "On main: package.json isn't a file.",
    },
    {
      answer: fileAnswer('{"okf":{"signers":["jj"]}}\n'),
      description: "signers it can't read",
      reason: "`okf.signers` in package.json must map",
    },
    {
      answer: fileAnswer("{\n"),
      description: "a package.json that isn't JSON",
      reason: "package.json isn't valid JSON:",
    },
  ] satisfies {
    /**
     * main's package.json, as the row answers for it.
     *
     * @example `{ status: 500 }`
     */
    answer?: FakeAnswer;

    /** main's commit, as the row answers for it. @example `{ status: 404 }` */
    branch?: FakeAnswer;

    /** The row's name. @example "no package.json" */
    description: string;

    /** The start of why. @example "main has no package.json" */
    reason: string;
  }[])("refuses $description", async ({ answer, branch, reason }) => {
    // Given - main's commit and package.json, as the row answers for them
    const routes = {
      ...(answer === undefined
        ? {}
        : { [contentsRoute({ path: "package.json", ref: MAIN_REF })]: answer }),
      ...(branch === undefined ? {} : { [MAIN_BRANCH]: branch }),
    };

    // When - run
    const code = await HARNESS.run({ routes });

    // Then - refused, saying why, with nothing posted
    expect(code).toBe(EXIT_CODES.failure);

    expect(HARNESS.errors).toStrictEqual([
      expect.stringContaining(reason) as unknown,
    ]);

    expect(HARNESS.comments).toStrictEqual([]);
  });

  test("says so when it can't post a refusal", async () => {
    // Given - a closed pull request, and a refused comment
    const routes = {
      [COMMENTS]: { status: 403 },
      [PULL]: pullAt({ state: "closed" }),
    };

    // When - run
    const code = await HARNESS.run({ routes });

    // Then - both failures printed
    expect(code).toBe(EXIT_CODES.failure);

    expect(HARNESS.errors).toStrictEqual([
      expect.stringContaining(
        "Couldn't comment on the pull request:"
      ) as unknown,
      "The pull request isn't open, so there's nothing to do on it.",
    ]);
  });

  test.each([
    {
      description: "an event it can't read",
      env: { GITHUB_EVENT_PATH: "/nonexistent/event.json" },
      event: undefined,
      reason: "Couldn't read the event at GITHUB_EVENT_PATH:",
    },
    {
      description: "no event path",
      env: { GITHUB_EVENT_PATH: undefined },
      event: undefined,
      reason: "Couldn't read the event at GITHUB_EVENT_PATH:",
    },
    {
      description: "an event with no pull request",
      env: {},
      event: { ...DISPATCH, inputs: { paths: "all" } },
      reason: "The run needs a pull-request number",
    },
    {
      description: "no run ID",
      env: { GITHUB_RUN_ID: undefined },
      event: undefined,
      reason: "The run needs a pull-request number",
    },
    {
      description: "an event with no paths",
      env: {},
      event: { ...DISPATCH, inputs: { paths: " ", "pull-request": "5" } },
      reason: "Name the records, or all.",
    },
    {
      description: "no token",
      env: { GITHUB_TOKEN: undefined },
      event: undefined,
      reason: "GITHUB_TOKEN and GITHUB_REPOSITORY must be set.",
    },
    {
      description: "no repository",
      env: { GITHUB_REPOSITORY: undefined },
      event: undefined,
      reason: "GITHUB_TOKEN and GITHUB_REPOSITORY must be set.",
    },
  ])("fails on $description, posting nothing", async (row) => {
    // When - run
    const code = await HARNESS.run({ env: row.env, event: row.event });

    // Then - failed, saying why, with nothing posted
    expect(code).toBe(EXIT_CODES.failure);

    expect(HARNESS.errors).toStrictEqual([
      expect.stringContaining(row.reason) as unknown,
    ]);

    expect(HARNESS.comments).toStrictEqual([]);
  });
});
