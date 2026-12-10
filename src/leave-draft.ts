/*
 * `/okf leave-draft`: leave a pull request's draft records as drafts on
 * behalf of the person who asked, by replying in each record's review
 * thread with the note and resolving it, through GitHub's API.
 *
 * - `sign-off-command.ts` reads the request and checks the person, the
 *   branch and the attempt first, as for a sign-off; this file runs once
 *   those pass.
 *
 * - `leave-draft-plan.ts` decides which threads to resolve; each record's
 *   reply and resolve run one at a time, so a GitHub error on one record
 *   doesn't stop the rest, and the comment lists each record not left.
 *
 * - It commits nothing, so it never needs the head to stay where it was;
 *   a push meanwhile is the next OKF check's to report.
 */
import type { GitHubClient, PullHead } from "./github-client.ts";
import type { Outcome } from "./outcome.ts";
import type { CheckedEnd } from "./sign-off-command.ts";
import type { Refusal } from "./sign-off-plan.ts";
import type { CommentAsk, SignOffRequest } from "./sign-off-request.ts";

import { EXIT_CODES } from "./exit-codes.ts";
import {
  type LeaveOutcome,
  type LeaveTarget,
  listLeaveCandidates,
  planLeaveDraft,
  wordLeaveDraftComment,
  wordLeaveDraftReply,
} from "./leave-draft-plan.ts";
import { type Output, toTerminalLine } from "./output.ts";
import { readReviewThread } from "./review-plan.ts";
import { formatOwnText } from "./review-wording.ts";
import { checkHead } from "./sign-off-checks.ts";
import { readRecordFiles } from "./sign-off-records.ts";

/**
 * Leave what a checked signer asked for as drafts, saying on the pull
 * request what wasn't left.
 *
 * @returns the run's exit code, and whether every record asked was left.
 */
export async function leaveChecked(params: {
  /** The pull request's client. @example `createGitHubClient(target)` */
  client: Pick<
    GitHubClient,
    "createPullComment" | "readFile" | "replyToThread" | "resolveThread"
  >;

  /** The repo the run is in, as `owner/name`. @example "jjloneman/okf-tools" */
  fullName: string;

  /** The review threads, unread. @example `{ isOk: true, value: [] }` */
  nodes: Outcome<unknown[]>;

  /** Where the run prints. @example `createOutput("okf")` */
  output: Output;

  /** The pull request's head, once read. @example `{ isOk: true, … }` */
  pull: Outcome<PullHead>;

  /**
   * What the run was asked, by a comment, since only one asks this.
   *
   * @example `{ askedBy: { kind: "comment", … }, command: "leave-draft", … }`
   */
  request: {
    /** The comment that asked. @example `{ kind: "comment", … }` */
    askedBy: CommentAsk;
  } & Omit<SignOffRequest, "askedBy">;

  /** How to ask again, as a clause. @example "post the command again" */
  retry: string;
}): Promise<CheckedEnd> {
  const { client, fullName, nodes, output, pull, request, retry } = params;
  const { askedBy, login, requested } = request;
  const failed: CheckedEnd = { code: EXIT_CODES.failure, isAllDone: false };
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

    return failed;
  };

  if (!requested.isOk) {
    return refuse(requested.reason);
  }

  const head = checkHead({ fullName, head: pull });

  if (!head.isOk) {
    return refuse(head.reason);
  }

  if (!nodes.isOk) {
    return refuse(`Couldn't read the review threads: ${nodes.reason}`);
  }

  const threads = nodes.value.flatMap((node) => readReviewThread(node) ?? []);
  const { failed: unread, files } = await readRecordFiles({
    client,
    paths: listLeaveCandidates({ requested: requested.value, threads }),
    ref: head.value.sha,
  });
  const plan = planLeaveDraft({
    askedAt: askedBy.askedAt,
    files: new Map([...files].map(([filePath, file]) => [filePath, file.sha])),
    login,
    requested: requested.value,
    retry,
    threads,
    unread: new Map(unread.map(({ path, reason }) => [path, reason])),
  });

  if (
    plan.leave.length === 0 &&
    plan.refused.length === 0 &&
    plan.already.length === 0
  ) {
    return refuse(
      "The pull request has no open draft review comment, so there's nothing to leave as a draft."
    );
  }

  const reply = wordLeaveDraftReply({ login, url: askedBy.url });
  const left = [...plan.already];
  const notLeft: Refusal[] = [...plan.refused];

  for (const target of plan.leave) {
    const done = await leaveTarget({ client, reply, retry, target });

    if (done.isOk) {
      left.push(target.path);
    } else {
      notLeft.push({ path: target.path, reason: done.reason });
    }
  }

  output.info(
    `${String(left.length)} left as drafts for ${login}, ${String(notLeft.length)} not.`
  );

  if (notLeft.length > 0) {
    await post({ left: left.sort(), notLeft });
  }

  return {
    code: left.length > 0 ? EXIT_CODES.ok : EXIT_CODES.failure,
    isAllDone: left.length > 0 && notLeft.length === 0,
  };
}

/**
 * Leave one record as a draft: reply in each of its threads that doesn't
 * hold the note yet, then resolve it, stopping at the first failure.
 *
 * @returns nothing, or why the record wasn't left, as a clause.
 */
async function leaveTarget(params: {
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
