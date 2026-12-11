/*
 * The pure part of `okf review-comments --sign-off-comment`: one comment on
 * the pull request's conversation listing its draft records and how to sign
 * them off, found again by a hidden marker and edited in place.
 *
 * - It sums up the review threads, which stay, by where `sign-off-states.ts`
 *   says each record stands.
 *
 * - It's created only once a draft in the diff is reported, and kept once
 *   every record is settled, saying when, so the pull request keeps the
 *   trace.
 *
 * - Each record ready to sign off gets a hidden line, which `okf sign-off`
 *   checks it against (see `sign-off-lines.ts`), written with its row, so
 *   a row and its line are kept or cut together.
 *
 * - Every other draft in the diff gets a listed line, which no sign-off
 *   reads, so its commit outlives a resolved thread.
 *
 * - A comment someone else edited can never be trusted again, since GitHub
 *   keeps the edit, so it's replaced by a new one, which keeps the commits
 *   of the newest text the bot alone wrote.
 */
import type { DateTime } from "luxon";

import { createHash } from "node:crypto";

import type { CheckFinding } from "./check-engine.ts";
import type { PullComment } from "./github-comments.ts";
import type { ChangedFiles } from "./github-files.ts";

import { BOT_LOGINS, type ReviewThread } from "./review-plan.ts";
import { formatOwnText } from "./review-wording.ts";
import {
  type CommentHistory,
  type DraftLine,
  findTrustedBody,
  formatDraftLine,
  formatHeadLine,
  formatListedLine,
  isTrustedHistory,
  readListedLines,
} from "./sign-off-lines.ts";
import { listRecordStates, type RecordState } from "./sign-off-states.ts";

