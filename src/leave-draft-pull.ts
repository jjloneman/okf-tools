/*
 * Find the pull request `okf leave-draft` posts on, and read its sign-off
 * comment's lines, through `gh`, signed in as the person.
 *
 * - The host, owner and repo come from the pull request's URL and are named
 *   in every later call, so a second remote or host can't answer one of them.
 *
 * - The lines read here are what the prompt offers; the comment's run checks
 *   them again against the comment's whole edit history, and decides.
 */

import type { GhRun } from "./gh.ts";
import type { PullComment } from "./github-comments.ts";
import type { Outcome } from "./outcome.ts";

import { tryGit } from "./git.ts";
import { NO_COMMENT } from "./sign-off-anchors.ts";
import { findSignOffComment } from "./sign-off-comment.ts";
import {
  canWriteLeft,
  type DraftLines,
  readDraftLines,
} from "./sign-off-lines.ts";

/** The pull request a leave-draft posts on, as `gh` reads it. */
export type PullTarget = {
  /**
   * Its head commit.
   *
   * @example "e8da3644c0b1e8da3644c0b1e8da3644c0b1e8da"
   */
  head: string;

  /** The host its URL names. @example "github.com" */
  host: string;

  /** Its number. @example 147 */
  number: number;

  /** The repo's owner. @example "jjloneman" */
  owner: string;

  /** The repo's name. @example "okf-tools" */
  repo: string;

  /**
   * Its URL, for the person to open.
   *
   * @example "https://github.com/jjloneman/okf-tools/pull/147"
   */
  url: string;
};

/** The fields `gh pr view` is asked for. */
const PULL_FIELDS = "headRefOid,isCrossRepository,number,state,url";

/** A pull request's URL: its host, owner, repo and number. */
const PULL_URL = new RegExp(
  [
    String.raw`^https://`,
    namePathPart("host"),
    "/",
    namePathPart("owner"),
    "/",
    namePathPart("repo"),
    String.raw`/pull/(?<number>\d+)$`,
  ].join(""),
  "u"
);

/** How to name the pull request instead, as a clause. */
const PASS_PR = "pass --pr <number>";

/**
 * Find the pull request: the one `--pr` names, or the branch's one open
 * pull request, whose head must be the local `HEAD`.
 */
