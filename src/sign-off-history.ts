/*
 * The sign-off comment's edit history and what it shows of the lines: whether
 * only the bot ever wrote the comment, and when each line was first shown.
 *
 * - A line is trusted only while no one but the bot ever wrote the comment,
 *   by its whole edit history, so a line someone forged can't pass even
 *   after a later bot edit.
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
import type { Outcome } from "./outcome.ts";

import { BOT_LOGINS } from "./review-plan.ts";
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

/** Why a comment someone else wrote in can't be trusted, as a sentence. */
export const EDITED_COMMENT =
  "The sign-off comment on this pull request was edited by someone other than the OKF check, so it can't be trusted; push a commit or re-run the OKF check, which replaces it, then ask again.";

/**
 * The text of the newest revision only the bot ever wrote, so a comment
 * someone else edited still hands on what the bot wrote before: the text
 * now for a trusted comment, or `undefined` when the bot didn't post it.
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

  let trusted: string | undefined;

  // Oldest first, stopping at the first revision the bot didn't write.
  for (const revision of [...comment.revisions].reverse()) {
    if (!isBot(revision.editor)) {
      break;
    }

    trusted = revision.body ?? trusted;
  }

  return trusted;
}

/**
 * Whether no one but the bot ever wrote the comment: it posted it, it made
 * every revision, each revision's text is there, and the newest is the text
 * GitHub shows now.
 */
export function isTrustedHistory(
  comment: CommentHistory
): comment is TrustedHistory {
  const { author, body, revisions } = comment;
  const [newest] = revisions;

  return (
    isBot(author) &&
    revisions.every(
      (revision) => isBot(revision.editor) && revision.body !== undefined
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

  for (const [path, line] of read.value.lines) {
    anchors.set(path, {
      ...line,
      leftAt:
        line.left === undefined
          ? undefined
          : findShownAt({
              comment,
              isHeld: (held) =>
                isSameLine({ held, line }) &&
                held.left?.login === line.left?.login &&
                held.left?.commentId === line.left?.commentId,
              path,
            }),
      shownAt: findShownAt({
        comment,
        isHeld: (held) => isSameLine({ held, line }),
        path,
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
}): string | undefined {
  const { comment, isHeld, path } = params;
  let shownAt = comment.revisions.length === 0 ? comment.createdAt : undefined;

  for (const revision of comment.revisions) {
    const held = scanLines({ body: revision.body, kinds: ["draft"] }).lines.get(
      path
    );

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

/** Whether two lines name the same record, blob and commit. */
function isSameLine(params: {
  /** A revision's line. @example `{ blob: "3b18…", … }` */
  held: DraftLine;

  /** The line now. @example `{ blob: "3b18…", … }` */
  line: DraftLine;
}): boolean {
  const { held, line } = params;

  return held.blob === line.blob && held.commit === line.commit;
}
