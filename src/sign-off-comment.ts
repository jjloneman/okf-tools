/*
 * The pure part of `okf review-comments --sign-off-comment`: one comment on
 * the pull request's conversation listing its draft records and how to sign
 * them off, found again by a hidden marker and edited in place.
 *
 * - It sums up the review threads, which stay: a record counts as needing a
 *   sign-off only when `okf sign-off` would sign it, by `isOpenDraft` and
 *   the blob at the head, so the comment never offers what a command
 *   refuses.
 *
 * - It's created only once a draft in the diff is reported, and kept once
 *   every record is settled, saying when, so the pull request keeps the
 *   trace.
 */
import type { DateTime } from "luxon";

import { createHash } from "node:crypto";

import type { CheckFinding } from "./check-engine.ts";
import type { PullComment } from "./github-comments.ts";
import type { ChangedFiles } from "./github-files.ts";

import {
  BOT_LOGINS,
  type ReviewAction,
  type ReviewThread,
} from "./review-plan.ts";
import { formatOwnText } from "./review-wording.ts";
import { isOpenDraft } from "./sign-off-plan.ts";

/** Where a record stands, as the comment lists it. */
export type RecordState = {
  /**
   * Whether the record was signed off before and changed since, for a
   * record that needs a sign-off.
   *
   * @example true
   */
  isChanged: boolean;

  /** The record, from the repo root. @example "docs/decisions/a.md" */
  path: string;

  /**
   * Where it stands: it needs a sign-off a comment can make, it was left
   * as a draft by resolving its thread, it can't be signed off from the
   * conversation, it's no longer a draft, or it's no longer in the pull
   * request.
   *
   * @example "sign-off"
   */
  state: "draft" | "elsewhere" | "removed" | "settled" | "sign-off";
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
    };

/** The code of the finding a draft's review thread is for. */
const DRAFT_CODE = "T001";

/** How the comment writes the time it saw every record settled. */
const TIME_FORMAT = "LLLL d, yyyy, HH:mm 'UTC'";

/** Joins the signers' logins, as "a, b, and c". */
const LIST_FORMAT = new Intl.ListFormat("en-US", { type: "conjunction" });

/** The hidden line that ends the comment, by which a later run finds it. */
const MARKER = "<!-- okf-check: sign-off-comment -->";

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

/** The blob a resolved thread's marker names. */
const RESOLVED_BLOB = "0";

/** The ID a thread this run posted stands under, before GitHub reads it. */
const POSTED_ID = "posted";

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
 * List where each record stands, one row per record, sorted by path: each
 * reported draft, and each record a draft thread was ever started on.
 *
 * - A reported draft needs a sign-off when it has an open thread
 *   `okf sign-off` trusts, naming its blob at the head; it was left as a
 *   draft when that thread is resolved; anything else, such as a draft
 *   outside the diff, can't be signed off from the conversation.
 *
 * - A record that's no longer reported is settled while the pull request
 *   still changes it, and removed once it doesn't, or deletes it.
 */
