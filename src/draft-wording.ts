/*
 * The words the sign-off comment and `okf sign-off`'s comments use for a
 * record's own text, and the facts that say why a draft needs verifying
 * again.
 *
 * - A record's own text, such as a path, an actor or a reason, reaches the
 *   comment here, so it's set as code on one line, or quoted so it can't
 *   mention anyone, open an HTML comment, or forge a hidden line.
 */

import type { CheckFinding } from "./check-report.ts";
import type { DraftFacts } from "./draft-facts.ts";

import { type Signer, toNameLine } from "./display-names.ts";
import { readTime } from "./frontmatter/timestamps.ts";
import { toTerminalLine } from "./output.ts";
import { nameKeys } from "./unstamped-change.ts";

/** What follows an `@` so it mentions no one, written as its code point. */
const ZERO_WIDTH_SPACE = String.fromCodePoint(0x20_0b);

/** How the comment writes a day, in words. */
const DATE_FORMAT = "LLLL d, yyyy";

/** How it writes a time of day in UTC, to the minute. */
const MINUTE_FORMAT = "HH:mm 'UTC'";

/** How it writes one to the second, when two times share a minute. */
const SECOND_FORMAT = "HH:mm:ss 'UTC'";

/** A time written as a day alone, which has no time of day to show. */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/u;

/** A control or format character other than a line break or a tab. */
const INVISIBLE = /[^\P{Cc}\n\r\t]|[\p{Cf}\p{Zl}\p{Zp}]/gu;

/**
 * A control or format character but for the joiners, which hold an emoji
 * or a script's letters together and can't reorder text.
 */
const INVISIBLE_IN_TITLE =
  /[^\P{Cc}\n\r\t]|[^\P{Cf}\u200C\u200D]|[\p{Zl}\p{Zp}]/gu;

/** Splits text into what a reader sees as one character each. */
const GRAPHEMES = new Intl.Segmenter("en-US", { granularity: "grapheme" });

/** Joins the files a fact names, as "a, b, and c". */
const LIST_FORMAT = new Intl.ListFormat("en-US", { type: "conjunction" });

/**
 * The most UTF-16 code units of a record's title a row shows, as
 * JavaScript counts a string's length, so one long title can't push the
 * other rows out of the comment; chosen to keep a row to a line or two,
 * not from any limit of GitHub's.
 */
const MAX_TITLE_LENGTH = 200;

/** The first line of the folded block of a draft's facts. */
export const DETAILS_START =
  "<details><summary>Why it needs verifying again</summary>";

/** The last line of the folded block of a draft's facts. */
export const DETAILS_END = "</details>";

/**
 * Write the day of a time in words, as "October 2, 2026", or the time as
 * the record wrote it, as code, when it can't be read as one.
 */
export function formatDay(at: string): string {
  const time = readTime(at).toUTC().setLocale("en-US");

  return time.isValid ? time.toFormat(DATE_FORMAT) : formatOwnText(at);
}

/**
 * Set who signed as code, the actor then the display name in parentheses,
 * each on one line, so neither can act as markup or reorder the line; the
 * name keeps its joiners, as `toNameLine` says.
 */
export function formatOwnSigner(signer: Signer): string {
  const { by, displayName } = signer;
  const actor = formatOwnText(by);
  const name = displayName === undefined ? undefined : toNameLine(displayName);

  return name === undefined ? actor : `${actor} (${formatCode(name)})`;
}

/**
 * Set a record's own text, such as an actor or a path, as code on one
 * line, since a line break in it would end the bullet it sits in, and a
 * bidi mark could reorder it.
 */
export function formatOwnText(actor: string): string {
  return formatCode(toTerminalLine(actor).replaceAll(/\s+/gu, " "));
}

/**
 * Set a record's title as a link's text on one line, or nothing when it's
 * blank, so a row can name what the record is about.
 *
 * - A control or format character but a joiner becomes a space, then
 *   every run of white space one space, so it can't end the bullet or
 *   reorder it.
 *
 * - A title past 200 UTF-16 code units is cut before the first character,
 *   as a reader sees one, that would take it past them, and before anything is
 *   escaped, so the cut never splits an escape, an emoji or an accented
 *   letter; one whose first character is that long has none.
 *
 * - Nothing in it acts as markup, as `defuseMarkup` says, and a backtick
 *   is escaped too, so it can't open a code span that hides the link's
 *   end.
 */
