import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import type { FakeAnswer } from "#test/sign-off";

import {
  COMMENTS,
  DISPATCH,
  GRAPHQL,
  PERMISSION,
  PULL,
  RUN,
  threadNode,
  threadsAnswer,
  useSignOff,
} from "#test/sign-off";

import { EXIT_CODES } from "./exit-codes.ts";
import { runSignOff } from "./sign-off-command.ts";

/** The checkout and fake GitHub each test runs against. */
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
  const {
    repo = "acme/kb",
    sha = HARNESS.repo.git("rev-parse", "main").trim(),
    state = "open",
  } = params;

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
      description: "an app whose bot user it can't read",
      env: { OKF_APP_SLUG: "okf-bot" },
      reason: "Couldn't read okf-bot[bot]'s user ID:",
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
      reason: "jj has read access, and signing off needs write.",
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
      description: "a head the checkout isn't at",
      env: {},
      reason: "The pull request moved on to other",
      routes: () => ({ [PULL]: pullAt({ sha: "other" }) }),
    },
    {
      description: "a run whose start it can't read",
      env: {},
      reason: "Couldn't read when this run started:",
      routes: () => ({ [RUN]: { status: 404 } }),
    },
    {
      description: "review threads it can't read",
      env: {},
      reason: "Couldn't read the review threads:",
      routes: () => ({ [GRAPHQL]: { status: 502 } }),
    },
    {
      description: "a thread on a path outside the checkout",
      env: {},
      reason: "Couldn't read the checkout's records:",
      routes: () => ({
        [GRAPHQL]: {
          body: threadsAnswer([
            threadNode({ blob: "aaaa", path: "../outside.md" }),
          ]),
        },
      }),
    },
    {
      description: "all, with no open draft review comment",
      env: {},
      reason: "The pull request has no open draft review comment",
      routes: () => ({ [GRAPHQL]: { body: threadsAnswer([]) } }),
    },
  ])("refuses $description", async (row) => {
    // When - run
    const code = await HARNESS.run({ env: row.env, routes: row.routes() });

    // Then - refused there, saying why, with nothing signed
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.errors).toStrictEqual([
      expect.stringContaining(row.reason) as unknown,
    ]);
    expect(HARNESS.comments).toStrictEqual(
      row.isPosted === false
        ? []
        : [expect.stringContaining(row.reason) as unknown]
    );
    expect(HARNESS.verifyCalls).toStrictEqual([]);
  });

  test("refuses a signer okf.signers doesn't name", async () => {
    // Given - a dispatch from someone unlisted
    const event = { ...DISPATCH, sender: { login: "constructor" } };

    // When - run
    const code = await HARNESS.run({ event });

    // Then - refused as unlisted, not read from Object's prototype
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.errors).toStrictEqual([
      "constructor isn't in `okf.signers` on main, so can't sign off from GitHub.",
    ]);
  });

  test.each([
    {
      description: "a default branch the checkout can't read",
      packageJson: undefined,
      reason: "Couldn't read package.json at refs/remotes/origin/trunk:",
    },
    {
      description: "signers it can't read",
      packageJson: '{"okf":{"signers":["jj"]}}\n',
      reason: "`okf.signers` in package.json must map",
    },
    {
      description: "a package.json that isn't JSON",
      packageJson: "{\n",
      reason: "package.json isn't valid JSON:",
    },
  ])("refuses $description", async ({ packageJson, reason }) => {
    // Given - main's package.json, or a default branch that isn't there
    if (packageJson !== undefined) {
      HARNESS.repo.write("package.json", packageJson);
      HARNESS.repo.commitAll("broken");
      HARNESS.repo.git("update-ref", "refs/remotes/origin/main", "HEAD");
    }

    const event = {
      ...DISPATCH,
      repository: {
        default_branch: packageJson === undefined ? "trunk" : "main",
      },
    };

    // When - run from the event's default branch
    const code = await HARNESS.run({
      env: {
        GITHUB_REF: `refs/heads/${event.repository.default_branch}`,
      },
      event,
    });

    // Then - refused, saying why
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.errors).toStrictEqual([
      expect.stringContaining(reason) as unknown,
    ]);
  });

  test("refuses each record okf verify can't sign, and signs the rest", async () => {
    // Given - two current drafts
    const routes = {
      [GRAPHQL]: {
        body: threadsAnswer([
          threadNode({ blob: HARNESS.blob("kb/a.md"), path: "kb/a.md" }),
          threadNode({ blob: HARNESS.blob("kb/b.md"), path: "kb/b.md" }),
        ]),
      },
    };

    // When - verify fails, committing nothing
    const code = await HARNESS.run({
      routes,
      verify: { code: EXIT_CODES.failure, signs: [] },
    });

    // Then - both tried one at a time, both refused, nothing signed
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.verifyCalls).toStrictEqual([["kb/a.md"], ["kb/b.md"]]);
    expect(HARNESS.comments).toStrictEqual([
      expect.stringContaining(
        "- `kb/a.md` couldn't be signed off by okf verify"
      ) as unknown,
    ]);
  });

  test("refuses when it can't read what okf verify committed", async () => {
    // When - verify leaves the checkout with no commit
    const code = await HARNESS.run({ verify: { isOrphaning: true } });

    // Then - refused, saying why
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.errors).toStrictEqual([
      expect.stringContaining(
        "Couldn't read what okf verify committed:"
      ) as unknown,
    ]);
  });

  test("refuses a checkout with no commit", async () => {
    // Given - an unborn branch checked out
    HARNESS.repo.git("checkout", "--quiet", "--orphan", "empty");

    // When - run
    const code = await HARNESS.run();

    // Then - refused, since it can't name the checkout's commit
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.errors).toStrictEqual([
      expect.stringContaining(
        "Couldn't read the checkout's commit:"
      ) as unknown,
    ]);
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
      "The pull request isn't open, so there's no branch to sign off on.",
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
      reason: "Name the records to sign off, or all.",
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

  test("fails outside a git repo", async () => {
    // Given - a dispatch, and a folder that isn't a repo
    const eventFile = path.join(HARNESS.folder, "event.json");

    writeFileSync(eventFile, JSON.stringify(DISPATCH));

    // When - run from that folder
    const code = await runSignOff({
      cwd: HARNESS.folder,
      env: {
        GITHUB_EVENT_NAME: "workflow_dispatch",
        GITHUB_EVENT_PATH: eventFile,
        GITHUB_REPOSITORY: "acme/kb",
        GITHUB_RUN_ID: "7",
        GITHUB_TOKEN: "t",
      },
      fetch: () => Promise.reject(new Error("no calls expected")),
      output: {
        data: () => undefined,
        error: (line) => HARNESS.errors.push(line),
        info: () => undefined,
      },
      verify: () => Promise.resolve(EXIT_CODES.ok),
    });

    // Then - failed before any call
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.errors).toHaveLength(1);
  });
});
