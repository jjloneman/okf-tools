/*
 * The owner-approval check: reads the version PR's current head and reviews,
 * and passes only when the owner has approved that head.
 *
 * - It fails closed: a missing input, a PR it can't read, or any API failure
 *   fails the check with its reason, so the version PR waits rather than
 *   merging unapproved.
 *
 * - The head comes from the API, not the event, which can lag a push.
 */

import { createGitHubClient, type Fetch } from "../github.ts";
import { judgeApproval, type Owner, type Verdict } from "./verdict.ts";

/** Where the check prints its lines. */
export type Printer = {
  /**
   * Print a failure line.
   *
   * @example `(line) => { console.error(line); }`
   */
  error: (line: string) => void;

  /**
   * Print an information line.
   *
   * @example `(line) => { console.log(line); }`
   */
  info: (line: string) => void;
};

/**
 * The owner, whose approval the version PR needs: `jjloneman`, by the user ID
 * `gh api users/jjloneman --jq .id` prints.
 */
export const OWNER: Owner = { id: 16_791_848, login: "jjloneman" };

/** A PR number: a positive whole number, with no sign or leading zero. */
const PR_NUMBER_PATTERN = /^[1-9]\d*$/u;

/** Run the check, print its verdict, and return the exit code. */
export async function runOwnerApproval({
  env,
  fetch,
  printer,
}: {
  /**
   * The process environment.
   *
   * @example `{ GITHUB_TOKEN: "…", PR_NUMBER: "12" }`
   */
  env: Readonly<Record<string, string | undefined>>;

  /** The `fetch` the GitHub client calls. @example `fetch` */
  fetch: Fetch;

  /** Where to print. @example `{ error: console.error, info: console.log }` */
  printer: Printer;
}): Promise<number> {
  const verdict = await checkApproval({ env, fetch });

  if (!verdict.isOk) {
    printer.error(`::error::${verdict.reason}`);

    return 1;
  }

  printer.info(verdict.line);

  return 0;
}

/** Read the inputs, the PR's head and its reviews, and judge them. */
async function checkApproval({
  env,
  fetch,
}: {
  /** The process environment. @example `{ PR_NUMBER: "12" }` */
  env: Readonly<Record<string, string | undefined>>;

  /** The `fetch` the GitHub client calls. @example `fetch` */
  fetch: Fetch;
}): Promise<Verdict> {
  const token = env.GITHUB_TOKEN ?? "";
  const repository = env.GITHUB_REPOSITORY ?? "";
  const prNumber = env.PR_NUMBER ?? "";

  if (token === "" || repository === "") {
    return {
      isOk: false,
      reason: "GITHUB_TOKEN and GITHUB_REPOSITORY must both be set.",
    };
  }

  if (!PR_NUMBER_PATTERN.test(prNumber)) {
    return {
      isOk: false,
      reason: `PR_NUMBER must be a PR number, not "${prNumber}".`,
    };
  }

  const client = createGitHubClient({ fetch, token });
  const path = `/repos/${repository}/pulls/${prNumber}`;
  const pr = await client.getJson(path);

  if (!pr.isOk) {
    return pr;
  }

  const head = readHeadSha(pr.json);

  if (head === undefined) {
    return {
      isOk: false,
      reason: `GET ${path} gave no head commit; check the PR exists.`,
    };
  }

  const reviews = await client.listAll(`${path}/reviews`);

  if (!reviews.isOk) {
    return reviews;
  }

  return judgeApproval({ head, owner: OWNER, reviews: reviews.items });
}

/**
 * Read a PR's `head.sha`, or `undefined` when the PR or the field is missing.
 */
function readHeadSha(json: unknown): string | undefined {
  if (typeof json !== "object" || json === null || !("head" in json)) {
    return undefined;
  }

  const { head } = json;

  return typeof head === "object" &&
    head !== null &&
    "sha" in head &&
    typeof head.sha === "string"
    ? head.sha
    : undefined;
}
