import { describe, expect, test } from "vitest";

import { API, createFakeFetch, type FakeRoute } from "#test/github";

import { PAGE_SIZE } from "../github.ts";
import { OWNER, runOwnerApproval } from "./run.ts";

/** The PR's fabricated current head. */
const HEAD = "c".repeat(40);

/** The fabricated PR's API URL. */
const PR_URL = `${API}/repos/acme/app/pulls/12`;

/** The URL of one page of the fabricated PR's reviews. */
function reviewsUrl(page: number): string {
  return `${PR_URL}/reviews?per_page=${PAGE_SIZE}&page=${page}`;
}

/** The environment of a run on the fabricated PR. */
const ENV: Readonly<Record<string, string | undefined>> = {
  GITHUB_REPOSITORY: "acme/app",
  GITHUB_TOKEN: "fake-token",
  PR_NUMBER: "12",
};

/** A listed review by `userId`, submitted at `minute` on a fabricated day. */
function review({
  minute,
  state,
  userId,
}: {
  /** The minute it was submitted. @example 5 */
  minute: number;

  /** The review's state. @example "APPROVED" */
  state: string;

  /** The reviewer's user ID. @example 7 */
  userId: number;
}): Record<string, unknown> {
  return {
    commit_id: HEAD,
    id: minute,
    state,
    submitted_at: `2026-12-10T10:${String(minute % 60).padStart(2, "0")}:00Z`,
    user: { id: userId },
  };
}

/** The owner's approval of the head. */
const APPROVAL = review({ minute: 59, state: "APPROVED", userId: OWNER.id });

/** The route that answers the fabricated PR with its head. */
const PR_ROUTE: FakeRoute = { body: { head: { sha: HEAD } }, url: PR_URL };

/** The reason the check gives when it finds no review from the owner. */
const NO_REVIEW = `::error::Needs jjloneman's approval on ${HEAD}; found no review. Approve the PR to rerun this check.`;

/** Run the check over a fake `fetch`, keeping what it printed. */
async function run({
  env = ENV,
  routes,
}: {
  /** The environment. @example `{ PR_NUMBER: "12" }` */
  env?: Readonly<Record<string, string | undefined>>;

  /** The routes the fake `fetch` answers. @example `[PR_ROUTE]` */
  routes: FakeRoute[];
}): Promise<{
  /** The failure lines printed. @example `["::error::…"]` */
  errors: string[];

  /** The exit code. @example 0 */
  exitCode: number;

  /** The information lines printed. @example `["jjloneman approved …."]` */
  infos: string[];
}> {
  const errors: string[] = [];
  const infos: string[] = [];
  const exitCode = await runOwnerApproval({
    env,
    fetch: createFakeFetch(routes).fetch,
    printer: {
      error: (line) => errors.push(line),
      info: (line) => infos.push(line),
    },
  });

  return { errors, exitCode, infos };
}

describe("runOwnerApproval", () => {
  test("passes when the owner approved the head", async () => {
    // Given - the PR and the owner's approval of its head
    const routes = [PR_ROUTE, { body: [APPROVAL], url: reviewsUrl(1) }];

    // When - running the check
    const result = await run({ routes });

    // Then - it passes, saying so
    expect(result).toStrictEqual({
      errors: [],
      exitCode: 0,
      infos: [`jjloneman approved ${HEAD}.`],
    });
  });

  test("fails when the owner hasn't reviewed", async () => {
    // Given - the PR with no reviews
    const routes = [PR_ROUTE, { body: [], url: reviewsUrl(1) }];

    // When - running the check
    const result = await run({ routes });

    // Then - it fails with an error annotation
    expect(result).toStrictEqual({
      errors: [NO_REVIEW],
      exitCode: 1,
      infos: [],
    });
  });

  test("reads an approval on the second page of reviews", async () => {
    // Given - a full first page of other users' comments, and the owner's
    // approval on the second
    const others = Array.from({ length: PAGE_SIZE }, (_, index) =>
      review({ minute: index, state: "COMMENTED", userId: 7 })
    );
    const routes = [
      PR_ROUTE,
      { body: others, url: reviewsUrl(1) },
      { body: [APPROVAL], url: reviewsUrl(2) },
    ];

    // When - running the check
    const result = await run({ routes });

    // Then - it passes
    expect(result.exitCode).toBe(0);
  });

  test.each([
    {
      description: "no token",
      env: { ...ENV, GITHUB_TOKEN: undefined },
      error: "::error::GITHUB_TOKEN and GITHUB_REPOSITORY must both be set.",
    },
    {
      description: "no repository",
      env: { ...ENV, GITHUB_REPOSITORY: undefined },
      error: "::error::GITHUB_TOKEN and GITHUB_REPOSITORY must both be set.",
    },
    {
      description: "an empty token",
      env: { ...ENV, GITHUB_TOKEN: "" },
      error: "::error::GITHUB_TOKEN and GITHUB_REPOSITORY must both be set.",
    },
    {
      description: "no PR number",
      env: { ...ENV, PR_NUMBER: undefined },
      error: '::error::PR_NUMBER must be a PR number, not "".',
    },
    {
      description: "a PR number with a path in it",
      env: { ...ENV, PR_NUMBER: "12/reviews" },
      error: '::error::PR_NUMBER must be a PR number, not "12/reviews".',
    },
    {
      description: "a PR number with a leading zero",
      env: { ...ENV, PR_NUMBER: "012" },
      error: '::error::PR_NUMBER must be a PR number, not "012".',
    },
  ])("fails closed on $description, asking nothing", async ({ env, error }) => {
    // Given - an environment missing an input, and no routes

    // When - running the check
    const result = await run({ env, routes: [] });

    // Then - it fails with the input's reason
    expect(result).toStrictEqual({ errors: [error], exitCode: 1, infos: [] });
  });

  test.each([
    { body: "null", description: "a null body", status: 200 },
    { body: {}, description: "no head", status: 200 },
    { body: { head: null }, description: "a null head", status: 200 },
    { body: { head: {} }, description: "a head with no SHA", status: 200 },
    {
      body: { head: { sha: 7 } },
      description: "a SHA that isn't text",
      status: 200,
    },
    { body: "", description: "a 404", status: 404 },
  ])("fails closed on a PR with $description", async ({ body, status }) => {
    // Given - a PR answer with no readable head
    const routes = [{ body, status, url: PR_URL }];

    // When - running the check
    const result = await run({ routes });

    // Then - it fails, naming the PR it couldn't read
    expect(result).toStrictEqual({
      errors: [
        "::error::GET /repos/acme/app/pulls/12 gave no head commit; check the PR exists.",
      ],
      exitCode: 1,
      infos: [],
    });
  });

  test("fails closed when reading the PR fails", async () => {
    // Given - the API failing on the PR
    const routes = [{ body: "", status: 500, url: PR_URL }];

    // When - running the check
    const result = await run({ routes });

    // Then - it fails with the API's answer
    expect(result).toStrictEqual({
      errors: ["::error::GET /repos/acme/app/pulls/12 answered 500"],
      exitCode: 1,
      infos: [],
    });
  });

  test("fails closed when reading a page of reviews fails", async () => {
    // Given - the API failing on the reviews
    const routes = [PR_ROUTE, { body: "", status: 502, url: reviewsUrl(1) }];

    // When - running the check
    const result = await run({ routes });

    // Then - it fails with the API's answer
    expect(result).toStrictEqual({
      errors: [
        "::error::GET /repos/acme/app/pulls/12/reviews?per_page=100&page=1 answered 502",
      ],
      exitCode: 1,
      infos: [],
    });
  });
});
