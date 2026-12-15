/*
 * The hidden lines of the sign-off comment that a GitHub sign-off checks a
 * record against: one per record ready to sign off, naming its blob and the
 * commit it was shown for, and one naming the head the list is as of; how
 * they're written and read back, while `sign-off-history.ts` says when a
 * comment's edit history lets them be trusted.
 *
 * - A line's tokens after its commit, `blocked` and `left <login> <id>`,
 *   don't change which record or text it names.
 *
 * - A signed-off record to sign off again gets an `okf-renew` line, and a
 *   listed `okf-renewed` one once it's settled, which an older okf-check
 *   reads past, so it never takes one for a draft's.
 *
 * - One more line counts the records that wait but have no line of their
 *   own, cut for length, so a run that reads only the lines still knows
 *   whether anything waits.
 */

import type { Outcome } from "./outcome.ts";

import { formatOwnText } from "./draft-wording.ts";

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

  /**
   * Whether the repo blocks drafts with `okf.drafts: block`, so the record
   * can't be left as a draft; absent means it doesn't.
   *
   * @example true
   */
  isBlocked?: boolean;

  /**
   * Whether the line is for a signed-off record a cited file changed for,
   * which `okf sign-off` signs off again, written `okf-renew`, or
   * `okf-renewed` once listed; absent for a draft's.
   *
   * @example true
   */
  isRenewal?: boolean;

  /**
   * Who left the record as a draft at this blob, and with which comment;
   * absent while no one has.
   *
   * @example `{ commentId: 2_400_000_002, login: "jjloneman" }`
   */
  left?: LeftBy;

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

  /**
   * How many records wait with no line of their own, cut for length, or
   * `undefined` when the comment doesn't say, as an older okf-check's
   * doesn't, so nothing reads it as none.
   *
   * @example 0
   */
  unreachable: number | undefined;
};

/** Who left a record as a draft, and the command's comment. */
export type LeftBy = {
  /**
   * The `/okf leave-draft` comment's REST ID, which the row links to.
   *
   * @example 2_400_000_002
   */
  commentId: number;

  /** Who asked, by login. @example "jjloneman" */
  login: string;
};

/**
 * A record's line's kind: `draft` and `renew` are ready to sign off,
 * `listed` and `renewed` only listed.
 */
type LineKind = "draft" | "listed" | "renew" | "renewed";

/** A full SHA-1 or SHA-256 commit ID, as a pattern's source. */
const COMMIT_ID = "[0-9a-f]{40}(?:[0-9a-f]{24})?";

/** A record's line's percent-encoded path, as a pattern's source. */
const LINE_PATH = String.raw`(?<path>\S+)`;

/** A record's line's blob, as a pattern's source. */
const LINE_BLOB = "(?<blob>[0-9a-f]+)";

/** A record's line's commit, as a pattern's source. */
const LINE_COMMIT = `(?<commit>${COMMIT_ID})`;

/**
 * A record's line's kind: a draft ready to sign off, or only listed, and a
 * renewal ready to sign off again, or only listed, which an older okf-tools'
 * pattern doesn't match, so it never reads a renewal as a draft.
 */
const LINE_KIND = "(?<kind>draft|listed|renew|renewed)";

/** The kinds of line a sign-off reads: those ready to sign off. */
const READY_KINDS: readonly LineKind[] = ["draft", "renew"];

/** Every kind of line, as a run reads them for their commits. */
const ALL_KINDS: readonly LineKind[] = ["draft", "listed", "renew", "renewed"];

/** The kinds that mark a renewal's line. */
const RENEWAL_KINDS: ReadonlySet<string> = new Set(["renew", "renewed"]);

/** A record's line's `blocked` token, as a pattern's source. */
const LINE_BLOCKED = "(?<blocked> blocked)?";

/**
 * A `left` token's GitHub login, a bot's with `[bot]`, and an Enterprise
 * Managed User's with its `_`, as a source.
 */
const LEFT_LOGIN = String.raw`(?<login>[A-Za-z0-9][\w-]*(?:\[bot\])?)`;

/** A whole login a `left` token can hold, so a line reads back as written. */
const LEFT_LOGIN_ONLY = new RegExp(`^${LEFT_LOGIN}$`, "u");

/** A `left` token's command comment ID, as a pattern's source. */
const LEFT_COMMENT = "(?<commentId>[1-9][0-9]*)";

/** The unreachable line's count, as a pattern's source. */
const UNREACHABLE_COUNT = "(?<count>0|[1-9][0-9]*)";

/**
 * A record's line's `left` token: a GitHub login, a bot's with its
 * `[bot]`, and the command's comment ID, as a pattern's source.
 */
const LINE_LEFT = `(?: left ${LEFT_LOGIN} ${LEFT_COMMENT})?`;

/** A record's line's tokens after its commit, as a pattern's source. */
const LINE_TOKENS = `${LINE_BLOCKED}${LINE_LEFT}`;

/** A record's line's path, blob and commit, as a pattern's source. */
const LINE_NAMES = `${LINE_PATH} ${LINE_BLOB} ${LINE_COMMIT}`;

/** A record's line, of either kind, matched as a whole line of the comment. */
const DRAFT_LINE = new RegExp(
  `^<!-- okf-${LINE_KIND}: ${LINE_NAMES}${LINE_TOKENS} -->$`,
  "u"
);

/** The line naming the head the list is as of, matched as a whole line. */
const HEAD_LINE = new RegExp(
  String.raw`^<!-- okf-head: (?<head>${COMMIT_ID}) -->$`,
  "u"
);

/** The line counting the waiting records with no line, matched whole. */
const UNREACHABLE_LINE = new RegExp(
  `^<!-- okf-unreachable: ${UNREACHABLE_COUNT} -->$`,
  "u"
);

