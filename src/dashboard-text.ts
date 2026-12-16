/*
 * The text of the dashboard issue `okf dashboard` keeps: its heading, how to
 * verify, a row for each record that waits with what changed folded under
 * it, what couldn't be read, and the hidden lines.
 *
 * - The hidden lines are the sign-off comment's own, one for each row, so
 *   what reads the comment's reads these: a record's path, its blob, and the
 *   commit it was listed at.
 *
 * - A record's own text, its title, paths, problems and diff, can't pass for
 *   a row, a box or a hidden line: it's escaped onto one line, or fenced and
 *   indented.
 *
 * - Past the length cap, diffs are left out first, then rows with their
 *   hidden lines, so no line names a record the issue doesn't list.
 */

import type {
  DashboardRecords,
  WaitingReason,
  WaitingRecord,
} from "./dashboard-records.ts";

import { formatDay, formatOwnText, formatOwnTitle } from "./draft-wording.ts";
import { nameCited } from "./sign-off-comment-rows.ts";
import {
  type DraftLine,
  formatDraftLine,
  formatHeadLine,
  formatListedLine,
} from "./sign-off-lines.ts";

/** One record's part of the issue, before it's fitted to the cap. */
type Entry = {
  /** What changed, folded, as lines; none when there's none. @example [] */
  details: readonly string[];

  /**
   * Its hidden line.
   *
   * @example `"<!-- okf-draft: docs%2Fa.md 3b18… e8da… -->"`
   */
  line: string;

  /** Its row. @example "- [A](…) · `docs/a.md` · not verified: …" */
  row: string;
};

/**
 * The most the issue's text holds, under the 65,536 characters GitHub's API
 * takes, as the sign-off comment's cap is.
 */
const MAX_BODY_LENGTH = 60_000;

/** The most lines of a diff a row folds; its file holds the rest. */
const MAX_DIFF_LINES = 80;

/** The most problems the issue names before it counts the rest. */
const MAX_UNREAD = 20;

/**
 * The most code points of one problem it shows, so a long YAML error can't
 * push the rows out.
 */
const MAX_UNREAD_LENGTH = 300;

/** The shortest run of backticks that opens a fenced block in Markdown. */
const MIN_FENCE_LENGTH = 3;

/** A hidden line naming the commit the list is as of. */
const HEAD_LINE = /^<!-- okf-head: [0-9a-f]+ -->$/u;

/** A line break, as `sign-off-lines.ts` splits the text it reads back. */
const LINE_BREAK = /\r\n|\r|\n/u;

/** What the issue says when nothing waits, under its heading. */
const NONE_WAITING =
  "No record on the default branch needs verifying. This issue reopens when one does.";

/** How to verify the records listed, above the rows. */
const STEPS: readonly string[] = [
  "**Verifying says you read a record and it's right.** To verify any of these, run this in a terminal, then push:",
  "",
  "```bash",
  "okf verify",
  "```",
];

/** Said when a diff didn't fit. */
const DIFFS_LEFT_OUT =
  "Some changes are too long to show here. To see one, run `okf diff <record>`.";

/** When the list updates, and what an edit does. */
const UPDATES =
  "This list updates on each push to the default branch. Don't edit it: an edit makes the next update open a new issue.";

/**
 * The hidden line that ends the issue's text, by which a later run finds
 * it.
 */
export const DASHBOARD_MARKER = "<!-- okf-dashboard -->";

/** The issue's title, whatever it lists, so it never changes. */
export const DASHBOARD_TITLE = "📝 OKF records to verify";

/**
 * Write the issue's text: the rows and their hidden lines, or that nothing
 * waits, then what couldn't be read, the head, and the marker.
 */
