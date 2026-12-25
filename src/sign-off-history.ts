/*
 * The sign-off comment's edit history and what it shows of the lines: whether
 * only the bot ever wrote the comment, and when each line was first shown.
 *
 * - A line is trusted only while no one but the bot ever wrote the comment,
 *   by its whole edit history, so a line someone forged can't pass even
 *   after a later bot edit.
 *
 * - The one edit anyone else may make is to toggle the checkbox, or a box
 *   of the dashboard's rows, or save the text unchanged, since none can
 *   change a hidden line; who ticked it is checked where the tick asks for a
 *   sign-off, not here.
 *
 * - When a line was shown is read from GitHub's own times: the start of the
 *   newest unbroken run of revisions that hold it, so a line that left the
 *   comment and came back counts from its return.
 *
 * - A line's tokens after its commit, `blocked` and `left <login> <id>`,
 *   don't change which record or text it names, so a line counts as shown
 *   from when its path, blob and commit were; when it was left counts from
 *   when its `left` token was.
 */

import { DateTime } from "luxon";

import type { Outcome } from "./outcome.ts";

import { isBoxToggle } from "./dashboard-box.ts";
import { isCheckboxTick, isCheckboxToggle } from "./sign-off-checkbox.ts";
import {
  type DraftLine,
  type DraftLines,
  readDraftLines,
  scanLines,
} from "./sign-off-lines.ts";

/** The sign-off comment as GitHub keeps it: its text and every revision. */
export type CommentHistory = {
  /**
   * Who posted it, or `undefined` for a deleted account.
   *
   * @example "github-actions"
   */
  author: string | undefined;

  /** Its text now. @example "## 📝 Draft records…" */
  body: string;

  /**
   * When it was posted, in ISO 8601, or `undefined` when GitHub didn't say.
   *
   * @example "2026-12-10T22:30:05Z"
   */
  createdAt: string | undefined;

  /**
   * Its revisions, newest first, the oldest being the text first posted;
   * none while it was never edited.
   *
   * @example `[{ body: "…", editedAt: "2026-12-10T22:33:51Z", … }]`
   */
  revisions: readonly CommentRevision[];
};

/** One revision of a comment, as GitHub's edit history lists it. */
export type CommentRevision = {
  /**
   * The comment's whole text at this revision, or `undefined` when GitHub
   * sent none, as for a deleted revision.
   *
   * @example "## 📝 Draft records…"
   */
  body: string | undefined;

  /**
   * When this revision was made, in ISO 8601, or `undefined` when GitHub
   * didn't say.
   *
   * @example "2026-12-10T22:33:51Z"
   */
  editedAt: string | undefined;

  /**
   * Who made it, or `undefined` when GitHub didn't say.
   *
   * @example "github-actions"
   */
  editor: string | undefined;

  /**
   * Whether GitHub says a person made it, not an app, whose login it gives
   * without `[bot]`; absent when it doesn't say so.
   *
   * @example true
   */
  isPerson?: boolean;
};

/** A record's line, with when the comment first showed it unbroken. */
export type DraftAnchor = {
  /**
   * When the comment first showed the line's `left` token, in this run of
   * revisions, in ISO 8601, or `undefined` when it has none or GitHub
   * didn't say.
   *
   * @example "2026-12-10T22:40:12Z"
   */
  leftAt: string | undefined;

  /**
   * When the comment first showed the line, in this run of revisions, in
   * ISO 8601, or `undefined` when GitHub didn't say.
   *
   * @example "2026-12-10T22:30:05Z"
   */
  shownAt: string | undefined;
} & DraftLine;

/**
 * Reads the lines ready to sign off that one revision holds, by path, and
 * keeps them, so a revision is scanned once however many records ask.
 */
type LineScanner = (
  revision: TrustedRevision
) => ReadonlyMap<string, DraftLine>;

/** A comment no one but the bot ever wrote, each revision's text there. */
type TrustedHistory = {
  /**
   * Its revisions, newest first, each with its text.
   *
   * @example `[{ body: "…", editedAt: "2026-12-10T22:33:51Z", … }]`
   */
  revisions: readonly TrustedRevision[];
} & CommentHistory;

/** A revision of a trusted comment, whose text GitHub sent. */
type TrustedRevision = {
  /** The comment's whole text at this revision. @example "## 📝 Draft…" */
  body: string;
} & CommentRevision;

