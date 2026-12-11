/*
 * What an `okf sign-off` run was asked, read from the event that started
 * it: a manual run's inputs, a `/okf verify` or `/okf leave-draft` comment
 * on a pull request, a tick of the sign-off comment's checkbox, or a relay
 * run a review comment started.
 *
 * - Who asks is always one GitHub names: the event's `sender`, or a relay
 *   run's `actor`; a comment's author must be the same account, by ID, and
 *   only a new comment counts, since someone else, such as an admin, can
 *   edit a comment; an edit of the bot's sign-off comment counts only as a
 *   tick of its checkbox, read by `sign-off-checkbox-ask.ts`.
 *
 * - When a manual run asks is when the run was created, which only GitHub's
 *   API says; a comment asks when it was posted, which its event says.
 *
 * - Every comment command is read here, by `OKF_COMMANDS`, so a reply in a
 *   review thread reads them the same way, with `readReplyCommand`.
 *
 * - A reply runs on `pull_request_review_comment` from the pull request's
 *   own copy of the caller, which never gets the app's secrets, so a relay
 *   there does nothing, and its `workflow_run` runs the default branch's
 *   copy. That event names the relay's run, never the reply: only what
 *   GitHub wrote of the run is read, and `sign-off-reply.ts` finds the
 *   replies through GitHub's API.
 */
import type { Outcome } from "./outcome.ts";
import type { ThreadCommands } from "./review-wording.ts";

import { readActionsEvent } from "./actions-env.ts";
import { readPath } from "./json.ts";
import { type CheckboxAsk, readCheckboxAsk } from "./sign-off-checkbox-ask.ts";
import { readRequestedPaths, type RequestedPaths } from "./sign-off-plan.ts";

/**
 * How a person asked: a manual run, a comment on the pull request, a tick
 * of the sign-off comment's checkbox, or a reply in a review thread.
 */
export type AskedBy = CheckboxAsk | CommentAsk | ManualAsk | ReplyAsk;

/** A tick's request, which signs off every record listed as ready. */
export type CheckboxRequest = {
  /** How they asked. @example `{ kind: "checkbox", … }` */
  askedBy: CheckboxAsk;

  /** A tick signs off. @example "verify" */
  command: "verify";
} & AskedPaths &
  RequestFields;

/** A comment command on the pull request's conversation. */
export type CommentAsk = {
  /**
   * When the comment was posted, in ISO 8601.
   *
   * @example "2026-12-09T20:00:00Z"
   */
  askedAt: string;

  /** The comment's REST ID, for the reaction. @example 2_400_000_001 */
  commentId: number;

  /** A comment command. @example "comment" */
  kind: "comment";

  /**
   * The comment's page, or `undefined` when the event doesn't give it.
   *
   * @example "https://github.com/acme/kb/pull/5#issuecomment-9"
   */
  url: string | undefined;
};

/** A comment's request, for either command. */
export type CommentRequest = {
  /** How they asked. @example `{ kind: "comment", … }` */
  askedBy: CommentAsk;

  /** What they asked for. @example "leave-draft" */
  command: OkfCommand;
} & AskedPaths &
  RequestFields;

/** A run of the caller's `workflow_dispatch`. */
export type ManualAsk = {
  /** A manual run. @example "manual" */
  kind: "manual";

  /** The run's ID, whose creation is when they asked. @example 7 */
  runId: number;
};

/** A manual run's request, which only signs off. */
export type ManualRequest = {
  /** How they asked. @example `{ kind: "manual", runId: 7 }` */
  askedBy: ManualAsk;

  /** A manual run signs off. @example "verify" */
  command: "verify";
} & AskedPaths &
  RequestFields;

/**
 * What a person asked for: `verify` signs records off, and `leave-draft`
 * leaves them as drafts by resolving their review threads.
 */
export type OkfCommand = "leave-draft" | "verify";

/**
 * Replies in a draft's review thread, by the person whose review comment
 * started the relay run, found once the run can read the threads.
 */
export type ReplyAsk = {
  /** The person's account ID, as GitHub names it. @example 42 */
  actorId: number;

  /** Replies in review threads. @example "reply" */
  kind: "reply";

  /**
   * When the relay run was created, in ISO 8601: no reply after it counts.
   *
   * @example "2026-12-10T19:38:14Z"
   */
  runCreatedAt: string;
};

/** A relay run's request, for replies that each name their command. */
export type ReplyRequest = {
  /** How they asked. @example `{ kind: "reply", … }` */
  askedBy: ReplyAsk;

  /** Each reply names its own command. @example "reply" */
  command: "reply";
} & RequestFields;

/** What an event asks of a run: a request, or nothing, and why. */
export type SignOffAsk =
  | {
      /** A request to act on. @example "request" */
      kind: "request";

      /** What it asks. @example `{ askedBy: { kind: "manual", … }, … }` */
      request: SignOffRequest;
    }
  | {
      /** Nothing to do. @example "ignore" */
      kind: "ignore";

      /**
       * Why, as a sentence.
       *
       * @example "Nothing to do for a push event."
       */
      reason: string;
    };

