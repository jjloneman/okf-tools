/*
 * What an `okf sign-off` run was asked, read from the event that started
 * it: a manual run's inputs, or a `/okf verify` comment on a pull request.
 *
 * - Who asks is always the event's `sender`, whom GitHub names; a comment's
 *   author must be the same account, by ID, and only a new comment counts,
 *   since someone else, such as an admin, can edit a comment.
 *
 * - When a manual run asks is when the run was created, which only GitHub's
 *   API says; a comment asks when it was posted, which its event says.
 */
import type { Outcome } from "./outcome.ts";
import type { RequestedPaths } from "./sign-off-plan.ts";

import { readActionsEvent } from "./actions-env.ts";
import { readPath } from "./json.ts";
import { readRequestedPaths } from "./sign-off-plan.ts";

/** How a person asked: a manual run, or a comment on the pull request. */
export type AskedBy =
  | {
      /**
       * When the comment was posted, in ISO 8601.
       *
       * @example "2026-12-09T20:00:00Z"
       */
      askedAt: string;

      /** The comment's REST ID, for the reaction. @example 2_400_000_001 */
      commentId: number;

      /** A `/okf verify` comment. @example "comment" */
      kind: "comment";
    }
  | {
      /** A run of the caller's `workflow_dispatch`. @example "manual" */
      kind: "manual";

      /** The run's ID, whose creation is when they asked. @example 7 */
      runId: number;
    };

/** What an event asks of a run: a sign-off, or nothing, and why. */
export type SignOffAsk =
  | {
      /** A sign-off. @example "sign" */
      kind: "sign";

      /** What it asks. @example `{ askedBy: { kind: "manual", … }, … }` */
      request: SignOffRequest;
    }
  | {
      /** Nothing to sign off. @example "ignore" */
      kind: "ignore";

      /**
       * Why, as a sentence.
       *
       * @example "Nothing to sign off for a push event."
       */
      reason: string;
    };

/** What a run was asked, read from its event. */
export type SignOffRequest = {
  /** How they asked. @example `{ kind: "manual", runId: 7 }` */
  askedBy: AskedBy;

  /** The repo's default branch, which holds `okf.signers`. @example "main" */
  defaultBranch: string;

  /** Who asked, by login. @example "jjloneman" */
  login: string;

  /** The pull request's number. @example 147 */
  number: number;

  /**
   * The records asked for, or why the request names none it can read,
   * which a comment's run says on the pull request once the signer is
   * checked.
   *
   * @example `{ isOk: true, value: "all" }`
   */
  requested: Outcome<RequestedPaths>;
};

/**
 * The command a comment's first line opens with, in any case, before a
 * space, a tab or the line's end; the records follow it.
 */
const COMMAND = /^\/okf verify(?=[\t ]|$)/iu;

/**
 * Write the `/okf verify` line that asks to sign one record off, for a
 * comment to give in a code block, or nothing when the line wouldn't read
 * back as that record alone, as a path with a comma, a backtick, a line
 * break or edge spaces wouldn't.
 *
 * - A path with an invisible format character, such as a bidi override, or
 *   a line or paragraph separator, gets none either, since the code block
 *   would show it as some other path.
 *
 * @example formatVerifyCommand("docs/a.md") // "/okf verify docs/a.md"
 */
