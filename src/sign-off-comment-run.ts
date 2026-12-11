/*
 * Write `okf review-comments --sign-off-comment`'s comment on the
 * conversation, once the run's threads are done: find an earlier run's
 * comment, read its edit history, then post, edit or replace it as
 * `sign-off-comment.ts` plans, then post the `OKF drafts` status.
 *
 * - A replaced comment is edited only once the new one is up, so a failure
 *   between them leaves the newest, which a sign-off reads, trusted.
 *
 * - A comment it can't read or write prints why and posts the status as
 *   `error`, so a merge never passes on a comment the run couldn't check;
 *   the drafts are still threads or annotations.
 *
 * - The status is posted even when no comment is, as `success` once no
 *   draft in the diff waits.
 */
import type { DateTime } from "luxon";

import type { CheckFinding } from "./check-engine.ts";
import type { CommitStatus, GitHubClient } from "./github-client.ts";
import type { ChangedFiles } from "./github-files.ts";
import type { ReviewThread } from "./review-plan.ts";

import {
  COUNT_FAILED,
  DRAFTS_CONTEXT,
  type DraftsStatus,
} from "./drafts-status.ts";
import { type Output, toTerminalLine } from "./output.ts";
import {
  findSignOffComment,
  planSignOffComment,
  planSignOffStatus,
} from "./sign-off-comment.ts";

/** What the run prints once it posted, edited or replaced the comment. */
const DONE = {
  create: "Posted the sign-off comment.",
  replace:
    "Replaced the sign-off comment, which someone else had edited, with a new one.",
  update: "Edited the sign-off comment.",
} as const;

/**
 * Post the `OKF drafts` status on a commit, saying why when GitHub refuses.
 *
 * @returns whether GitHub took it.
 */
export async function postDraftsStatus(params: {
  /** The pull request's client. @example `createGitHubClient(target)` */
  client: Pick<GitHubClient, "createCommitStatus">;

  /** Where the run prints. @example `createOutput("okf")` */
  output: Output;

  /** The commit it's on. @example "e8da3644c0b1e8da3644c0b1e8da3644c0b1e8da" */
  sha: string;

  /** The status. @example `{ description: "…", state: "success" }` */
  status: DraftsStatus;

  /** The page it links to, if any. @example "https://github.com/o/r/pull/1" */
  targetUrl: string | undefined;
}): Promise<boolean> {
  const { client, output, sha, status, targetUrl } = params;
  const posted = await client.createCommitStatus({
    ...status,
    context: DRAFTS_CONTEXT,
    sha,
    targetUrl,
  } satisfies CommitStatus);

  if (!posted.isOk) {
    output.error(
      toTerminalLine(
        `Couldn't post the ${DRAFTS_CONTEXT} status: ${posted.reason}`
      )
    );

    return false;
  }

  output.info(`Posted ${DRAFTS_CONTEXT}: ${status.description}`);

  return true;
}

/**
 * Post, edit or replace the sign-off comment, from the threads as the run
 * left them, or say why it couldn't, then post the `OKF drafts` status.
 *
 * @returns whether the status was posted.
 */
export async function writeSignOffComment(params: {
  /** The pull request's client. @example `createGitHubClient(target)` */
  client: Pick<
    GitHubClient,
    | "createCommitStatus"
    | "createPullComment"
    | "listPullComments"
    | "readCommentHistory"
    | "updatePullComment"
  >;

  /** The head commit the run checked. @example "e8da3644c0b1" */
  commitId: string;

  /** The drafts `okf check` reported. @example `[{ code: "T001", … }]` */
  drafts: readonly CheckFinding[];

  /** The changed files. @example `{ blobs: new Map(), removed: new Set() }` */
  files: ChangedFiles;

  /**
   * Whether to offer the checkbox that signs off every ready record.
   *
   * @example true
   */
  hasCheckbox: boolean;

  /** When the run checks, in UTC. @example `DateTime.utc()` */
  now: DateTime;

  /** Where the run prints. @example `createOutput("okf")` */
  output: Output;

  /** The pull request's page. @example "https://github.com/o/r/pull/1" */
  pullUrl: string;

  /** The logins in `okf.signers`. @example ["jjloneman"] */
  signers: readonly string[];

  /**
   * The draft threads as the run left them.
   *
   * @example `[{ blob: "3b18e51…", code: "T001", … }]`
   */
  threads: readonly ReviewThread[];
}): Promise<boolean> {
  const { client, commitId, output, pullUrl, ...plan } = params;
  const post = (
    status: DraftsStatus,
    targetUrl: string | undefined
  ): Promise<boolean> =>
    postDraftsStatus({ client, output, sha: commitId, status, targetUrl });
  const fail = (reason: string): Promise<boolean> => {
    output.error(
      toTerminalLine(`Couldn't update the sign-off comment: ${reason}`)
    );

    return post(COUNT_FAILED, undefined);
  };
  const comments = await client.listPullComments();

  if (!comments.isOk) {
    return fail(comments.reason);
  }

  const found = findSignOffComment(comments.value);

  // Its edit history says whether anyone else ever wrote in it.
  const history =
    found === undefined
      ? undefined
      : await client.readCommentHistory(found.nodeId);

  if (history?.isOk === false) {
    return fail(history.reason);
  }

  const existing =
    found === undefined || history === undefined
      ? undefined
      : { history: history.value, id: found.id };
  const action = planSignOffComment({ ...plan, commitId, existing, pullUrl });
  const status = planSignOffStatus({ ...plan, existing });

  if (action.kind === "none") {
    return post(
      status,
      found === undefined
        ? undefined
        : `${pullUrl}#issuecomment-${String(found.id)}`
    );
  }

  const outcome = await (action.kind === "update"
    ? client.updatePullComment(action)
    : client.createPullComment(action.body));

  if (!outcome.isOk) {
    return fail(outcome.reason);
  }

  // The new comment is up and newest, so a sign-off reads it; the old one
  // only keeps its marker, which `findSignOffComment` passes over.
  const replaced =
    action.kind === "replace"
      ? await client.updatePullComment({
          body: action.oldBody,
          commentId: action.commentId,
        })
      : outcome;

  if (replaced.isOk) {
    output.info(DONE[action.kind]);
  } else {
    output.error(
      toTerminalLine(
        `Posted a new sign-off comment, but couldn't mark the old one replaced: ${replaced.reason}`
      )
    );
  }

  return post(
    status,
    action.kind === "update"
      ? `${pullUrl}#issuecomment-${String(action.commentId)}`
      : pullUrl
  );
}
