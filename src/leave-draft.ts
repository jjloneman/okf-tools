/*
 * `/okf leave-draft`: leave a pull request's draft records as drafts on
 * behalf of the person who asked, by writing `left <login>` on each one's
 * line in the sign-off comment, then posting the `OKF drafts` status.
 *
 * - `sign-off-command.ts` reads the request and checks the person, the
 *   branch and the attempt first, as for a sign-off; this file runs once
 *   those pass.
 *
 * - `leave-draft-lines.ts` decides which records to leave, against the
 *   comment's lines; the comment is edited once, with the workflow's own
 *   token, so it stays written by the bot alone, which okf-check trusts.
 *
 * - The comment names the head its list is as of, so a run refuses one from
 *   an older head; it posts the status only once it reads the comment back
 *   at the head, and reads it once more after a `success`, posting the
 *   count again when a comments run overwrote it meanwhile.
 *
 * - It commits nothing, so it never needs the head to stay where it was; a
 *   push meanwhile is the next OKF check's to report.
 *
 * - `leaveTarget` keeps the thread-based way a reply in a review thread
 *   still asks for, until review threads go.
 */
import type { GitHubClient, PullHead } from "./github-client.ts";
import type { Outcome } from "./outcome.ts";
import type { CheckedEnd } from "./sign-off-command.ts";
import type { Refusal } from "./sign-off-plan.ts";
import type { CommentRequest } from "./sign-off-request.ts";

import {
  countLinesWaiting,
  type DraftsStatus,
  planDraftsStatus,
} from "./drafts-status.ts";
import { EXIT_CODES } from "./exit-codes.ts";
import { listLineCandidates, planLineLeave } from "./leave-draft-lines.ts";
import {
  type LeaveOutcome,
  type LeaveTarget,
  wordLeaveDraftComment,
} from "./leave-draft-plan.ts";
import { type Output, toTerminalLine } from "./output.ts";
import { formatOwnText } from "./review-wording.ts";
import { loadSignOffComment } from "./sign-off-anchors.ts";
import { checkHead } from "./sign-off-checks.ts";
import { postDraftsStatus } from "./sign-off-comment-run.ts";
import {
  GITHUB_COMMENT_LIMIT,
  readPullUrl,
  rewriteLeft,
} from "./sign-off-comment-text.ts";
import { isTrustedHistory, readAnchorLines } from "./sign-off-history.ts";
import { canWriteLeft, type LeftBy, readDraftLines } from "./sign-off-lines.ts";
import { readRecordFiles } from "./sign-off-records.ts";

/** The calls the workflow's own token makes: the comment and the status. */
export type ActionsClient = Pick<
  GitHubClient,
  | "createCommitStatus"
  | "listPullComments"
  | "readCommentHistory"
  | "updatePullComment"
>;

/** Why a run with no workflow token can't leave a draft, as a sentence. */
export const NO_ACTIONS_TOKEN =
  "This workflow passes no OKF_ACTIONS_TOKEN, which edits the sign-off comment and posts the OKF drafts status, so nothing was left as a draft; grant the job `pull-requests: write` and `statuses: write`, then ask again.";

/**
 * Leave what a checked signer asked for as drafts, saying on the pull
 * request what wasn't left.
 *
 * @returns the run's exit code, and whether every record asked was left
 * and the status posted.
 */
