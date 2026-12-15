/*
 * The pure part of `okf review-comments`: one comment on the pull request's
 * conversation listing its draft records and how to verify them, found
 * again by a hidden marker and edited in place.
 *
 * - It lists each draft by where `sign-off-states.ts` says it stands, with
 *   why it needs verifying again folded under its row.
 *
 * - It's created only once a draft in the diff is reported, and kept once
 *   every record is settled, saying when, so the pull request keeps the
 *   trace.
 *
 * - Each record ready to sign off gets a hidden line, which `okf sign-off`
 *   checks it against (see `sign-off-lines.ts`), written with its row, so
 *   a row and its line are kept or cut together.
 *
 * - Every other record it lists gets a listed line, which no sign-off
 *   reads, so a later run still knows its commit and keeps its row.
 *
 * - A comment someone else edited, but to toggle its checkbox, can never be
 *   trusted again, since GitHub keeps the edit, so it's replaced by a new
 *   one, which keeps the commits of the newest text the bot alone wrote.
 *
 * - The `⏳ OKF drafts` status is planned from the same record states as the
 *   comment, so the two never disagree on what waits; `sign-off-comment-
 *   text.ts` words the comment.
 */

import type { DateTime } from "luxon";

import type { CheckFinding } from "./check-report.ts";
import type { PullComment } from "./github-comments.ts";
import type { ChangedFiles } from "./github-files.ts";

import {
  countStatesWaiting,
  type DraftsStatus,
  planDraftsStatus,
} from "./drafts-status.ts";
import { MARKER, wordSignOffComment } from "./sign-off-comment-text.ts";
import {
  BOT_LOGINS,
  type CommentHistory,
  findTrustedBody,
  isTrustedHistory,
} from "./sign-off-history.ts";
import { type DraftLine, readListedLines } from "./sign-off-lines.ts";
import { listRecordStates, type RecordState } from "./sign-off-states.ts";

/** The comment an earlier run posted, as GitHub keeps it. */
export type ExistingComment = {
  /** Its text and edit history. @example `{ body: "…", revisions: [] }` */
  history: CommentHistory;

  /** Its REST ID. @example 2_400_000_001 */
  id: number;
};

/**
 * What a run read at the head beside the diff, for the records `T007` names
 * and the lines whose commits may move; each is absent when nothing was
 * read.
 */
export type HeadFacts = {
  /**
   * Each signed-off record's blob at the head that the pull request doesn't
   * change, read so it can be listed to sign off again.
   *
   * @example `new Map([["docs/b.md", "5c2d…"]])`
   */
  headBlobs?: ReadonlyMap<string, string>;

  /**
   * The records whose lines move to the head: a file they cite changed
   * since the commit their line names, or GitHub no longer has it.
   *
   * @example new Set(["docs/a.md"])
   */
  movedPaths?: ReadonlySet<string>;
};

/** What a run does with the comment: post it, edit it, or leave it. */
export type SignOffCommentAction =
  | {
      /** Leave the comment as it is, or post none. @example "none" */
      kind: "none";
    }
  | {
      /** The comment's text. @example "## 📝 Draft records…" */
      body: string;

      /**
       * Post the comment, the first time a draft is reported.
       *
       * @example "create"
       */
      kind: "create";
    }
  | {
      /** The comment's text. @example "## 📝 Draft records…" */
      body: string;

      /** The comment to edit. @example 2_400_000_001 */
      commentId: number;

      /** Edit the comment an earlier run posted. @example "update" */
      kind: "update";
    }
  | {
      /** The new comment's text. @example "## 📝 Draft records…" */
      body: string;

      /** The comment someone else edited. @example 2_400_000_001 */
      commentId: number;

      /**
       * Post a new comment, and edit the one someone else edited to drop its
       * marker and say it was replaced.
       *
       * @example "replace"
       */
      kind: "replace";

      /** The old comment's new text. @example "~~Draft records~~ …" */
      oldBody: string;
    };

/**
 * When the summary that says nothing is waiting was checked, which a run
 * leaves out when it compares the comment with its own; no row matches.
 */
const CHECKED_AT =
  /(?<=^✅ \*\*Nothing to verify\*\* at \S+), checked [^\n]*$/mu;