export function formatOwnTitle(title: string): string | undefined {
  const line = title
    .replaceAll(INVISIBLE_IN_TITLE, " ")
    .replaceAll(/\s+/gu, " ")
    .trim();
  let kept = "";

  for (const { segment } of GRAPHEMES.segment(line)) {
    if (kept.length + segment.length > MAX_TITLE_LENGTH) {
      kept = kept === "" ? "" : `${kept.trimEnd()}…`;

      break;
    }

    kept += segment;
  }

  return kept === "" ? undefined : defuseMarkup(kept).replaceAll("`", "\\`");
}

/**
 * Word a draft's facts as a folded block, or nothing for a draft never
 * signed off, which has none: its last sign-off, the change that outdated
 * it, the reason recorded for the change, and whether its text differs
 * from the base branch's.
 *
 * - Each cited file the branch changed reads as code, by its path from the
 *   repo root, linked to its file in the pull request's diff when it's
 *   there.
 *
 * - The reason is quoted as the record wrote it, apart from what would act
 *   as markup: a mention, a tag, a checkbox, a link or an image.
 *
 * - Its lines are unindented; the comment indents them under the record's
 *   row.
 */
export function wordDraftDetails(params: {
  /**
   * Where a path's file is in the pull request's diff, or nothing when the
   * diff doesn't hold it.
   *
   * @example `(path) => "https://github.com/o/r/pull/1/files#diff-…"`
   */
  diffUrl: (path: string) => string | undefined;

  /** The draft's finding. @example `{ code: "T001", path: "docs/a.md", … }` */
  finding: CheckFinding;
}): string[] {
  const { diffUrl, finding } = params;

  if (finding.draft === undefined) {
    return [];
  }

  const files = (finding.sources ?? []).map(({ path }) => {
    const code = formatOwnText(path);
    const url = diffUrl(path);

    return url === undefined ? code : `[${code}](${url})`;
  });

  return [
    DETAILS_START,
    "",
    ...wordFacts({ draft: finding.draft, named: LIST_FORMAT.format(files) }),
    "",
    DETAILS_END,
  ];
}

/**
 * Escape a record's own text so nothing in it acts as markup in a comment
 * the bot's trust rests on.
 *
 * - Backslashes are doubled, then brackets escaped, so it can't show a
 *   task-list box, a Markdown link or an image.
 *
 * - `&` can't spell a character, `<` can't open a tag or a comment, and
 *   `@` mentions no one.
 */
function defuseMarkup(text: string): string {
  return text
    .replaceAll("\\", "\\\\")
    .replaceAll(/[[\]]/gu, String.raw`\$&`)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll("@", `@${ZERO_WIDTH_SPACE}`);
}

/**
 * Write text as a bullet, its later lines indented two spaces, so a blank
 * line in a record's own text keeps the rest in the same bullet.
 */
function formatBullet(text: string): string[] {
  return splitLines(text).map((line, index) => {
    if (index === 0) {
      return `- ${line}`;
    }

    return line === "" ? "" : `  ${line}`;
  });
}

/**
 * Set text as a code span, its fence longer than any run of backticks in
 * it, so a record's own text can't close it early.
 */
function formatCode(text: string): string {
  const runs = text.match(/`+/gu) ?? [];
  const fence = "`".repeat(
    Math.max(0, ...runs.map(({ length }) => length)) + 1
  );
  const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";

  return `${fence}${pad}${text}${pad}${fence}`;
}

/**
 * Write a time in words, as a person reads one, or as the record wrote it
 * when it can't be read as a time.
 *
 * - A day alone is written as one, with no time of day it never had.
 */
