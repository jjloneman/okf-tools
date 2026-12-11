/*
 * The hidden lines of the sign-off comment that a GitHub sign-off checks a
 * record against: one per record ready to sign off, naming its blob and the
 * commit it was shown for, and one naming the head the list is as of.
 *
 * - A line is trusted only while no one but the bot ever wrote the comment,
 *   by its whole edit history, so a line someone forged can't pass even
 *   after a later bot edit.
 *
 * - When a line was shown is read from GitHub's own times: the start of the
 *   newest unbroken run of revisions that hold it, so a line that left the
 *   comment and came back counts from its return.
 */
import type { Outcome } from "./outcome.ts";

import { BOT_LOGINS } from "./review-plan.ts";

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
   * When the comment first showed the line, in this run of revisions, in
   * ISO 8601, or `undefined` when GitHub didn't say.
   *
   * @example "2026-12-10T22:30:05Z"
   */
  shownAt: string | undefined;
} & DraftLine;

/** A record the sign-off comment lists as ready to sign off. */
export type DraftLine = {
  /**
   * The record's blob at the head the line was written for.
   *
   * @example "3b18e512dba79e4c8300dd08aeb37f8e728b8dad"
   */
  blob: string;

  /**
   * The head the line was first written for at this blob.
   *
   * @example "e8da3644c0b1e8da3644c0b1e8da3644c0b1e8da"
   */
  commit: string;

  /** The record, from the repo root. @example "docs/decisions/a.md" */
  path: string;
};

/** The lines a sign-off comment holds, and the head it's as of. */
export type DraftLines = {
  /**
   * The head the comment's list is as of.
   *
   * @example "e8da3644c0b1e8da3644c0b1e8da3644c0b1e8da"
   */
  head: string;

  /**
   * Each record's line, by path.
   *
   * @example `new Map([["docs/a.md", { blob: "3b18…", … }]])`
   */
  lines: ReadonlyMap<string, DraftLine>;
};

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

/** A full SHA-1 or SHA-256 commit ID, as a pattern's source. */
const COMMIT_ID = "[0-9a-f]{40}(?:[0-9a-f]{24})?";

/** A record's line's percent-encoded path, as a pattern's source. */
const LINE_PATH = String.raw`(?<path>\S+)`;

/** A record's line's blob, as a pattern's source. */
const LINE_BLOB = "(?<blob>[0-9a-f]+)";

/** A record's line's commit, as a pattern's source. */
const LINE_COMMIT = `(?<commit>${COMMIT_ID})`;

/** A record's line's kind: ready to sign off, or only listed. */
const LINE_KIND = "(?<kind>draft|listed)";

/** A record's line, of either kind, matched as a whole line of the comment. */
const DRAFT_LINE = new RegExp(
  `^<!-- okf-${LINE_KIND}: ${LINE_PATH} ${LINE_BLOB} ${LINE_COMMIT} -->$`,
  "u"
);

/** The line naming the head the list is as of, matched as a whole line. */
const HEAD_LINE = new RegExp(
  String.raw`^<!-- okf-head: (?<head>${COMMIT_ID}) -->$`,
  "u"
);

/** Why a comment someone else wrote in can't be trusted, as a sentence. */
export const EDITED_COMMENT =
  "The sign-off comment on this pull request was edited by someone other than the OKF check, so it can't be trusted; push a commit or re-run the OKF check, which replaces it, then ask again.";

/** Why a comment from an older okf-check can't be read, as a sentence. */
export const OLDER_COMMENT =
  "The sign-off comment on this pull request is from an older OKF check, which doesn't list what's ready to sign off; re-run the OKF check with this release, then ask again.";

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

/** Write a record's line, for a record ready to sign off. */
export function formatDraftLine(line: DraftLine): string {
  return `<!-- okf-draft: ${encodeURIComponent(line.path)} ${line.blob} ${line.commit} -->`;
}

/** Write the line naming the head the comment's list is as of. */
export function formatHeadLine(head: string): string {
  return `<!-- okf-head: ${head} -->`;
}