export function listRecordStates(params: {
  /** The drafts `okf check` reported. @example `[{ code: "T001", … }]` */
  drafts: readonly CheckFinding[];

  /**
   * The files the pull request changes, with their blobs.
   *
   * @example `{ blobs: new Map([["docs/a.md", "3b18e51…"]]), removed: … }`
   */
  files: ChangedFiles;

  /**
   * The draft threads, as they stand after the run's own edits.
   *
   * @example `[{ blob: "3b18e51…", code: "T001", … }]`
   */
  threads: readonly ReviewThread[];
}): RecordState[] {
  const { drafts, files, threads } = params;
  const reported = new Map(drafts.map((finding) => [finding.path, finding]));
  const own = threads.filter(({ code }) => code === DRAFT_CODE);
  const paths = new Set([...reported.keys(), ...own.map(({ path }) => path)]);

  return [...paths].sort().map((path) => {
    const finding = reported.get(path);
    const blob = files.blobs.get(path);
    const current = own.filter(
      (thread) => thread.path === path && thread.blob === blob
    );
    const isChanged = finding?.draft !== undefined;

    if (finding === undefined) {
      return {
        isChanged,
        path,
        state:
          blob === undefined || files.removed.has(path) ? "removed" : "settled",
      };
    }

    if (current.some((thread) => isOpenDraft(thread))) {
      return { isChanged, path, state: "sign-off" };
    }

    return {
      isChanged,
      path,
      state: current.some(({ isResolved }) => isResolved)
        ? "draft"
        : "elsewhere",
    };
  });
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
 */
export function planSignOffComment(params: {
  /** The head commit the run checked. @example "e8da3644c0b1" */
  commitId: string;

  /** The drafts `okf check` reported. @example `[{ code: "T001", … }]` */
  drafts: readonly CheckFinding[];

  /**
   * The comment an earlier run posted, if any.
   *
   * @example `{ body: "…", id: 7, login: "github-actions[bot]" }`
   */
  existing: PullComment | undefined;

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
  const { drafts, existing, files, threads } = params;

  if (
    existing === undefined &&
    !drafts.some(({ path }) => files.blobs.has(path))
  ) {
    return { kind: "none" };
  }

  const body = wordSignOffComment({
    ...params,
    files: files.blobs,
    isBlocked: drafts.some(({ severity }) => severity === "error"),
    states: listRecordStates({ drafts, files, threads }),
  });

  if (existing === undefined) {
    return { body, kind: "create" };
  }

  return existing.body.replace(CHECKED_AT, "") === body.replace(CHECKED_AT, "")
    ? { kind: "none" }
    : { body, commentId: existing.id, kind: "update" };
}

/**
 * The draft threads as they stand once the run's own actions are done,
 * without reading them back, which could miss a thread GitHub hasn't
 * caught up on.
 *
 * - A posted thread is open, trusted, at its blob; an edited one moves to
 *   its blob and is the bot's own again; a resolved one names no blob.
 */
export function settleThreads(params: {
  /** The actions GitHub took. @example `[{ kind: "create", … }]` */
  actions: readonly ReviewAction[];

  /** The threads before the run. @example `[{ blob: "3b18e51…", … }]` */
  threads: readonly ReviewThread[];
}): ReviewThread[] {
  const { actions, threads } = params;
  const settled = threads.map((thread) => {
    for (const action of actions) {
      if (action.kind === "resolve" && action.threadId === thread.id) {
        return { ...thread, blob: RESOLVED_BLOB, isResolved: true };
      }

      if (action.kind === "update" && action.commentId === thread.commentId) {
        return {
          ...thread,
          blob: action.blob,
          commentBody: action.body,
          commit: action.commit,
          editor: undefined,
        };
      }
    }

    return thread;
  });
  const posted = actions.flatMap((action) =>
    action.kind === "create"
      ? [
          {
            blob: action.blob,
            changedAt: undefined,
            code: action.finding.code,
            commentBody: action.body,
            commentId: 0,
            commit: action.commit,
            editor: undefined,
            id: `${POSTED_ID}:${action.finding.path}`,
            isResolved: false,
            path: action.finding.path,
            threadPath: action.finding.path,
          },
        ]
      : []
  );

  return [...settled, ...posted];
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
 * to sign off when a record needs it, and the marker.
 *
 * - Rows past what GitHub takes are left out, and counted.
 */
function wordSignOffComment(params: {
  /** The head commit the run checked. @example "e8da3644c0b1" */
  commitId: string;

  /** Each changed file's blob. @example `new Map([["docs/a.md", "3b1…"]])` */
  files: ReadonlyMap<string, string>;

  /** Whether the repo blocks drafts. @example false */
  isBlocked: boolean;

  /** When the run checked, in UTC. @example `DateTime.utc()` */
  now: DateTime;

  /** The pull request's page. @example "https://github.com/o/r/pull/1" */
  pullUrl: string;

  /** The logins in `okf.signers`. @example ["jjloneman"] */
  signers: readonly string[];

  /** Each record's state. @example `[{ path: "docs/a.md", … }]` */
  states: readonly RecordState[];
}): string {
  const { commitId, isBlocked, now, pullUrl, signers, states } = params;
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
  const rows = states.map((record) =>
    wordRow({ files: params.files, isBlocked, pullUrl, record })
  );
  const compose = (kept: readonly string[]): string => {
    const left = rows.length - kept.length;
    const more =
      left === 0 ? [] : [`- …and ${String(left)} more, left out for length.`];

    return [
      "## 📝 Draft records",
      "",
      summary,
      "",
      ...kept,
      ...more,
      ...steps,
      "",
      MARKER,
    ].join("\n");
  };

  // Room for the rows beside the rest, its count of rows left out as long
  // as it can be; each row adds its line break.
  const room = MAX_BODY_LENGTH - compose([]).length;
  const kept: string[] = [];
  let used = 0;

  for (const row of rows) {
    used += row.length + 1;

    if (used > room) {
      break;
    }

    kept.push(row);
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
