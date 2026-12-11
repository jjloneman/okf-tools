/*
 * What an edit of the bot's sign-off comment asks: a tick of its checkbox
 * asks for every record listed as ready, as `/okf verify all` does.
 *
 * - The edit's sender is the person who edited it; that the edit was their
 *   tick, and when, is read from the comment's edit history once the run
 *   can call GitHub, by `sign-off-tick.ts`.
 */
import type { Outcome } from "./outcome.ts";
import type { SignOffAsk } from "./sign-off-request.ts";

import { readPath } from "./json.ts";
import { readTicked } from "./sign-off-checkbox.ts";
import { MARKER } from "./sign-off-comment-text.ts";

/** A tick of the sign-off comment's checkbox. */
export type CheckboxAsk = {
  /** The sign-off comment's REST ID. @example 2_400_000_001 */
  commentId: number;

  /**
   * When the event says the comment was edited, in ISO 8601, which the
   * tick's revision must match.
   *
   * @example "2026-12-11T03:05:47Z"
   */
  editedAt: string;

  /** A tick. @example "checkbox" */
  kind: "checkbox";
};

/**
 * Read a tick's ask from an edit of the bot's sign-off comment whose
 * checkbox is ticked now, or nothing to do for any other edit.
 */
export function readCheckboxAsk(event: unknown): Outcome<SignOffAsk> {
  const read = (keys: readonly string[]): unknown =>
    readPath({ keys, value: event });
  const body = read(["comment", "body"]);
  const pullRequest = read(["issue", "pull_request"]);

  if (
    read(["comment", "user", "type"]) !== "Bot" ||
    typeof body !== "string" ||
    !body.split("\n").includes(MARKER) ||
    readTicked(body) !== true ||
    typeof pullRequest !== "object" ||
    pullRequest === null
  ) {
    return {
      isOk: true,
      value: {
        kind: "ignore",
        reason:
          "Nothing to do: this edit doesn't leave the sign-off comment's checkbox ticked.",
      },
    };
  }

  const commentId = read(["comment", "id"]);
  const defaultBranch = read(["repository", "default_branch"]);
  const editedAt = read(["comment", "updated_at"]);
  const login = read(["sender", "login"]);
  const number = read(["issue", "number"]);

  if (
    typeof commentId !== "number" ||
    typeof defaultBranch !== "string" ||
    typeof editedAt !== "string" ||
    typeof login !== "string" ||
    typeof number !== "number" ||
    !Number.isSafeInteger(number) ||
    number < 1
  ) {
    return {
      isOk: false,
      reason:
        "The edit's event needs its sender, the comment's ID and time, the pull request's number, and the default branch.",
    };
  }

  return {
    isOk: true,
    value: {
      kind: "request",
      request: {
        askedBy: { commentId, editedAt, kind: "checkbox" },
        command: "verify",
        defaultBranch,
        login,
        number,
        requested: { isOk: true, value: "all" },
      },
    },
  };
}