export async function findPullTarget(params: {
  /** Runs `gh`. @example `createGhRunner("/repo")` */
  gh: GhRun;

  /** The number `--pr` gave, or `undefined`. @example 147 */
  pr: number | undefined;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Promise<Outcome<PullTarget>> {
  const { gh, pr, repoRoot } = params;

  if (pr !== undefined) {
    return readPullTarget({ gh, ref: String(pr) });
  }

  const branch = tryGit({
    args: ["symbolic-ref", "--quiet", "--short", "HEAD"],
    repoRoot,
  });

  if (branch === undefined || branch === "") {
    return {
      isOk: false,
      reason: `HEAD isn't on a branch, so there's no pull request to find; ${PASS_PR}.`,
    };
  }

  const listed = await gh({
    args: [
      "pr",
      "list",
      "--head",
      branch,
      "--state",
      "open",
      "--json",
      "number",
      "--jq",
      ".[].number",
    ],
  });

  if (!listed.isOk) {
    return {
      isOk: false,
      reason: `Couldn't list the pull requests for ${branch}: ${listed.reason}`,
    };
  }

  const numbers = listed.value.split("\n").filter((line) => line !== "");
  const [only] = numbers;

  if (only === undefined || numbers.length > 1) {
    return {
      isOk: false,
      reason:
        numbers.length === 0
          ? `${branch} has no open pull request; push it and open one, or ${PASS_PR}.`
          : `${branch} has ${numbers.length} open pull requests, ${numbers.map((number) => `#${number}`).join(", ")}; ${PASS_PR}.`,
    };
  }

  const target = await readPullTarget({ gh, ref: only });

  if (!target.isOk) {
    return target;
  }

  const local = tryGit({ args: ["rev-parse", "HEAD"], repoRoot });

  return local === target.value.head
    ? target
    : {
        isOk: false,
        reason: `Your HEAD isn't the pull request's head, ${target.value.head.slice(0, 7)}, which the sign-off comment lists the drafts as of; push or pull, then try again.`,
      };
}

/**
 * Read the pull request's head again, so a push while the person chose
 * doesn't post on a list they didn't read.
 */
export async function readPullHead(params: {
  /** Runs `gh`. @example `createGhRunner("/repo")` */
  gh: GhRun;

  /** The pull request. @example `{ number: 147, … }` */
  target: PullTarget;
}): Promise<Outcome<string>> {
  const { gh, target } = params;
  const read = await readPullTarget({
    gh,
    ref: target.url,
  });

  return read.isOk ? { isOk: true, value: read.value.head } : read;
}

/**
 * Read who `gh` is signed in as on the pull request's host, refusing a bot
 * or a login a sign-off comment's line can't hold.
 */
export async function readSignedInLogin(params: {
  /** Runs `gh`. @example `createGhRunner("/repo")` */
  gh: GhRun;

  /** The host to ask. @example "github.com" */
  host: string;
}): Promise<Outcome<string>> {
  const { gh, host } = params;
  const read = await gh({
    args: ["api", "--hostname", host, "user", "--jq", ".login"],
  });

  if (!read.isOk) {
    return {
      isOk: false,
      reason: `Couldn't read who gh is signed in as on ${host}: ${read.reason}`,
    };
  }

  const login = read.value.trim();

  if (login.endsWith("[bot]") || !canWriteLeft(login)) {
    return {
      isOk: false,
      reason: `gh is signed in as ${login === "" ? "no one" : login}, which can't leave a draft; sign in as yourself with \`gh auth login\`, and unset GH_TOKEN and GITHUB_TOKEN.`,
    };
  }

  return { isOk: true, value: login };
}

/**
 * Read the sign-off comment's lines, as of the pull request's head, or why
 * they can't be read.
 */
export async function readSignOffLines(params: {
  /** Runs `gh`. @example `createGhRunner("/repo")` */
  gh: GhRun;

  /** The pull request. @example `{ number: 147, … }` */
  target: PullTarget;
}): Promise<Outcome<DraftLines>> {
  const { gh, target } = params;
  const listed = await gh({
    args: [
      "api",
      "--hostname",
      target.host,
      "--paginate",
      `repos/${target.owner}/${target.repo}/issues/${target.number}/comments?per_page=100`,
      "--jq",
      '.[] | {body: (.body // ""), id, login: .user.login, nodeId: .node_id}',
    ],
  });

  if (!listed.isOk) {
    return {
      isOk: false,
      reason: `Couldn't read the pull request's comments: ${listed.reason}`,
    };
  }

  const comments = readComments(listed.value);

  if (comments === undefined) {
    return {
      isOk: false,
      reason:
        "Couldn't read the pull request's comments: gh's answer wasn't JSON.",
    };
  }

  const comment = findSignOffComment(comments);

  if (comment === undefined) {
    return { isOk: false, reason: NO_COMMENT };
  }

  const lines = readDraftLines(comment.body);

  if (!lines.isOk) {
    return lines;
  }

  return lines.value.head === target.head
    ? lines
    : {
        isOk: false,
        reason: `The sign-off comment lists the drafts as of ${lines.value.head.slice(0, 7)}, not the pull request's head, ${target.head.slice(0, 7)}; try again once the OKF check on the latest commit has run.`,
      };
}

/** A pattern's source for one part of a URL's path, between slashes, named. */
function namePathPart(name: string): string {
  return String.raw`(?<${name}>[^/]+)`;
}

/** Read `gh api --paginate --jq`'s one object per line as comments. */
function readComments(text: string): PullComment[] | undefined {
  const comments: PullComment[] = [];

  for (const line of text.split("\n")) {
    if (line.trim() === "") {
      continue;
    }

    const comment = readPullComment(readJson(line));

    if (comment === undefined) {
      return undefined;
    }

    comments.push(comment);
  }

  return comments;
}

/** Parse JSON, or `undefined` when the text isn't JSON. */
function readJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Read a parsed comment, or `undefined` when it lacks a field; a deleted
 * account's `null` login reads as `undefined`.
 */
function readPullComment(value: unknown): PullComment | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }

  const { body, id, login, nodeId } = value as Record<string, unknown>;

  return typeof body === "string" &&
    typeof id === "number" &&
    (login === null || typeof login === "string") &&
    typeof nodeId === "string"
    ? { body, id, login: login ?? undefined, nodeId }
    : undefined;
}

/** Read a pull request with `gh pr view`, refusing one it can't post on. */
async function readPullTarget(params: {
  /** Runs `gh`. @example `createGhRunner("/repo")` */
  gh: GhRun;

  /** A number or URL `gh pr view` takes. @example "147" */
  ref: string;
}): Promise<Outcome<PullTarget>> {
  const { gh, ref } = params;
  const read = await gh({ args: ["pr", "view", ref, "--json", PULL_FIELDS] });

  if (!read.isOk) {
    return {
      isOk: false,
      reason: `Couldn't read pull request ${ref}: ${read.reason}`,
    };
  }

  const view = readJson(read.value);

  if (typeof view !== "object" || view === null) {
    return {
      isOk: false,
      reason: `Couldn't read pull request ${ref}: gh's answer wasn't JSON.`,
    };
  }

  const { headRefOid, isCrossRepository, state, url } = view as Record<
    string,
    unknown
  >;
  const parts = typeof url === "string" ? PULL_URL.exec(url) : null;

  if (typeof headRefOid !== "string" || parts === null) {
    return {
      isOk: false,
      reason: `Couldn't read pull request ${ref}: gh gave no head or URL.`,
    };
  }

  // The pattern matched, so each named group holds text.
  const { host, number, owner, repo } = parts.groups as Record<
    "host" | "number" | "owner" | "repo",
    string
  >;
  const link = parts[0];

  if (state !== "OPEN") {
    return {
      isOk: false,
      reason: `${link} is ${typeof state === "string" ? state.toLowerCase() : "not open"}, so its drafts can't be left.`,
    };
  }

  if (isCrossRepository !== false) {
    return {
      isOk: false,
      reason: `${link} comes from a fork, which a comment's run refuses; leave its drafts once its branch is in this repo.`,
    };
  }

  return {
    isOk: true,
    value: {
      head: headRefOid,
      host,
      number: Number(number),
      owner,
      repo,
      url: link,
    },
  };
}