export function composeDashboard(params: {
  /**
   * The commit each record's hidden line names, by path; one with none names
   * the commit the records were read at.
   *
   * @example `new Map([["docs/decisions/a.md", "e8da3644c0b1…"]])`
   */
  commits: ReadonlyMap<string, string>;

  /** What was read. @example `{ head: "4c2a…", unread: [], waiting: [] }` */
  records: DashboardRecords;

  /** The repo's page. @example "https://github.com/jjloneman/okf-tools" */
  repoUrl: string;
}): string {
  const { commits, records, repoUrl } = params;
  const { head, unread, waiting } = records;
  const entries = waiting.map((record) =>
    wordEntry({ commit: commits.get(record.path) ?? head, record, repoUrl })
  );
  const compose = (parts: {
    /** Whether a diff was left out. @example false */
    isDiffLeftOut: boolean;

    /** The records listed. @example [] */
    listed: readonly Entry[];
  }): string =>
    [
      ...wordHeading({ unread: unread.length, waiting: waiting.length }),
      ...(waiting.length === 0 ? [] : ["", ...STEPS, ""]),
      ...parts.listed.flatMap(({ details, row }) => [row, ...details]),
      ...wordLeftOut(waiting.length - parts.listed.length),
      ...(parts.isDiffLeftOut ? ["", DIFFS_LEFT_OUT] : []),
      ...wordUnread(unread),
      ...(waiting.length + unread.length === 0 ? [] : ["", UPDATES]),
      "",
      ...parts.listed.map(({ line }) => line),
      formatHeadLine(head),
      DASHBOARD_MARKER,
    ].join("\n");

  // What's left once the text around the rows is at its longest.
  const room =
    MAX_BODY_LENGTH - compose({ isDiffLeftOut: true, listed: [] }).length;

  return compose(fitEntries({ entries, room }));
}

/** Whether a text ends with the marker, so it's a dashboard's. */
export function isDashboard(body: string): boolean {
  return body.trimEnd().split(LINE_BREAK).at(-1) === DASHBOARD_MARKER;
}

/**
 * Whether two texts differ in nothing but the commit the list is as of, so a
 * push that changes no row writes nothing.
 */
export function isSameDashboard(left: string, right: string): boolean {
  return dropHeadLine(left) === dropHeadLine(right);
}

/**
 * Write the text of an issue that no longer holds the list, with no marker
 * and no hidden line, so nothing takes it for the dashboard again.
 *
 * - Its earlier text stays in the issue's edit history.
 */
export function wordRetired(successor: number | undefined): string {
  return successor === undefined
    ? "This list is no longer updated. The next one opens when a record needs verifying."
    : `This list moved to #${String(successor)}.`;
}

/** Take the line naming the commit the list is as of out of a text. */
function dropHeadLine(body: string): string {
  return body
    .split(LINE_BREAK)
    .filter((line) => !HEAD_LINE.test(line))
    .join("\n");
}

/**
 * Fit the records to the room there is: as many rows as fit, in order, then
 * each diff there's still room for.
 */
function fitEntries(params: {
  /** Every record's part. @example [] */
  entries: readonly Entry[];

  /** How many characters there's room for. @example 59_000 */
  room: number;
}): {
  /** Whether a diff was left out. @example false */
  isDiffLeftOut: boolean;

  /** The records that fit. @example [] */
  listed: readonly Entry[];
} {
  const { entries } = params;
  let { room } = params;
  let count = 0;

  for (const { line, row } of entries) {
    const length = measure([line, row]);

    if (length > room) {
      break;
    }

    room -= length;
    count += 1;
  }

  let isDiffLeftOut = false;
  const listed = entries.slice(0, count).map((entry) => {
    const length = measure(entry.details);

    if (length > room) {
      isDiffLeftOut = true;

      return { ...entry, details: [] };
    }

    room -= length;

    return entry;
  });

  return { isDiffLeftOut, listed };
}

/**
 * Link a file's page at a commit, each name in its path percent-encoded, the
 * parentheses that could end a Markdown link included.
 */
function linkFile(params: {
  /** The commit. @example "e8da3644c0b1e8da3644c0b1e8da3644c0b1e8da" */
  commit: string;

  /** The file, from the repo root. @example "docs/decisions/a.md" */
  path: string;

  /** The repo's page. @example "https://github.com/jjloneman/okf-tools" */
  repoUrl: string;
}): string {
  const { commit, path, repoUrl } = params;
  const encoded = path
    .split("/")
    .map(encodeURIComponent)
    .join("/")
    .replaceAll("(", "%28")
    .replaceAll(")", "%29");

  return `${repoUrl}/blob/${commit}/${encoded}`;
}

/** Count the characters lines take, each with its line break. */
function measure(lines: readonly string[]): number {
  return lines.reduce((total, { length }) => total + length + 1, 0);
}

/**
 * Fold what changed in a record under its row, indented into the row's
 * bullet, in a fence longer than any run of backticks it holds, so no line
 * of it ends the fence or starts at the text's margin.
 */
