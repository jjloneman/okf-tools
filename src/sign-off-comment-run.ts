/*
 * Write `okf review-comments --sign-off-comment`'s comment on the
 * conversation, once the run's threads are done: find an earlier run's
 * comment, read its edit history, then post, edit or replace it as
 * `sign-off-comment.ts` plans.
 *
 * - A replaced comment is edited only once the new one is up, so a failure
 *   between them leaves the newest, which a sign-off reads, trusted.
 *
 * - A comment it can't read or write prints why and leaves the run passing,
 *   since the drafts are already threads or annotations.
 */
import type { DateTime } from "luxon";

import type { CheckFinding } from "./check-engine.ts";
import type { GitHubClient } from "./github-client.ts";
import type { ChangedFiles } from "./github-files.ts";
import type { ReviewThread } from "./review-plan.ts";

import { type Output, toTerminalLine } from "./output.ts";
import { findSignOffComment, planSignOffComment } from "./sign-off-comment.ts";

/** What the run prints once it posted, edited or replaced the comment. */
const DONE = {
  create: "Posted the sign-off comment.",
  replace:
    "Replaced the sign-off comment, which someone else had edited, with a new one.",
  update: "Edited the sign-off comment.",
} as const;

/**
 * Post, edit or replace the sign-off comment, from the threads as the run
 * left them, or say why it couldn't.
 */
export async function writeSignOffComment(params: {
  /** The pull request's client. @example `createGitHubClient(target)` */
  client: Pick<
    GitHubClient,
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
}): Promise<void> {
  const { client, output, ...plan } = params;
  const fail = (reason: string): void => {
    output.error(
      toTerminalLine(`Couldn't update the sign-off comment: ${reason}`)
    );
  };
  const comments = await client.listPullComments();

  if (!comments.isOk) {
    fail(comments.reason);

    return;
  }

  const found = findSignOffComment(comments.value);

  // Its edit history says whether anyone else ever wrote in it.
  const history =
    found === undefined
      ? undefined
      : await client.readCommentHistory(found.nodeId);

  if (history?.isOk === false) {
    fail(history.reason);

    return;
  }

  const action = planSignOffComment({
    ...plan,
    existing:
      found === undefined || history === undefined
        ? undefined
        : { history: history.value, id: found.id },
  });

  if (action.kind === "none") {
    return;
  }

  const outcome = await (action.kind === "update"
    ? client.updatePullComment(action)
    : client.createPullComment(action.body));
  const replaced =
    outcome.isOk && action.kind === "replace"
      ? await client.updatePullComment({
          body: action.oldBody,
          commentId: action.commentId,
        })
      : outcome;

  if (!replaced.isOk) {
    fail(replaced.reason);

    return;
  }

  output.info(DONE[action.kind]);
}