/**
 * What a run was asked, read from its event: a comment asks for either
 * command, a manual run only signs off, and replies say each their own.
 */
export type SignOffRequest =
  CheckboxRequest | CommentRequest | ManualRequest | ReplyRequest;

/** The records a comment or a manual run names. */
type AskedPaths = {
  /**
   * The records asked for, or why the request names none it can read,
   * which a comment's run says on the pull request once the signer is
   * checked.
   *
   * @example `{ isOk: true, value: "all" }`
   */
  requested: Outcome<RequestedPaths>;
};

/** What every request holds, however the person asked. */
type RequestFields = {
  /** The repo's default branch, which holds `okf.signers`. @example "main" */
  defaultBranch: string;

  /** Who asked, by login. @example "jjloneman" */
  login: string;

  /** The pull request's number. @example 147 */
  number: number;
};

/**
 * The comment commands, each the word after `/okf` that a comment's first
 * line opens with; `okf-sign-off.yml`'s job `if` starts for each.
 */
export const OKF_COMMANDS: readonly OkfCommand[] = ["leave-draft", "verify"];

/**
 * Write the comment line that asks for one record, such as
 * `/okf verify <path>`, for a comment to give in a code block, or nothing
 * when the line wouldn't read back as that record alone, as a path with a
 * comma, a backtick, a line break or edge spaces wouldn't.
 *
 * - A path with an invisible format character, such as a bidi override, or
 *   a line or paragraph separator, gets none either, since the code block
 *   would show it as some other path.
 *
 * @example `formatCommand({ command: "verify", path: "docs/a.md" })`
 */