function formatTime(params: {
  /** The time, as the record wrote it. @example "2026-10-02T15:00:00Z" */
  at: string;

  /** How to write its time of day. @example "HH:mm 'UTC'" */
  format: string;
}): string {
  const { at, format } = params;
  const time = readTime(at).toUTC().setLocale("en-US");

  if (!time.isValid) {
    return formatOwnText(at);
  }

  return DATE_ONLY.test(at)
    ? time.toFormat(DATE_FORMAT)
    : time.toFormat(`${DATE_FORMAT}, ${format}`);
}

/**
 * Split text into its lines at any line ending Markdown reads, so each
 * line of a record's own text can be kept in its bullet.
 *
 * - A line's leading `>`, after at most three spaces, is escaped, so a
 *   record's own `> [!CAUTION]` can't open a quote or an alert of its own;
 *   after four, Markdown reads the line as code, and a `\` would show.
 */
function splitLines(text: string): string[] {
  return text
    .split(/\r\n|\r|\n/u)
    .map((line) =>
      line.replace(/^(?<indent> {0,3})>/u, String.raw`$<indent>\>`)
    );
}

/**
 * Word a draft's facts as labeled bullets, in the order they happened: the
 * sign-off, the change that outdated it, the reason recorded for the
 * change, and whether the record's text differs from the base branch's.
 *
 * - The frontmatter keys that changed are named as code, since they're the
 *   record's own text, so whoever signs it off knows to read them.
 */
function wordFacts(params: {
  /** The draft's facts. @example `{ changedAt: "2026-10-03T09:00:00Z", … }` */
  draft: DraftFacts;

  /** The cited files the branch changed, joined. @example "`src/a.ts`" */
  named: string;
}): string[] {
  const { draft, named } = params;
  const {
    change,
    changedAt,
    changedBy,
    changedKeys,
    reason,
    signedOffAt,
    signedOffBy,
    signedOffByDisplayName,
  } = draft;
  const by = changedBy === undefined ? "" : `, by ${formatOwnText(changedBy)}`;

  /*
   * The reason is the record's own text, in a comment the bot's trust
   * rests on, so nothing in it may act as markup.
   *
   * - A control or format character, such as a bidi override, becomes a
   *   space, but its line breaks stay.
   *
   * - A block scalar ends in a line break, which would put the closing
   *   quote on a line of its own, so it's trimmed.
   *
   * - Nothing in it then acts as markup, as `defuseMarkup` says; a bare
   *   URL still links to itself.
   */
  const defused =
    reason === undefined
      ? undefined
      : defuseMarkup(reason.replaceAll(INVISIBLE, " ").trim());
  const cited = named === "" ? "a file it cites" : `${named}, which it cites,`;
  const citedToo = named === "" ? "" : `, and so did ${named}, which it cites`;

  // Keys that can't be compared one by one are missing, not empty: the
  // frontmatter still changed, as `T001` says.
  const fields =
    changedKeys === undefined
      ? "its frontmatter"
      : `${nameKeys({ format: formatOwnText, keys: changedKeys })} in its frontmatter`;
  const hasFields = changedKeys?.length !== 0;
  const texts = {
    frontmatter: hasFields
      ? `same as the base branch, but ${fields} changed${citedToo}`
      : "same as the base branch; only its frontmatter changed",
    sources: `same as the base branch, but ${cited} changed here`,
    text: `changed since the base branch${hasFields ? `, and so did ${fields}` : ""}`,
  };

  // Two times in the same minute would read as one, and hide which came
  // first, so both are then written to the second.
  const isSameMinute =
    formatTime({ at: signedOffAt, format: MINUTE_FORMAT }) ===
    formatTime({ at: changedAt, format: MINUTE_FORMAT });
  const format = isSameMinute ? SECOND_FORMAT : MINUTE_FORMAT;

  return [
    `- **Last verified:** ${formatTime({ at: signedOffAt, format })}, by ${formatOwnSigner({ by: signedOffBy, displayName: signedOffByDisplayName })}`,
    `- **Marked as changed:** ${formatTime({ at: changedAt, format })}${by}`,
    ...(defused === undefined || defused === ""
      ? []
      : formatBullet(`**Reason:** "${defused}"`)),
    ...(change === undefined ? [] : [`- **Text:** ${texts[change]}`]),
  ];
}