export async function leaveChecked(params: {
  /**
   * The workflow's own token's client, or why there's none.
   *
   * @example `{ isOk: true, value: createGitHubClient(actionsTarget) }`
   */
  actions: Outcome<ActionsClient>;

  /** The app's client. @example `createGitHubClient(target)` */
  client: Pick<
    GitHubClient,
    "createPullComment" | "listPullComments" | "readCommentHistory" | "readFile"
  >;

  /** The repo the run is in, as `owner/name`. @example "jjloneman/okf-tools" */
  fullName: string;

  /** Where the run prints. @example `createOutput("okf")` */
  output: Output;

  /** The pull request's head, once read. @example `{ isOk: true, … }` */
  pull: Outcome<PullHead>;

  /**
   * What the run was asked, by a comment, since only one asks this here; a
   * reply goes to `answer-replies.ts`.
   *
   * @example `{ askedBy: { kind: "comment", … }, command: "leave-draft", … }`
   */
  request: CommentRequest;

  /** How to ask again, as a clause. @example "post the command again" */
  retry: string;
}): Promise<CheckedEnd> {
  const { actions, client, fullName, output, pull, request, retry } = params;
  const { askedBy, login, requested } = request;
  const post = async (outcome: LeaveOutcome | string): Promise<void> => {
    const posted = await client.createPullComment(
      wordLeaveDraftComment({ login, outcome })
    );

    if (!posted.isOk) {
      output.error(
        toTerminalLine(`Couldn't comment on the pull request: ${posted.reason}`)
      );
    }
  };
  const refuse = async (reason: string): Promise<CheckedEnd> => {
    await post(reason);

    output.error(toTerminalLine(reason));

    return { code: EXIT_CODES.failure, isAllDone: false };
  };

  if (!requested.isOk) {
    return refuse(requested.reason);
  }

  const head = checkHead({ fullName, head: pull });

  if (!head.isOk) {
    return refuse(head.reason);
  }

  if (!actions.isOk) {
    return refuse(actions.reason);
  }

  if (!canWriteLeft(login)) {
    return refuse(
      `The login ${formatOwnText(login)} can't be written on a record's line in the sign-off comment, so nothing was left as a draft; run \`okf verify\` in a terminal, or merge the drafts another way.`
    );
  }

  const comment = await loadSignOffComment(client);

  if (!comment.isOk) {
    return refuse(comment.reason);
  }

  const { body } = comment.value.history;
  const read = readAnchorLines(comment.value.history);

  if (!read.isOk) {
    return refuse(read.reason);
  }

  const { anchors, lines } = read.value;

  if (lines.head !== head.value.sha) {
    return refuse(
      `The sign-off comment lists the drafts as of an older commit than the pull request's head, so nothing was left as a draft; ${retry} once the OKF check on the latest commit has run, or re-run that check if it already has.`
    );
  }

  const { failed: unread, files } = await readRecordFiles({
    client,
    paths: listLineCandidates({
      anchors,
      requested: requested.value,
    }),
    ref: head.value.sha,
  });
  const plan = planLineLeave({
    anchors,
    askedAt: askedBy.askedAt,
    files: new Map([...files].map(([filePath, file]) => [filePath, file.sha])),
    requested: requested.value,
    retry,
    unread: new Map(unread.map(({ path, reason }) => [path, reason])),
  });

  if (
    plan.leave.length === 0 &&
    plan.refused.length === 0 &&
    plan.already.length === 0
  ) {
    return refuse(
      "The sign-off comment lists no draft ready to leave, so there's nothing to leave as a draft."
    );
  }

  const left = [...plan.already];
  const notLeft: Refusal[] = [...plan.refused];

  if (plan.leave.length > 0) {
    const written = await writeLeft({
      actions: actions.value,
      body,
      commentId: comment.value.id,
      leftBy: { commentId: askedBy.commentId, login },
      paths: plan.leave,
      retry,
    });

    if (written.isOk) {
      left.push(...plan.leave);
    } else {
      notLeft.push(
        ...plan.leave.map((path) => ({ path, reason: written.reason }))
      );
    }
  }

  // Nothing left means nothing changed, so the last status still holds.
  const isPosted =
    left.length === 0 ||
    (await postLeftStatus({
      actions: actions.value,
      head: head.value.sha,
      output,
    }));

  output.info(
    `${String(left.length)} left as drafts for ${login}, ${String(notLeft.length)} not.`
  );

  if (notLeft.length > 0 || !isPosted) {
    await post({
      left: left.sort((a, b) => a.localeCompare(b)),
      notLeft,
      ...(isPosted
        ? {}
        : {
            note: `The OKF drafts status couldn't be posted, so the merge may still wait on it; ${retry}.`,
          }),
    });
  }

  return {
    code: left.length > 0 && isPosted ? EXIT_CODES.ok : EXIT_CODES.failure,
    isAllDone: left.length > 0 && notLeft.length === 0 && isPosted,
  };
}

/**
 * Leave one record as a draft by its review threads: reply in each one that
 * doesn't hold the note yet, then resolve it, stopping at the first failure,
 * as a reply in a review thread still asks until review threads go.
 *
 * @returns nothing, or why the record wasn't left, as a clause.
 */
export async function leaveTarget(params: {
  /** The pull request's client. @example `createGitHubClient(target)` */
  client: Pick<GitHubClient, "replyToThread" | "resolveThread">;

  /** The reply's text. @example "📝 Leaving this record as a draft…" */
  reply: string;

  /** How to ask again, as a clause. @example "post the command again" */
  retry: string;

  /** The record and its threads. @example `{ path: "docs/a.md", … }` */
  target: LeaveTarget;
}): Promise<Outcome<void>> {
  const { client, reply, retry, target } = params;

  for (const thread of target.threads) {
    if (!thread.isNoted) {
      const replied = await client.replyToThread({
        body: reply,
        threadId: thread.id,
      });

      if (!replied.isOk) {
        return {
          isOk: false,
          reason: `couldn't be replied to in its review comment: ${formatOwnText(replied.reason)}; ${retry}`,
        };
      }
    }

    const resolved = await client.resolveThread(thread.id);

    if (!resolved.isOk) {
      return {
        isOk: false,
        reason: `got the note, but its review comment couldn't be resolved: ${formatOwnText(resolved.reason)}; ${retry}`,
      };
    }
  }

  return { isOk: true, value: undefined };
}