/**
 * Write a listed record's line, for a draft that isn't ready to sign off,
 * which a sign-off never reads, so a later run still knows its commit.
 */
export function formatListedLine(line: DraftLine): string {
  return `<!-- okf-listed: ${encodeURIComponent(line.path)} ${line.blob} ${line.commit} -->`;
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
 * or why the comment can't be read.
 */
export function readAnchors(
  comment: CommentHistory
): Outcome<Map<string, DraftAnchor>> {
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
      shownAt: findShownAt({ comment, text: formatDraftLine(line) }),
    });
  }

  return { isOk: true, value: anchors };
}

/**
 * Read a comment's lines and the head it's as of, or why not: a comment
 * with no head line is an older okf-check's, and one with two lines for a
 * record can't say which counts.
 *
 * - Only whole lines are read, so a record named like a line can't pass for
 *   one; a line whose path isn't valid percent-encoding is skipped, as no
 *   run wrote it.
 */
export function readDraftLines(body: string): Outcome<DraftLines> {
  return readLines({ body, kinds: ["draft"] });
}

/**
 * Read every record's line of either kind, by path, so a run keeps each
 * one's commit while its blob is the same; nothing from text that can't be
 * read, such as an older okf-check's.
 */
export function readListedLines(
  body: string | undefined
): ReadonlyMap<string, DraftLine> {
  const read = readLines({ body: body ?? "", kinds: ["draft", "listed"] });

  return read.isOk ? read.value.lines : new Map();
}

/** Decode a line's path, or nothing when it isn't valid percent-encoding. */
function decodePath(encoded: string | undefined): string | undefined {
  try {
    return encoded === undefined ? undefined : decodeURIComponent(encoded);
  } catch {
    return undefined;
  }
}

/**
 * When the comment first showed a line, in the newest unbroken run of
 * revisions that hold it: the oldest such revision's time, or the
 * comment's own when it was never edited.
 *
 * - A line the newest revision doesn't hold was never shown, as far as
 *   GitHub's history says, so it has no time.
 */
function findShownAt(params: {
  /** The trusted comment and its revisions. @example `{ body: "…", … }` */
  comment: TrustedHistory;

  /** The line, as `formatDraftLine` writes it. @example "okf-draft line" */
  text: string;
}): string | undefined {
  const { comment, text } = params;
  let shownAt = comment.revisions.length === 0 ? comment.createdAt : undefined;

  for (const revision of comment.revisions) {
    if (!splitLines(revision.body).includes(text)) {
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

/** Read a comment's lines of the kinds given, and the head it's as of. */
function readLines(params: {
  /** The comment's text. @example "## 📝 Draft records…" */
  body: string;

  /** The kinds of line to read. @example ["draft"] */
  kinds: readonly string[];
}): Outcome<DraftLines> {
  const { body, kinds } = params;
  let head: string | undefined;
  const lines = new Map<string, DraftLine>();

  for (const text of splitLines(body)) {
    head ??= HEAD_LINE.exec(text)?.groups?.head;

    const {
      blob,
      commit,
      kind = "",
      path: encoded,
    } = DRAFT_LINE.exec(text)?.groups ?? {};
    const path = decodePath(encoded);

    if (
      blob === undefined ||
      commit === undefined ||
      path === undefined ||
      !kinds.includes(kind)
    ) {
      continue;
    }

    if (lines.has(path)) {
      return {
        isOk: false,
        reason: `The sign-off comment lists ${path} twice, so it can't say which line counts; re-run the OKF check, then ask again.`,
      };
    }

    lines.set(path, { blob, commit, path });
  }

  return head === undefined
    ? { isOk: false, reason: OLDER_COMMENT }
    : { isOk: true, value: { head, lines } };
}

/** Split text into lines at any of LF, CRLF or a lone CR. */
function splitLines(text: string): string[] {
  return text.split(/\r\n|\r|\n/u);
}