export function formatCommand(params: {
  /** The command. @example "leave-draft" */
  command: OkfCommand;

  /** The record, from the repo root. @example "docs/a.md" */
  path: string;
}): string | undefined {
  const { command, path } = params;

  // Read back as `readCommentAsk` reads what follows the command.
  const requested = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}`]/u.test(path)
    ? undefined
    : readRequestedPaths(dropBackticks(` ${path}`));

  return requested?.isOk === true &&
    requested.value !== "all" &&
    requested.value.length === 1 &&
    requested.value[0] === path
    ? `/okf ${command} ${path}`
    : undefined;
}

/**
 * Write the lines a draft's review thread gives for its record, or nothing
 * when a path wouldn't read back, as `formatCommand` says.
 *
 * @example `formatThreadCommands({ canReply: false, path: "docs/a.md" })`
 */
export function formatThreadCommands(params: {
  /** Whether a reply in the thread runs the command too. @example true */
  canReply: boolean;

  /** The record, from the repo root. @example "docs/a.md" */
  path: string;
}): ThreadCommands | undefined {
  const { canReply, path } = params;
  const leaveDraft = formatCommand({ command: "leave-draft", path });
  const verify = formatCommand({ command: "verify", path });

  return leaveDraft === undefined || verify === undefined
    ? undefined
    : { canReply, leaveDraft, verify };
}

/**
 * Read the command a reply in a review thread opens with, or nothing when
 * its first line isn't one; a reply names its record by its thread, so a
 * reply that names any records, `all` included, says so in `hasPaths`.
 *
 * @example `readReplyCommand("/okf verify")`
 */
export function readReplyCommand(body: string):
  | {
      /** The command. @example "verify" */
      command: OkfCommand;

      /** Whether it names records after the command. @example false */
      hasPaths: boolean;
    }
  | undefined {
  const [firstLine = ""] = body.split(/\r\n?|\n/u);
  const found = readCommand(firstLine.trimEnd());

  return found === undefined
    ? undefined
    : { command: found.command, hasPaths: found.rest.trim() !== "" };
}

/** Read what a run's event asks, by the job's environment. */
export function readSignOffAsk(
  env: Readonly<Record<string, string | undefined>>
): Outcome<SignOffAsk> {
  const name = env.GITHUB_EVENT_NAME;

  if (
    name !== "issue_comment" &&
    name !== "workflow_dispatch" &&
    name !== "workflow_run"
  ) {
    return {
      isOk: true,
      value: {
        kind: "ignore",
        reason: `Nothing to do for a ${name ?? "missing"} event.`,
      },
    };
  }

  const event = readActionsEvent(env);

  if (!event.isOk) {
    return event;
  }

  if (name === "workflow_run") {
    return readReplyAsk(event.value);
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

/**
 * Read the command a comment's first line opens with, in any case, before a
 * space, a tab or the line's end, and the text after it, which names the
 * records; or nothing, as for `/okf verifyall`.
 */
function readCommand(line: string):
  | {
      /** The command. @example "verify" */
      command: OkfCommand;

      /** What follows it. @example " docs/a.md" */
      rest: string;
    }
  | undefined {
  for (const command of OKF_COMMANDS) {
    const prefix = `/okf ${command}`;
    const next = line.charAt(prefix.length);

    if (
      line.slice(0, prefix.length).toLowerCase() === prefix &&
      (next === "" || next === " " || next === "\t")
    ) {
      return { command, rest: line.slice(prefix.length) };
    }
  }

  return undefined;
}

/** Read a comment command's ask, or nothing when it holds none. */
function readCommentAsk(event: unknown): Outcome<SignOffAsk> {
  const read = (keys: readonly string[]): unknown =>
    readPath({ keys, value: event });

  if (
    read(["action"]) === "edited" &&
    read(["comment", "user", "type"]) === "Bot"
  ) {
    return readCheckboxAsk(event);
  }

  const body = read(["comment", "body"]);
  const [firstLine = ""] =
    typeof body === "string" ? body.split(/\r\n?|\n/u) : [];
  const found = readCommand(firstLine.trimEnd());
  const pullRequest = read(["issue", "pull_request"]);

  if (
    read(["action"]) !== "created" ||
    typeof pullRequest !== "object" ||
    pullRequest === null ||
    found === undefined
  ) {
    return {
      isOk: true,
      value: {
        kind: "ignore",
        reason:
          "Nothing to do: this isn't a new /okf verify or /okf leave-draft comment on a pull request.",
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
  const url = read(["comment", "html_url"]);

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
        "The comment's author isn't the event's sender, so it does nothing.",
    };
  }

  return {
    isOk: true,
    value: {
      kind: "request",
      request: {
        askedBy: {
          askedAt,
          commentId,
          kind: "comment",
          url: typeof url === "string" ? url : undefined,
        },
        command: found.command,
        defaultBranch,
        login,
        number,
        requested: readRequestedPaths(dropBackticks(found.rest)),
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
          kind: "request",
          request: {
            askedBy: { kind: "manual", runId },
            command: "verify",
            defaultBranch,
            login,
            number,
            requested,
          },
        },
      }
    : requested;
}

/**
 * Read a relay run's `workflow_run` as replies to look for, or nothing when
 * it isn't a person's review comment's run that ended well.
 *
 * - Only what GitHub wrote of the relay's run is read: its event, its actor,
 *   its attempt and when it was created, and its one pull request; never
 *   its name or anything its job wrote, which the pull request's own copy
 *   of the relay sets.
 *
 * - A re-run keeps the first run's actor whoever re-runs it, so a relay run
 *   past its first attempt, or re-run by someone else, is refused.
 *
 * - A relay run whose head is in another repo, as a fork's is, or that names
 *   no pull request or several, does nothing, as a fork gets no sign-off.
 */
function readReplyAsk(event: unknown): Outcome<SignOffAsk> {
  const read = (keys: readonly string[]): unknown =>
    readPath({ keys, value: event });
  const relay = (keys: readonly string[]): unknown =>
    read(["workflow_run", ...keys]);
  const ignore = (reason: string): Outcome<SignOffAsk> => ({
    isOk: true,
    value: { kind: "ignore", reason },
  });
  const pulls = relay(["pull_requests"]);

  if (
    read(["action"]) !== "completed" ||
    relay(["event"]) !== "pull_request_review_comment" ||
    relay(["conclusion"]) !== "success"
  ) {
    return ignore(
      "Nothing to do: this isn't a review comment's relay run that succeeded."
    );
  }

  if (relay(["actor", "type"]) !== "User") {
    return ignore("Nothing to do: a bot's review comment asks nothing.");
  }

  const actorId = relay(["actor", "id"]);
  const defaultBranch = read(["repository", "default_branch"]);
  const login = relay(["actor", "login"]);
  const runCreatedAt = relay(["created_at"]);

  if (
    typeof actorId !== "number" ||
    typeof defaultBranch !== "string" ||
    typeof login !== "string" ||
    typeof runCreatedAt !== "string"
  ) {
    return {
      isOk: false,
      reason:
        "The relay run's event needs its actor, when it was created, and the default branch.",
    };
  }

  if (
    relay(["run_attempt"]) !== 1 ||
    relay(["triggering_actor", "id"]) !== actorId
  ) {
    return {
      isOk: false,
      reason:
        "The relay run was re-run, which keeps the first run's actor whoever re-runs it, so reply in the review thread again instead.",
    };
  }

  const number =
    Array.isArray(pulls) && pulls.length === 1
      ? readPath({ keys: ["number"], value: pulls[0] })
      : undefined;

  if (
    typeof number !== "number" ||
    !Number.isSafeInteger(number) ||
    number < 1 ||
    relay(["head_repository", "full_name"]) !==
      read(["repository", "full_name"])
  ) {
    return ignore(
      "Nothing to do: the relay run names no one pull request from a branch of this repo."
    );
  }

  return {
    isOk: true,
    value: {
      kind: "request",
      request: {
        askedBy: { actorId, kind: "reply", runCreatedAt },
        command: "reply",
        defaultBranch,
        login,
        number,
      },
    },
  };
}