/** The comment an earlier run posted, as GitHub keeps it. */
export type ExistingComment = {
  /** Its text and edit history. @example `{ body: "…", revisions: [] }` */
  history: CommentHistory;

  /** Its REST ID. @example 2_400_000_001 */
  id: number;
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

      /** Post the comment, the first time a draft is reported. @example "create" */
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

/** How the comment writes the time it saw every record settled. */
const TIME_FORMAT = "LLLL d, yyyy, HH:mm 'UTC'";

/** Joins the signers' logins, as "a, b, and c". */
const LIST_FORMAT = new Intl.ListFormat("en-US", { type: "conjunction" });

/** The hidden line that ends the comment, by which a later run finds it. */
export const MARKER = "<!-- okf-check: sign-off-comment -->";

/**
 * The most a comment's text holds before rows are left out, under GitHub's
 * cap of 65,536 characters, with room for the lines around the rows.
 */
const MAX_BODY_LENGTH = 60_000;

/**
 * When the summary that says nothing is waiting was checked, which a run
 * leaves out when it compares the comment with its own; no row matches.
 */
const CHECKED_AT =
  /(?<=^✅ \*\*Nothing is waiting for a sign-off\*\* at \S+), checked [^\n]*$/mu;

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
 *   the newest text the bot alone wrote, never a line someone else wrote.
 */
export function planSignOffComment(params: {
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
   * The draft threads, as they stand after the run's own edits.
   *
   * @example `[{ blob: "3b18e51…", code: "T001", … }]`
   */
  threads: readonly ReviewThread[];
}): SignOffCommentAction {
  const { commitId, drafts, existing, files, threads } = params;

  if (
    existing === undefined &&
    !drafts.some(({ path }) => files.blobs.has(path))
  ) {
    return { kind: "none" };
  }

  const isTrusted =
    existing === undefined || isTrustedHistory(existing.history);
  const earlier = readListedLines(
    existing === undefined ? undefined : findTrustedBody(existing.history)
  );
  const body = wordSignOffComment({
    ...params,
    files: files.blobs,
    isBlocked: drafts.some(({ severity }) => severity === "error"),
    lineFor: ({ blob, path }) => {
      const line = earlier.get(path);

      return {
        blob,
        commit: line?.blob === blob ? line.commit : commitId,
        path,
      };
    },
    states: listRecordStates({ drafts, files, threads }),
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

/** Link a record to its file in the pull request's diff, when it's there. */
function linkRecord(params: {
  /** Each changed file's blob. @example `new Map([["docs/a.md", "3b1…"]])` */
  files: ReadonlyMap<string, string>;

  /** The record. @example "docs/a.md" */
  path: string;

  /** The pull request's page. @example "https://github.com/o/r/pull/1" */
  pullUrl: string;
}): string {
  const { files, path, pullUrl } = params;
  const code = formatOwnText(path);

  // GitHub anchors each file of a pull request's diff by its path's SHA-256.
  const hash = createHash("sha256").update(path).digest("hex");

  return files.has(path) ? `[${code}](${pullUrl}/files#diff-${hash})` : code;
}

/**
 * The blob a record's hidden line names: a ready record's, a draft's in
 * the diff, or none for a record that's no longer a draft, or outside it.
 */
function readLineBlob(params: {
  /** Each changed file's blob. @example `new Map([["docs/a.md", "3b1…"]])` */
  files: ReadonlyMap<string, string>;

  /** The record's state. @example `{ path: "docs/a.md", state: "draft", … }` */
  record: RecordState;
}): string | undefined {
  const { files, record } = params;

  if (record.state === "sign-off") {
    return record.blob;
  }

  return record.state === "draft" || record.state === "elsewhere"
    ? files.get(record.path)
    : undefined;
}

/** Word one record's row: its path, then where it stands. */
function wordRow(params: {
  /** Each changed file's blob. @example `new Map([["docs/a.md", "3b1…"]])` */
  files: ReadonlyMap<string, string>;

  /** Whether the repo blocks drafts. @example false */
  isBlocked: boolean;

  /** The pull request's page. @example "https://github.com/o/r/pull/1" */
  pullUrl: string;

  /** The record's state. @example `{ path: "docs/a.md", state: "sign-off", … }` */
  record: RecordState;
}): string {
  const { files, isBlocked, pullUrl, record } = params;
  const blocked = isBlocked
    ? " This repo blocks drafts, so it can't merge until it's signed off."
    : "";
  const states: Record<RecordState["state"], string> = {
    draft: `left as a draft: its review comment is resolved. To sign it off from here, unresolve that comment first.${blocked}`,
    elsewhere:
      "can't be signed off from this conversation, since it has no current review comment here: run `okf verify` in a terminal and push.",
    removed: "no longer in this pull request.",
    settled: "✅ no longer a draft.",
    "sign-off": record.isChanged
      ? "needs a new sign-off: it changed after its last one."
      : "needs a sign-off.",
  };

  return `- ${linkRecord({ files, path: record.path, pullUrl })} · ${states[record.state]}`;
}

/**
 * Word the comment: a heading, where things stand, a row per record, how
 * to sign off when a record needs it, the hidden lines, and the marker.
 *
 * - Records past what GitHub takes are left out, row and line together,
 *   and counted, so no line names a record the comment doesn't list.
 */
function wordSignOffComment(params: {
  /** The head commit the run checked. @example "e8da3644c0b1" */
  commitId: string;

  /** Each changed file's blob. @example `new Map([["docs/a.md", "3b1…"]])` */
  files: ReadonlyMap<string, string>;

  /** Whether the repo blocks drafts. @example false */
  isBlocked: boolean;

  /**
   * The line for a draft in the diff, at its blob: an `okf-draft` line for
   * one ready to sign off, and an `okf-listed` one otherwise.
   *
   * @example `({ blob, path }) => ({ blob, commit: "e8da…", path })`
   */
  lineFor: (record: Omit<DraftLine, "commit">) => DraftLine;

  /** When the run checked, in UTC. @example `DateTime.utc()` */
  now: DateTime;

  /** The pull request's page. @example "https://github.com/o/r/pull/1" */
  pullUrl: string;

  /** The logins in `okf.signers`. @example ["jjloneman"] */
  signers: readonly string[];

  /** Each record's state. @example `[{ path: "docs/a.md", … }]` */
  states: readonly RecordState[];
}): string {
  const { commitId, isBlocked, lineFor, now, pullUrl, signers, states } =
    params;
  const count = (state: RecordState["state"]): number =>
    states.filter((record) => record.state === state).length;
  const signable = count("sign-off");
  const waiting = signable + count("draft") + count("elsewhere");
  const at = `[\`${commitId.slice(0, 7)}\`](${pullUrl}/commits/${commitId})`;
  const time = now.toUTC().setLocale("en-US").toFormat(TIME_FORMAT);
  const summary =
    waiting === 0
      ? `✅ **Nothing is waiting for a sign-off** at ${at}, checked ${time}.`
      : `**${String(waiting)} draft ${waiting === 1 ? "record" : "records"}**, ${String(signable)} ready to sign off here, as of ${at}.`;
  const steps =
    signable === 0 ? [] : ["", ...wordSignOffSteps({ isBlocked, signers })];
  const records = states.map((record) => {
    const { path, state } = record;
    const blob = readLineBlob({ files: params.files, record });
    const format = state === "sign-off" ? formatDraftLine : formatListedLine;

    return {
      line: blob === undefined ? undefined : format(lineFor({ blob, path })),
      row: wordRow({ files: params.files, isBlocked, pullUrl, record }),
    };
  });
  const compose = (kept: typeof records): string => {
    const left = records.length - kept.length;
    const more =
      left === 0 ? [] : [`- …and ${String(left)} more, left out for length.`];

    return [
      "## 📝 Draft records",
      "",
      summary,
      "",
      ...kept.map(({ row }) => row),
      ...more,
      ...steps,
      "",
      ...kept.flatMap(({ line }) => line ?? []),
      formatHeadLine(commitId),
      MARKER,
    ].join("\n");
  };

  // Room for the records beside the rest, its count of those left out as
  // long as it can be; each row and line adds its line break.
  const room = MAX_BODY_LENGTH - compose([]).length;
  const kept: typeof records = [];
  let used = 0;

  for (const record of records) {
    used +=
      record.row.length +
      1 +
      (record.line === undefined ? 0 : record.line.length + 1);

    if (used > room) {
      break;
    }

    kept.push(record);
  }

  return compose(kept);
}

/** Word the steps that sign the listed records off, or leave them drafts. */
function wordSignOffSteps(params: {
  /** Whether the repo blocks drafts. @example false */
  isBlocked: boolean;

  /** The logins in `okf.signers`. @example ["jjloneman"] */
  signers: readonly string[];
}): string[] {
  const { isBlocked, signers } = params;
  const blocked = isBlocked
    ? [
        "",
        "This repo blocks drafts with `okf.drafts: block`, so these records can't merge as drafts.",
      ]
    : [];

  if (signers.length === 0) {
    return [
      "**To sign off,** run `okf verify` in a terminal and push. The next CI run updates this comment.",
      ...blocked,
    ];
  }

  const logins = LIST_FORMAT.format(
    signers.map((login) => formatOwnText(login))
  );

  // A blocked draft can't merge as a draft, so it gets no way to leave one.
  const leaveDraft = isBlocked
    ? []
    : [
        "",
        "**To leave them as drafts instead,** post this as a new comment on this conversation, with why on the lines after it if it helps. Each review comment gives its record's own `/okf leave-draft` line.",
        "",
        "```text",
        "/okf leave-draft all",
        "```",
      ];
  const update = isBlocked
    ? "The next CI run updates this comment."
    : "The next CI run, on the next push, updates this comment, so a record left with `/okf leave-draft` shows here then.";

  return [
    "**To sign off,** post one of these as a new comment on this conversation, with nothing before it. A reply in a review thread doesn't sign anything off.",
    "",
    "- **Every record that needs a sign-off:**",
    "",
    "  ```text",
    "  /okf verify all",
    "  ```",
    "",
    "- **One record:** the `/okf verify` line its review comment gives, when it gives one.",
    "- **From a terminal:** run `okf verify` and push.",
    ...leaveDraft,
    "",
    `**Who can:** ${logins}, with write access to this repo.`,
    "",
    update,
    ...blocked,
  ];
}