/** The logins a comment made with a workflow's `GITHUB_TOKEN` shows. */
export const BOT_LOGINS: ReadonlySet<string> = new Set([
  "github-actions",
  "github-actions[bot]",
]);

/** Why a comment someone else wrote in can't be trusted, as a sentence. */
export const EDITED_COMMENT =
  "The sign-off comment on this pull request was edited by someone other than the OKF check, so it can't be trusted; push a commit or re-run the OKF check, which replaces it, then ask again.";

/**
 * When a person ticked the comment's checkbox, by the revision they made at
 * the time the edit's event names, which ticks it from the revision before
 * and changes nothing else, or `undefined` when the history holds no such
 * revision, as for an untick, someone else's edit, or a history that
 * hasn't caught up with the event.
 */
export function findTick(params: {
  /** The comment, with its revisions. @example `{ body: "…", … }` */
  comment: CommentHistory;

  /**
   * When the edit's event says the comment was edited, in ISO 8601.
   *
   * @example "2026-12-11T03:05:47Z"
   */
  editedAt: string;

  /** Who the event says edited it. @example "jjloneman" */
  login: string;
}): string | undefined {
  const { comment, editedAt, login } = params;
  const { revisions } = comment;
  const at = DateTime.fromISO(editedAt);

  // Logins match whatever their case, as GitHub's do.
  const isTick = (revision: CommentRevision, index: number): boolean => {
    const before = revisions[index + 1]?.body;

    return (
      revision.editor?.toLowerCase() === login.toLowerCase() &&
      DateTime.fromISO(revision.editedAt ?? "").equals(at) &&
      revision.body !== undefined &&
      before !== undefined &&
      isCheckboxTick({ after: revision.body, before })
    );
  };

  return revisions.find(isTick)?.editedAt;
}

/**
 * The text of the newest revision only the bot ever wrote, or someone only
 * toggled the checkbox in, so a comment someone else edited still hands on
 * what the bot wrote before: the text now for a trusted comment, or
 * `undefined` when the bot didn't post it.
 *
 * - A bot revision whose text was deleted is passed over, not stopped at,
 *   since each later one the bot made holds its whole text; the newest one
 *   left is what counts, so deleting the bot's text before the edit can
 *   still lose a record's commit.
 */
export function findTrustedBody(comment: CommentHistory): string | undefined {
  if (isTrustedHistory(comment)) {
    return comment.body;
  }

  if (!isBot(comment.author)) {
    return undefined;
  }

  const oldestFirst = [...comment.revisions].reverse();
  let trusted: string | undefined;

  // Oldest first, stopping at the first revision that isn't a safe edit.
  for (const [index, revision] of oldestFirst.entries()) {
    if (!isSafeRevision({ previous: oldestFirst[index - 1], revision })) {
      break;
    }

    trusted = revision.body ?? trusted;
  }

  return trusted;
}

/**
 * Whether no one but the bot ever wrote the comment, but to toggle its
 * checkbox: it posted it, each revision is its own or a toggle of the one
 * before, each revision's text is there, and the newest is the text GitHub
 * shows now.
 */
export function isTrustedHistory(
  comment: CommentHistory
): comment is TrustedHistory {
  const { author, body, revisions } = comment;
  const [newest] = revisions;

  return (
    isBot(author) &&
    revisions.every(
      (revision, index) =>
        revision.body !== undefined &&
        isSafeRevision({ previous: revisions[index + 1], revision })
    ) &&
    (newest === undefined || newest.body === body)
  );
}

/**
 * Read each record's line from a trusted comment, with when it was shown,
 * and the lines as read, with the head they're as of, or why the comment
 * can't be read.
 */
export function readAnchorLines(comment: CommentHistory): Outcome<{
  /** Each record's line, with its times, by path. @example `new Map()` */
  anchors: Map<string, DraftAnchor>;

  /** The lines and the head. @example `{ head: "e8da…", lines: …, … }` */
  lines: DraftLines;
}> {
  if (!isTrustedHistory(comment)) {
    return { isOk: false, reason: EDITED_COMMENT };
  }

  const read = readDraftLines(comment.body);

  if (!read.isOk) {
    return read;
  }

  const anchors = new Map<string, DraftAnchor>();

  // One for this read alone, so every record's walk shares each scan.
  const scan = createLineScanner();

  for (const [path, line] of read.value.lines) {
    anchors.set(path, {
      ...line,
      leftAt:
        line.left === undefined
          ? undefined
          : findShownAt({
              comment,

              // By blob alone, since a cited file's change moves the commit
              // under a `left` that still holds.
              isHeld: (held) =>
                held.blob === line.blob &&
                held.left?.login === line.left?.login &&
                held.left?.commentId === line.left?.commentId,
              path,
              scan,
            }),
      shownAt: findShownAt({
        comment,
        isHeld: (held) => isSameLine({ held, line }),
        path,
        scan,
      }),
    });
  }

  return { isOk: true, value: { anchors, lines: read.value } };
}