/** What a comment someone else edited says once a new one replaces it. */
const REPLACED_BODY =
  "**Replaced:** someone other than the OKF check edited this sign-off comment, so it can't be trusted, and a new one below lists the draft records.";

/**
 * Find the comment an earlier run posted: the newest one a workflow's token
 * made that ends in the marker, so no one else's comment can stand in.
 */
export function findSignOffComment(
  comments: readonly PullComment[]
): PullComment | undefined {
  return comments
    .filter(
      ({ body, login }) =>
        login !== undefined &&
        BOT_LOGINS.has(login) &&
        body.trimEnd().endsWith(MARKER)
    )
    .reduce<PullComment | undefined>(
      (newest, comment) =>
        newest === undefined || comment.id > newest.id ? comment : newest,
      undefined
    );
}

/**
 * List the records whose rows can name a title: each one the comment will
 * list that the diff holds, and so links, sorted by path.
 */
export function listTitledPaths(
  params: {
    /** The drafts `okf check` reported. @example `[{ code: "T001", … }]` */
    drafts: readonly CheckFinding[];

    /** The comment an earlier run posted, if any. @example `{ id: 7, … }` */
    existing: ExistingComment | undefined;

    /**
     * The files the pull request changes.
     *
     * @example `{ blobs: …, removed: … }`
     */
    files: ChangedFiles;
  } & HeadFacts
): string[] {
  const { files } = params;

  return readCommentStates(params)
    .states.filter(
      ({ path, state }) => state !== "removed" && files.blobs.has(path)
    )
    .map(({ path }) => path);
}

/**
 * Plan what a run does with the comment: post it once a draft in the diff
 * is reported, edit it when its text changed, and otherwise leave it.
 *
 * - A draft the pull request doesn't change, such as a record in scope for
 *   citing a changed file, posts no comment on its own.
 *
 * - A comment that differs only in when every record was seen settled is
 *   left, so the time stays the first run's that saw it.
 *
 * - A record's line keeps the commit an earlier line of either kind names
 *   while its blob is the same, so the commit moves only with the record's
 *   text.
 *
 * - A comment someone else edited is replaced, keeping only the commits of
 *   the newest text the bot alone wrote, never a line someone else wrote,
 *   and no `left` at all, so a record goes back to waiting, never to signed.
 */
export function planSignOffComment(
  params: {
    /** The head commit the run checked. @example "e8da3644c0b1" */
    commitId: string;

    /** The drafts `okf check` reported. @example `[{ code: "T001", … }]` */
    drafts: readonly CheckFinding[];

    /**
     * The comment an earlier run posted, if any.
     *
     * @example `{ history: { body: "…", … }, id: 7 }`
     */
    existing: ExistingComment | undefined;

    /**
     * The files the pull request changes, with their blobs.
     *
     * @example `{ blobs: new Map([["docs/a.md", "3b18e51…"]]), removed: … }`
     */
    files: ChangedFiles;

    /**
     * Whether to offer the checkbox that signs off every ready record.
     *
     * @example true
     */
    hasCheckbox: boolean;

    /** When the run checked, in UTC. @example `DateTime.utc()` */
    now: DateTime;

    /**
     * The pull request's page, which the comment's links go into.
     *
     * @example "https://github.com/jjloneman/okf-tools/pull/162"
     */
    pullUrl: string;

    /**
     * The logins in the default branch's `okf.signers`, or none when it names
     * none or can't be read, which gives the terminal step alone.
     *
     * @example ["jjloneman"]
     */
    signers: readonly string[];

    /**
     * Each record's `title` at the head, by path, for the paths
     * `listTitledPaths` gives that have one.
     *
     * @example `new Map([["docs/a.md", "How rows are worded"]])`
     */
    titles: ReadonlyMap<string, string>;
  } & HeadFacts
): SignOffCommentAction {
  const { commitId, existing, files } = params;
  const moved = params.movedPaths ?? new Set<string>();
  const { earlier, isBlocked, isTrusted, states } = readCommentStates(params);

  // A draft or a renewal the pull request can sign posts the first comment.
  if (
    existing === undefined &&
    !states.some(({ state }) => state === "sign-off" || state === "renew")
  ) {
    return { kind: "none" };
  }

  const body = wordSignOffComment({
    ...params,
    files: files.blobs,
    isBlocked,
    lineFor: ({ blob, isRenewal, left, path }) => {
      const line = earlier.get(path);

      return {
        blob,
        commit:
          line?.blob === blob && !moved.has(path) ? line.commit : commitId,
        ...(isBlocked ? { isBlocked } : {}),
        ...(isRenewal === true ? { isRenewal } : {}),
        ...(left === undefined ? {} : { left }),
        path,
      };
    },
    states,
  });

  if (existing === undefined) {
    return { body, kind: "create" };
  }

  if (!isTrusted) {
    return {
      body,
      commentId: existing.id,
      kind: "replace",
      oldBody: REPLACED_BODY,
    };
  }

  return existing.history.body.replace(CHECKED_AT, "") ===
    body.replace(CHECKED_AT, "")
    ? { kind: "none" }
    : { body, commentId: existing.id, kind: "update" };
}

