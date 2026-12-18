/*
 * Choose, word and post the `/okf leave-draft` comment `okf leave-draft`
 * posts for the person, from the sign-off comment's lines.
 *
 * - The comment is the command alone on its first line, each record set as
 *   code, so a path with `@` or `#` notifies and links no one; it's read back
 *   with the comment's run's own reader before it's posted, and a path that
 *   wouldn't read back the same, such as one holding a comma, is refused.
 *
 * - A renewal line isn't offered, since a comment's run leaves only drafts.
 */

import type { GhRun } from "./gh.ts";
import type { PullTarget } from "./leave-draft-pull.ts";
import type { Outcome } from "./outcome.ts";
import type { DraftLines } from "./sign-off-lines.ts";
import type { RequestedPaths } from "./sign-off-plan.ts";

import { GITHUB_COMMENT_LIMIT } from "./sign-off-comment-text.ts";
import { readCommentCommand } from "./sign-off-request.ts";

/** The sign-off comment's drafts, by what a leave-draft can do with each. */
export type DraftChoices = {
  /** Drafts already left at their current text. @example ["docs/b.md"] */
  alreadyLeft: string[];

  /**
   * Drafts `okf.drafts: block` keeps from merging as drafts.
   *
   * @example ["docs/c.md"]
   */
  blocked: string[];

  /** Drafts that can be left. @example ["docs/a.md"] */
  open: string[];

  /**
   * How many drafts wait with no line of their own, cut for length.
   *
   * @example 0
   */
  unlisted: number;
};

/** The command a leave-draft comment opens with. */
const COMMAND = "/okf leave-draft";

/**
 * Check the records named against the sign-off comment: each must be a draft
 * it lists that `okf.drafts: block` doesn't block; `all` passes as it is.
 */
export function checkRequested(params: {
  /** The sign-off comment's drafts. @example `{ open: ["docs/a.md"], … }` */
  choices: DraftChoices;

  /** The records asked for. @example ["docs/a.md"] */
  requested: RequestedPaths;
}): Outcome<RequestedPaths> {
  const { choices, requested } = params;

  if (requested === "all") {
    return { isOk: true, value: "all" };
  }

  const listed = [...choices.open, ...choices.alreadyLeft];

  for (const path of requested) {
    if (choices.blocked.includes(path)) {
      return {
        isOk: false,
        reason: `${path} can't merge as a draft, since this repo blocks drafts with \`drafts: block\` in its okf config; verify it instead.`,
      };
    }

    if (!listed.includes(path)) {
      return {
        isOk: false,
        reason: `${path} isn't a draft the sign-off comment lists; name records by their path from the repo root, as \`okf leave-draft\` without --yes lists them.`,
      };
    }
  }

  return { isOk: true, value: [...requested].sort() };
}

/** Whether the sign-off comment lists a draft to leave, left already or not. */
export function hasListedDraft(choices: DraftChoices): boolean {
  return choices.open.length > 0 || choices.alreadyLeft.length > 0;
}

/** Sort the sign-off comment's draft lines by what can be done with each. */
export function listDraftChoices(lines: DraftLines): DraftChoices {
  const choices: DraftChoices = {
    alreadyLeft: [],
    blocked: [],
    open: [],
    unlisted: lines.unreachable ?? 0,
  };

  for (const [path, line] of lines.lines) {
    if (line.isRenewal === true) {
      continue;
    }

    if (line.isBlocked === true) {
      choices.blocked.push(path);
    } else if (line.left === undefined) {
      choices.open.push(path);
    } else {
      choices.alreadyLeft.push(path);
    }
  }

  // Sorted as `Array.prototype.sort` sorts strings, by UTF-16 code units.
  choices.alreadyLeft.sort();
  choices.blocked.sort();
  choices.open.sort();

  return choices;
}

/**
 * Post a comment on the pull request with `gh api`, signed in as the person.
 *
 * @returns the new comment's URL, or why it wasn't posted.
 */
export async function postComment(params: {
  /** The comment's text. @example "/okf leave-draft `docs/a.md`" */
  body: string;

  /** Runs `gh`. @example `createGhRunner("/repo")` */
  gh: GhRun;

  /** The pull request. @example `{ number: 147, … }` */
  target: PullTarget;
}): Promise<Outcome<string>> {
  const { body, gh, target } = params;
  const posted = await gh({
    args: [
      "api",
      "--hostname",
      target.host,
      "--method",
      "POST",
      `repos/${target.owner}/${target.repo}/issues/${target.number}/comments`,
      "--input",
      "-",
      "--jq",
      ".html_url",
    ],
    input: JSON.stringify({ body }),
  });

  if (!posted.isOk) {
    return {
      isOk: false,
      reason: `Couldn't post the comment: ${posted.reason}. It may have been posted anyway; look at ${target.url} before running this again.`,
    };
  }

  const url = posted.value.trim();

  return { isOk: true, value: url === "" ? target.url : url };
}

/**
 * Word the `/okf leave-draft` comment, then read it back as a comment's run
 * would, refusing one that wouldn't name the same records or that GitHub
 * wouldn't take.
 */
export function wordLeaveDraft(requested: RequestedPaths): Outcome<string> {
  const body =
    requested === "all"
      ? `${COMMAND} all`
      : `${COMMAND} ${requested.map((path) => `\`${path}\``).join(", ")}`;
  const read = readCommentCommand(body);
  const asked = read?.requested;

  if (
    read?.command !== "leave-draft" ||
    asked === undefined ||
    !asked.isOk ||
    !isSameRequest({ asked: asked.value, requested })
  ) {
    return {
      isOk: false,
      reason:
        "A comment can't name a record's path as it is, such as one holding a comma; leave it with all, or on GitHub.",
    };
  }

  return body.length > GITHUB_COMMENT_LIMIT
    ? {
        isOk: false,
        reason: `The comment would be longer than the ${GITHUB_COMMENT_LIMIT} characters GitHub takes; name fewer records, or pass all.`,
      }
    : { isOk: true, value: body };
}

/** Whether a comment's records, read back, are the ones asked for. */
function isSameRequest(params: {
  /** What the comment's run reads. @example ["docs/a.md"] */
  asked: RequestedPaths;

  /** What was asked for. @example ["docs/a.md"] */
  requested: RequestedPaths;
}): boolean {
  const { asked, requested } = params;

  if (asked === "all" || requested === "all") {
    return asked === requested;
  }

  return (
    asked.length === requested.length &&
    asked.every((path, index) => path === requested[index])
  );
}
