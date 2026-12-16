/*
 * What `okf review-comments`, `okf sign-off` and `okf dashboard` read from a
 * GitHub Actions job: the repo and its page, the token, the API's root, and
 * the event that started the run.
 */

import { readFileSync } from "node:fs";

import type { Outcome } from "./outcome.ts";

import { describeError } from "./output.ts";

/** The repo a dry run links to outside GitHub Actions. */
const UNKNOWN_REPO = "OWNER/REPO";

/** GitHub's own page, for a run with no `GITHUB_SERVER_URL`. */
const GITHUB_URL = "https://github.com";

/** The repo a job runs in, and how to reach GitHub's API for it. */
export type ActionsRepo = {
  /** The REST API's root. @example "https://api.github.com" */
  apiUrl: string;

  /** The repo's owner. @example "jjloneman" */
  owner: string;

  /** The repo's name. @example "okf-tools" */
  repo: string;

  /** The job's token. @example "ghs_…" */
  token: string;
};

/** Read the job's event, from the file `GITHUB_EVENT_PATH` names. */
export function readActionsEvent(
  env: Readonly<Record<string, string | undefined>>
): Outcome<unknown> {
  try {
    return {
      isOk: true,
      value: JSON.parse(readFileSync(env.GITHUB_EVENT_PATH ?? "", "utf8")),
    };
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't read the event at GITHUB_EVENT_PATH: ${describeError(error)}`,
    };
  }
}

/** Read the job's repo, token, and API root from its environment. */
export function readActionsRepo(
  env: Readonly<Record<string, string | undefined>>
): Outcome<ActionsRepo> {
  const token = env.GITHUB_TOKEN ?? "";
  const [owner = "", repo = ""] = (env.GITHUB_REPOSITORY ?? "").split("/");

  return token === "" || owner === "" || repo === ""
    ? {
        isOk: false,
        reason: "GITHUB_TOKEN and GITHUB_REPOSITORY must be set",
      }
    : {
        isOk: true,
        value: {
          apiUrl: env.GITHUB_API_URL ?? "https://api.github.com",
          owner,
          repo,
          token,
        },
      };
}

/** Read the repo's page from the job's environment. */
export function readRepoUrl(
  env: Readonly<Record<string, string | undefined>>
): string {
  const serverUrl = (env.GITHUB_SERVER_URL ?? GITHUB_URL).replace(/\/+$/u, "");

  return `${serverUrl}/${env.GITHUB_REPOSITORY ?? UNKNOWN_REPO}`;
}