/**
 * Plan the `⏳ OKF drafts` status from the same record states the comment is
 * written from, so it counts what the comment says waits.
 */
export function planSignOffStatus(
  params: {
    /** The drafts `okf check` reported. @example `[{ code: "T001", … }]` */
    drafts: readonly CheckFinding[];

    /**
     * The comment an earlier run posted, if any.
     *
     * @example `{ history: { body: "…", … }, id: 7 }`
     */
    existing: ExistingComment | undefined;

    /**
     * The files the pull request changes, with their blobs.
     *
     * @example `{ blobs: new Map([["docs/a.md", "3b18e51…"]]), removed: … }`
     */
    files: ChangedFiles;
  } & HeadFacts
): DraftsStatus {
  const { isBlocked, states } = readCommentStates(params);

  return planDraftsStatus({
    isBlocked,
    waiting: countStatesWaiting({ isBlocked, states }),
  });
}

/**
 * Read the lines of the newest text the bot alone wrote in the earlier
 * comment, whose commits carry over, by path; none with no comment.
 */
export function readEarlierLines(
  existing: ExistingComment | undefined
): ReadonlyMap<string, DraftLine> {
  return readListedLines(
    existing === undefined ? undefined : findTrustedBody(existing.history)
  );
}

/**
 * The lines of a comment someone else edited, without any `left`, so its
 * records keep their rows but go back to waiting, never to signed.
 */
function dropLeft(
  lines: ReadonlyMap<string, DraftLine>
): ReadonlyMap<string, DraftLine> {
  return new Map(
    [...lines].map(([path, { left: _left, ...line }]) => [path, line])
  );
}

/**
 * Read where each record stands, for the comment and the status alike: the
 * earlier lines whose commits carry over, whether the comment is trusted,
 * and the states, which count a `left` line only from a trusted comment.
 */
function readCommentStates(
  params: {
    /** The drafts `okf check` reported. @example `[{ code: "T001", … }]` */
    drafts: readonly CheckFinding[];

    /** The comment an earlier run posted, if any. @example `{ id: 7, … }` */
    existing: ExistingComment | undefined;

    /**
     * The files the pull request changes.
     *
     * @example `{ blobs: …, removed: … }`
     */
    files: ChangedFiles;
  } & HeadFacts
): {
  /** Each earlier line, by path, for its commit. @example `new Map()` */
  earlier: ReadonlyMap<string, DraftLine>;

  /** Whether the repo blocks drafts. @example false */
  isBlocked: boolean;

  /** Whether no one but the bot ever wrote the comment. @example true */
  isTrusted: boolean;

  /** Where each record stands. @example `[{ path: "docs/a.md", … }]` */
  states: RecordState[];
} {
  const { drafts, existing, files } = params;
  const isTrusted =
    existing === undefined || isTrustedHistory(existing.history);
  const earlier = readEarlierLines(existing);

  // Only a draft's `T001` says whether the repo blocks drafts.
  const isBlocked = drafts.some(
    ({ code, severity }) => code === "T001" && severity === "error"
  );

  return {
    earlier,
    isBlocked,
    isTrusted,
    states: listRecordStates({
      drafts,
      files,
      ...(params.headBlobs === undefined
        ? {}
        : { headBlobs: params.headBlobs }),
      isBlocked,
      lines: isTrusted ? earlier : dropLeft(earlier),
    }),
  };
}