/** Why a comment from an older okf-check can't be read, as a sentence. */
export const OLDER_COMMENT =
  "The sign-off comment on this pull request is from an older OKF check, which doesn't list what's waiting to be verified; re-run the OKF check with this release, then ask again.";

/**
 * Whether a login fits a `left` token, so writing it can't make the line
 * unreadable, which would drop the record from the count.
 */
export function canWriteLeft(login: string): boolean {
  return LEFT_LOGIN_ONLY.test(login);
}

/** Write a record's line, for a record ready to sign off or sign off again. */
export function formatDraftLine(line: DraftLine): string {
  return formatLine({
    kind: line.isRenewal === true ? "renew" : "draft",
    line,
  });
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
  return formatLine({
    kind: line.isRenewal === true ? "renewed" : "listed",
    line,
  });
}

/** Write the line counting the waiting records that have no line. */
export function formatUnreachableLine(count: number): string {
  return `<!-- okf-unreachable: ${String(count)} -->`;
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
  return readLines({ body, kinds: READY_KINDS });
}

/**
 * Read every record's line of any kind, by path, so a run keeps each one's
 * commit while its blob is the same; nothing from text that can't be read,
 * such as an older okf-check's.
 */
export function readListedLines(
  body: string | undefined
): ReadonlyMap<string, DraftLine> {
  const read = readLines({ body: body ?? "", kinds: ALL_KINDS });

  return read.isOk ? read.value.lines : new Map();
}

/**
 * Scan a comment's lines of the kinds given: its head, each record's line,
 * the first record listed twice, and its count of unreachable records.
 */
export function scanLines(params: {
  /** The comment's text. @example "## 📝 Draft records…" */
  body: string;

  /** The kinds of line to read. @example ["draft"] */
  kinds: readonly string[];
}): {
  /** The first record with two lines. @example "docs/a.md" */
  duplicate: string | undefined;

  /** The head the list is as of. @example "e8da3644c0b1…" */
  head: string | undefined;

  /** Each record's line, by path. @example `new Map()` */
  lines: Map<string, DraftLine>;

  /** The count of unreachable records. @example 0 */
  unreachable: number | undefined;
} {
  const { body, kinds } = params;
  let duplicate: string | undefined;
  let head: string | undefined;
  const lines = new Map<string, DraftLine>();
  let unreachable: number | undefined;

  for (const text of splitLines(body)) {
    head ??= HEAD_LINE.exec(text)?.groups?.head;

    const count = UNREACHABLE_LINE.exec(text)?.groups?.count;

    unreachable ??= count === undefined ? undefined : Number(count);

    const line = readRecordLine({ kinds, text });

    if (line === undefined) {
      continue;
    }

    if (lines.has(line.path)) {
      duplicate ??= line.path;
    } else {
      lines.set(line.path, line);
    }
  }

  return { duplicate, head, lines, unreachable };
}

/** Decode a line's path, or nothing when it isn't valid percent-encoding. */
function decodePath(encoded: string | undefined): string | undefined {
  try {
    return encoded === undefined ? undefined : decodeURIComponent(encoded);
  } catch {
    return undefined;
  }
}

/** Write a record's line of any kind, with its tokens. */
function formatLine(params: {
  /** Which kind of line. @example "draft" */
  kind: LineKind;

  /** The record's line. @example `{ blob: "3b18…", commit: "e8da…", … }` */
  line: DraftLine;
}): string {
  const { kind, line } = params;
  const blocked = line.isBlocked === true ? " blocked" : "";
  const left =
    line.left === undefined
      ? ""
      : ` left ${line.left.login} ${String(line.left.commentId)}`;

  return `<!-- okf-${kind}: ${encodeURIComponent(line.path)} ${line.blob} ${line.commit}${blocked}${left} -->`;
}

/** Read a comment's lines of the kinds given, and the head it's as of. */
function readLines(params: {
  /** The comment's text. @example "## 📝 Draft records…" */
  body: string;

  /** The kinds of line to read. @example ["draft"] */
  kinds: readonly string[];
}): Outcome<DraftLines> {
  const { duplicate, head, lines, unreachable } = scanLines(params);

  if (duplicate !== undefined) {
    return {
      isOk: false,
      reason: `The sign-off comment lists ${formatOwnText(duplicate)} twice, so it can't say which line counts; re-run the OKF check, then ask again.`,
    };
  }

  return head === undefined
    ? { isOk: false, reason: OLDER_COMMENT }
    : { isOk: true, value: { head, lines, unreachable } };
}

/** Read one line's record, or nothing when it isn't a line of those kinds. */
function readRecordLine(params: {
  /** The kinds of line to read. @example ["draft"] */
  kinds: readonly string[];

  /** One line of the comment. @example `"<!-- okf-draft: … -->"` */
  text: string;
}): DraftLine | undefined {
  const { kinds, text } = params;
  const {
    blob,
    blocked,
    commentId,
    commit,
    kind = "",
    login,
    path: encoded,
  } = DRAFT_LINE.exec(text)?.groups ?? {};
  const path = decodePath(encoded);

  if (
    blob === undefined ||
    commit === undefined ||
    path === undefined ||
    !kinds.includes(kind)
  ) {
    return undefined;
  }

  return {
    blob,
    commit,
    ...(blocked === undefined ? {} : { isBlocked: true }),
    ...(RENEWAL_KINDS.has(kind) ? { isRenewal: true } : {}),
    ...(login === undefined || commentId === undefined
      ? {}
      : { left: { commentId: Number(commentId), login } }),
    path,
  };
}

/** Split text into lines at any of LF, CRLF or a lone CR. */
function splitLines(text: string): string[] {
  return text.split(/\r\n|\r|\n/u);
}