function wordDetails(params: {
  /**
   * The diff.
   *
   * @example
   * ```ts
   * "@@ -5 +5 @@\n-Body text.\n+New body text.\n"
   * ```
   */
  diff: string;

  /** The record's page. @example "https://github.com/o/r/blob/e8da/a.md" */
  url: string;
}): string[] {
  const { diff, url } = params;
  const lines = diff.trimEnd().split(LINE_BREAK);
  const rest = lines.length - MAX_DIFF_LINES;
  const runs = diff.match(/`+/gu) ?? [];
  const fence = "`".repeat(
    Math.max(MIN_FENCE_LENGTH, ...runs.map(({ length }) => length + 1))
  );

  return [
    "",
    "<details><summary>What changed since then</summary>",
    "",
    `${fence}diff`,
    ...lines.slice(0, MAX_DIFF_LINES),
    fence,
    "",
    ...(rest > 0
      ? [
          `${String(rest)} more ${rest === 1 ? "line isn't" : "lines aren't"} shown. [Read the whole record](${url}).`,
          "",
        ]
      : []),
    "</details>",
    "",
  ].map((line) => (line === "" ? "" : `  ${line}`));
}

/** Word one record's row, what changed in it, and its hidden line. */
function wordEntry(params: {
  /** The commit its line names. @example "e8da3644c0b1e8da3644c0b1" */
  commit: string;

  /** The record. @example `{ blob: "3b18…", path: "docs/a.md", … }` */
  record: WaitingRecord;

  /** The repo's page. @example "https://github.com/jjloneman/okf-tools" */
  repoUrl: string;
}): Entry {
  const { commit, record, repoUrl } = params;
  const { blob, path, refusal, why } = record;
  const code = formatOwnText(path);
  const title =
    record.title === undefined ? undefined : formatOwnTitle(record.title);
  const url = linkFile({ commit, path, repoUrl });
  const name =
    title === undefined ? `[${code}](${url})` : `[${title}](${url}) · ${code}`;
  const refused =
    refusal === undefined
      ? ""
      : ` It can't be verified until this is fixed: ${formatOwnText(refusal)}.`;
  const line: DraftLine = {
    blob,
    commit,
    ...(why.kind === "renew" ? { isRenewal: true } : {}),
    path,
  };

  return {
    details:
      why.kind === "changed" && why.diff !== undefined && why.diff !== ""
        ? wordDetails({ diff: why.diff, url })
        : [],

    // A sign-off never reads a listed line, so it never takes a record it
    // would refuse.
    line:
      refusal === undefined ? formatDraftLine(line) : formatListedLine(line),
    row: `- ${name} · ${wordWhy(why)}${refused}`,
  };
}

/** Word the heading, how many records wait, or that none does. */
function wordHeading(params: {
  /** How many problems there were reading them. @example 0 */
  unread: number;

  /** How many records wait. @example 3 */
  waiting: number;
}): string[] {
  const { unread, waiting } = params;

  if (waiting > 0) {
    return [
      `## 📝 ${String(waiting)} ${waiting === 1 ? "record" : "records"} to verify`,
    ];
  }

  return unread > 0
    ? ["## ⚠️ Some records couldn't be read"]
    : ["## ✅ Every record is verified", "", NONE_WAITING];
}

/** Count the records with no row, when there are any. */
function wordLeftOut(count: number): string[] {
  return count === 0
    ? []
    : [
        "",
        `${String(count)} more ${count === 1 ? "record waits" : "records wait"} than fit here. To see them all, run \`okf status\`.`,
      ];
}

/** Name what couldn't be read, at most a few, with a count of the rest. */
function wordUnread(unread: readonly string[]): string[] {
  if (unread.length === 0) {
    return [];
  }

  const rest = unread.length - MAX_UNREAD;

  return [
    "",
    "**Couldn't read these**, so a record that needs verifying may be missing:",
    "",
    ...unread
      .slice(0, MAX_UNREAD)
      .map(
        (reason) =>
          `- ${formatOwnText(Array.from(reason).slice(0, MAX_UNREAD_LENGTH).join(""))}`
      ),
    ...(rest > 0 ? [`- and ${String(rest)} more`] : []),
  ];
}

/** Word why a record waits, as the sign-off comment's rows do. */
function wordWhy(why: WaitingReason): string {
  switch (why.kind) {
    case "ahead": {
      return `not verified: ${formatOwnText(why.signOff.by)}'s sign-off is dated ahead of the clock, on ${formatDay(why.signOff.at)}.`;
    }

    case "changed": {
      return `not verified: changed since ${formatOwnText(why.signOff.by)} verified it on ${formatDay(why.signOff.at)}.`;
    }

    case "renew": {
      return `verify again: ${formatOwnText(why.signOff.by)} verified it on ${formatDay(why.signOff.at)}, then ${nameCited({ link: () => undefined, paths: why.cited })} changed.`;
    }

    case "unverified": {
      return "not verified: no signer has verified it yet.";
    }
  }
}