/**
 * Post the status the sign-off comment now gives at the head, read back
 * with the workflow's token; after a `success`, read it once more, and post
 * again when a comments run overwrote it meanwhile.
 *
 * @returns whether every status it meant to post was posted.
 */
async function postLeftStatus(params: {
  /** The workflow's own token's client. @example `createGitHubClient(…)` */
  actions: ActionsClient;

  /** The pull request's head. @example "e8da3644c0b1…" */
  head: string;

  /** Where the run prints. @example `createOutput("okf")` */
  output: Output;
}): Promise<boolean> {
  const { actions, head, output } = params;
  const postRead = async (): Promise<
    | {
        /** Whether GitHub took it. @example true */
        isPosted: boolean;

        /** What was posted. @example `{ state: "success", … }` */
        status: DraftsStatus;
      }
    | undefined
  > => {
    const read = await readLeftStatus({ actions, head });

    if (read === undefined) {
      return undefined;
    }

    const isPosted = await postDraftsStatus({
      client: actions,
      output,
      sha: head,
      ...read,
    });

    return { isPosted, status: read.status };
  };
  const first = await postRead();

  if (first?.status.state !== "success" || !first.isPosted) {
    return first?.isPosted ?? true;
  }

  const second = await readLeftStatus({ actions, head });

  if (second === undefined || second.status.state === "success") {
    return true;
  }

  return postDraftsStatus({ client: actions, output, sha: head, ...second });
}

/**
 * Read the status the sign-off comment gives at the head: its waiting
 * count, or `failure` with no count when it can't be read or trusted, or
 * nothing when it's as of another head, whose own run posts it.
 */
async function readLeftStatus(params: {
  /** The workflow's own token's client. @example `createGitHubClient(…)` */
  actions: ActionsClient;

  /** The pull request's head. @example "e8da3644c0b1…" */
  head: string;
}): Promise<
  | {
      /** What to post. @example `{ state: "success", … }` */
      status: DraftsStatus;

      /** The comment's link, if any. @example "https://…#issuecomment-9" */
      targetUrl: string | undefined;
    }
  | undefined
> {
  const { actions, head } = params;
  const unknown = planDraftsStatus({ isBlocked: false, waiting: undefined });
  const comment = await loadSignOffComment(actions);

  if (!comment.isOk || !isTrustedHistory(comment.value.history)) {
    return { status: unknown, targetUrl: undefined };
  }

  const { body } = comment.value.history;
  const lines = readDraftLines(body);
  const pullUrl = readPullUrl(body);
  const targetUrl =
    pullUrl === undefined
      ? undefined
      : `${pullUrl}#issuecomment-${String(comment.value.id)}`;

  if (!lines.isOk) {
    return { status: unknown, targetUrl };
  }

  if (lines.value.head !== head) {
    return undefined;
  }

  return {
    status: planDraftsStatus({
      isBlocked: [...lines.value.lines.values()].some(
        ({ isBlocked }) => isBlocked === true
      ),
      waiting: countLinesWaiting(lines.value),
    }),
    targetUrl,
  };
}

/**
 * Write `left` on each record's line, and its row and the summary's count,
 * in one edit with the workflow's token.
 *
 * @returns nothing, or why no record was left, as a clause.
 */
async function writeLeft(params: {
  /** The workflow's own token's client. @example `createGitHubClient(…)` */
  actions: ActionsClient;

  /** The comment's text now. @example "## 📝 Draft records…" */
  body: string;

  /** The comment's REST ID. @example 2_400_000_001 */
  commentId: number;

  /** Who left them, and with which comment. @example `{ … }` */
  leftBy: LeftBy;

  /** The records to leave. @example ["docs/a.md"] */
  paths: readonly string[];

  /** How to ask again, as a clause. @example "post the command again" */
  retry: string;
}): Promise<Outcome<void>> {
  const { actions, body, commentId, leftBy, paths, retry } = params;
  const rewritten = rewriteLeft({
    body,
    left: new Map(paths.map((path) => [path, leftBy])),
  });

  if (rewritten === undefined) {
    return {
      isOk: false,
      reason: `couldn't be marked in the sign-off comment, which isn't as the OKF check wrote it; ${retry} once the OKF check has run again`,
    };
  }

  if (rewritten.length > GITHUB_COMMENT_LIMIT) {
    return {
      isOk: false,
      reason:
        "couldn't be marked in the sign-off comment, which would grow past what GitHub takes; leave fewer records at once",
    };
  }

  const edited = await actions.updatePullComment({
    body: rewritten,
    commentId,
  });

  return edited.isOk
    ? edited
    : {
        isOk: false,
        reason: `couldn't be marked in the sign-off comment: ${formatOwnText(edited.reason)}; ${retry}`,
      };
}