export function formatVerifyCommand(path: string): string | undefined {
  // Read back as `readCommentAsk` reads what follows the command.
  const requested = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}`]/u.test(path)
    ? undefined
    : readRequestedPaths(dropBackticks(` ${path}`));

  return requested?.isOk === true &&
    requested.value !== "all" &&
    requested.value.length === 1 &&
    requested.value[0] === path
    ? `/okf verify ${path}`
    : undefined;
}

/** Read what a run's event asks, by the job's environment. */
export function readSignOffAsk(
  env: Readonly<Record<string, string | undefined>>
): Outcome<SignOffAsk> {
  const name = env.GITHUB_EVENT_NAME;

  if (name !== "issue_comment" && name !== "workflow_dispatch") {
    return {
      isOk: true,
      value: {
        kind: "ignore",
        reason: `Nothing to sign off for a ${name ?? "missing"} event.`,
      },
    };
  }

  const event = readActionsEvent(env);

  if (!event.isOk) {
    return event;
  }

  return name === "workflow_dispatch"
    ? readManualAsk({ env, event: event.value })
    : readCommentAsk(event.value);
}

/**
 * Drop the backticks a comment may set its records in as code, around each
 * path or the whole list.
 */
function dropBackticks(text: string): string {
  return text
    .split(",")
    .map((part) => part.trim().replace(/^`+|`+$/gu, ""))
    .join(",");
}

/** Read a `/okf verify` comment's ask, or nothing when it holds none. */
function readCommentAsk(event: unknown): Outcome<SignOffAsk> {
  const read = (keys: readonly string[]): unknown =>
    readPath({ keys, value: event });
  const body = read(["comment", "body"]);
  const [firstLine = ""] =
    typeof body === "string" ? body.split(/\r\n?|\n/u) : [];
  const command = COMMAND.exec(firstLine.trimEnd());
  const pullRequest = read(["issue", "pull_request"]);

  if (
    read(["action"]) !== "created" ||
    typeof pullRequest !== "object" ||
    pullRequest === null ||
    command === null
  ) {
    return {
      isOk: true,
      value: {
        kind: "ignore",
        reason:
          "Nothing to sign off: this isn't a new /okf verify comment on a pull request.",
      },
    };
  }

  const askedAt = read(["comment", "created_at"]);
  const authorId = read(["comment", "user", "id"]);
  const commentId = read(["comment", "id"]);
  const defaultBranch = read(["repository", "default_branch"]);
  const login = read(["sender", "login"]);
  const number = read(["issue", "number"]);
  const senderId = read(["sender", "id"]);

  if (
    typeof askedAt !== "string" ||
    typeof authorId !== "number" ||
    typeof commentId !== "number" ||
    typeof defaultBranch !== "string" ||
    typeof login !== "string" ||
    typeof number !== "number" ||
    !Number.isSafeInteger(number) ||
    number < 1
  ) {
    return {
      isOk: false,
      reason:
        "The comment's event needs its author, its ID and time, the pull request's number, and the default branch.",
    };
  }

  if (senderId !== authorId) {
    return {
      isOk: false,
      reason:
        "The comment's author isn't the event's sender, so it signs off nothing.",
    };
  }

  return {
    isOk: true,
    value: {
      kind: "sign",
      request: {
        askedBy: { askedAt, commentId, kind: "comment" },
        defaultBranch,
        login,
        number,
        requested: readRequestedPaths(
          dropBackticks(firstLine.slice(command[0].length))
        ),
      },
    },
  };
}

/** Read a `workflow_dispatch` run's ask from its inputs and job. */
function readManualAsk(params: {
  /** The job's environment, for the run's ID. @example `process.env` */
  env: Readonly<Record<string, string | undefined>>;

  /** The run's event. @example `{ inputs: { paths: "all", … } }` */
  event: unknown;
}): Outcome<SignOffAsk> {
  const { env, event } = params;
  const read = (keys: readonly string[]): unknown =>
    readPath({ keys, value: event });
  const defaultBranch = read(["repository", "default_branch"]);
  const login = read(["sender", "login"]);
  const number = Number(read(["inputs", "pull-request"]));
  const paths = read(["inputs", "paths"]);
  const runId = Number(env.GITHUB_RUN_ID);

  if (
    typeof defaultBranch !== "string" ||
    typeof login !== "string" ||
    typeof paths !== "string" ||
    !Number.isSafeInteger(number) ||
    number < 1 ||
    !Number.isSafeInteger(runId) ||
    runId < 1
  ) {
    return {
      isOk: false,
      reason:
        "The run needs a pull-request number, the paths to sign off or all, and GITHUB_RUN_ID.",
    };
  }

  /*
   * A manual run's inputs are checked before anything else, so a bad one
   * only prints, as no one has been checked who could be told on the pull
   * request.
   */
  const requested = readRequestedPaths(paths);

  return requested.isOk
    ? {
        isOk: true,
        value: {
          kind: "sign",
          request: {
            askedBy: { kind: "manual", runId },
            defaultBranch,
            login,
            number,
            requested,
          },
        },
      }
    : requested;
}