/**
 * Read each record's line from a trusted comment, with when it was shown,
 * or why the comment can't be read.
 */
export function readAnchors(
  comment: CommentHistory
): Outcome<Map<string, DraftAnchor>> {
  const read = readAnchorLines(comment);

  return read.isOk ? { isOk: true, value: read.value.anchors } : read;
}

/**
 * Make a scanner that keeps each revision's lines once read, by the revision
 * itself, since two may share a time or a text.
 *
 * - It lasts one read of a comment: each record's walk back through the
 *   revisions asks it, where scanning every revision again for every record
 *   took about ten times as long on 100 boxes checked one by one (#545).
 */
function createLineScanner(): LineScanner {
  const scans = new Map<TrustedRevision, ReadonlyMap<string, DraftLine>>();

  return (revision) => {
    const known = scans.get(revision);

    if (known !== undefined) {
      return known;
    }

    const { lines } = scanLines({
      body: revision.body,
      kinds: ["draft", "renew"],
    });

    scans.set(revision, lines);

    return lines;
  };
}

/**
 * When the comment first showed a record's line, in the newest unbroken run
 * of revisions whose line for it passes the test: the oldest such
 * revision's time, or the comment's own when it was never edited.
 *
 * - A line the newest revision doesn't hold was never shown, as far as
 *   GitHub's history says, so it has no time.
 */
function findShownAt(params: {
  /** The trusted comment and its revisions. @example `{ body: "…", … }` */
  comment: TrustedHistory;

  /** Whether a revision's line for the record counts. @example `() => true` */
  isHeld: (held: DraftLine) => boolean;

  /** The record, from the repo root. @example "docs/decisions/a.md" */
  path: string;

  /** Reads a revision's lines, once. @example `createLineScanner()` */
  scan: LineScanner;
}): string | undefined {
  const { comment, isHeld, path, scan } = params;
  let shownAt = comment.revisions.length === 0 ? comment.createdAt : undefined;

  for (const revision of comment.revisions) {
    const held = scan(revision).get(path);

    if (held === undefined || !isHeld(held)) {
      break;
    }

    shownAt = revision.editedAt;
  }

  return shownAt;
}

/** Whether a login is the bot a workflow's token posts as. */
function isBot(login: string | undefined): boolean {
  return login !== undefined && BOT_LOGINS.has(login);
}

/**
 * Whether a revision leaves the comment as the bot would have it: the bot's
 * own, or someone's that changes nothing but the checkbox, or the dashboard
 * rows' boxes, from the revision before, whose text is there too, so it can't
 * change a hidden line.
 */
function isSafeRevision(params: {
  /**
   * The revision before it, or `undefined` for the first, the post.
   *
   * @example `{ body: "…", editedAt: "2026-12-10T22:30:05Z", … }`
   */
  previous: CommentRevision | undefined;

  /** The revision. @example `{ body: "…", editor: "jjloneman", … }` */
  revision: CommentRevision;
}): boolean {
  const { previous, revision } = params;

  if (isBot(revision.editor)) {
    return true;
  }

  if (revision.body === undefined || previous?.body === undefined) {
    return false;
  }

  const texts = { after: revision.body, before: previous.body };

  return isCheckboxToggle(texts) || isBoxToggle(texts);
}

/**
 * Whether two lines name the same record, blob and commit, as the same
 * kind, so a draft's line that becomes a renewal's counts from the change.
 */
function isSameLine(params: {
  /** A revision's line. @example `{ blob: "3b18…", … }` */
  held: DraftLine;

  /** The line now. @example `{ blob: "3b18…", … }` */
  line: DraftLine;
}): boolean {
  const { held, line } = params;

  return (
    held.blob === line.blob &&
    held.commit === line.commit &&
    held.isRenewal === line.isRenewal
  );
}
