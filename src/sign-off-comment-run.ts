/*
 * Write `okf review-comments`' sign-off comment on the conversation: find an
 * earlier run's comment, read its edit history, then post, edit or replace
 * it as `sign-off-comment.ts` plans, then post the `⏳ OKF drafts` status.
 *
 * - A replaced comment is edited only once the new one is up, so a failure
 *   between them leaves the newest, which a sign-off reads, trusted.
 *
 * - A comment it can't read or write prints why and posts the status as
 *   `error`, so a merge never passes on a comment the run couldn't check;
 *   the drafts are still the check's annotations.
 *
 * - The status is posted even when no comment is, as `success` once no
 *   draft in the diff waits.
 *
 * - Each record the comment links is read at the head for its `title`, a
 *   few at a time, up to 100; a read GitHub fails fails the comment as any
 *   other read does, so a row never loses its title to a passing error,
 *   while a file it can't use, such as one with no frontmatter or one over
 *   1 megabyte, gives the row its path alone.
 */

import type { DateTime } from "luxon";

import type { CheckFinding } from "./check-report.ts";
import type { CommitStatus, GitHubClient } from "./github-client.ts";
import type { ChangedFiles } from "./github-files.ts";

import {
  COUNT_FAILED,
  DRAFTS_CONTEXT,
  type DraftsStatus,
} from "./drafts-status.ts";
import { readRecordSummary } from "./frontmatter/read.ts";
import { readRepoText, type RepoFile } from "./github-contents.ts";
import { NO_SIGNER } from "./index-command.ts";
import { type Output, toTerminalLine } from "./output.ts";
import {
  findSignOffComment,
  listTitledPaths,
  planSignOffComment,
  planSignOffStatus,
  readEarlierLines,
} from "./sign-off-comment.ts";
import { readHeadFacts } from "./sign-off-head-facts.ts";
import { readRecordFiles } from "./sign-off-records.ts";

/**
 * The most records a run reads for their titles, sorted by path, so a pull
 * request with many drafts spends at most a tenth of the 1,000 requests an
 * hour GitHub gives a repo's `GITHUB_TOKEN`, as its REST docs say; the
 * rest are listed by path.
 */
const MAX_TITLE_READS = 100;

/** What the run prints once it posted, edited or replaced the comment. */
const DONE = {
  create: "Posted the sign-off comment.",
  replace:
    "Replaced the sign-off comment, which someone else had edited, with a new one.",
  update: "Edited the sign-off comment.",
} as const;

/**
 * Post the `⏳ OKF drafts` status on a commit, saying why when GitHub refuses.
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
 * Post, edit or replace the sign-off comment, or say why it couldn't, then
 * post the `⏳ OKF drafts` status.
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
    | "readFile"
    | "readObjectIds"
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
  const facts = await readHeadFacts({
    client,
    commitId,
    drafts: plan.drafts,
    earlier: readEarlierLines(existing),
    files: plan.files,
  });

  if (!facts.isOk) {
    return fail(facts.reason);
  }

  const read = await readRecordFiles({
    client,
    paths: listTitledPaths({ ...plan, ...facts.value, existing }).slice(
      0,
      MAX_TITLE_READS
    ),
    ref: commitId,
  });
  const [failed] = read.failed;

  if (failed !== undefined) {
    return fail(`${failed.path} ${failed.reason}`);
  }

  const action = planSignOffComment({
    ...plan,
    ...facts.value,
    commitId,
    existing,
    pullUrl,
    titles: readTitles(read.files),
  });
  const status = planSignOffStatus({ ...plan, ...facts.value, existing });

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

/**
 * Read each record's `title` from its file, leaving out one whose text or
 * frontmatter can't be read, or that has no title, a null or empty one
 * included.
 */
function readTitles(files: ReadonlyMap<string, RepoFile>): Map<string, string> {
  const titles = new Map<string, string>();

  for (const [path, file] of files) {
    const text = readRepoText(file);
    const title = text.isOk
      ? readRecordSummary({ text: text.value, verifiedBy: NO_SIGNER })?.title
      : undefined;

    if (title !== undefined) {
      titles.set(path, title);
    }
  }

  return titles;
}
