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
 * - With boxes on, each row a sign-off would take opens with one to check,
 *   and a record whose sign-off waits on the standing pull request is listed
 *   apart, with no box, so it isn't asked for twice.
 *
 * - Past the length cap, diffs are left out first, then rows with their
 *   hidden lines, so no line names a record the issue doesn't list.
 */

import type {
  DashboardRecords,
  WaitingReason,
  WaitingRecord,
} from "./dashboard-records.ts";

import { encodeLinkPath, formatBox, formatRowName } from "./dashboard-box.ts";
import {
  formatDay,
  formatOwnSigner,
  formatOwnText,
  formatOwnTitle,
} from "./draft-wording.ts";
import { nameCited } from "./sign-off-comment-rows.ts";
import {
  type DraftLine,
  formatDraftLine,
  formatHeadLine,
  formatListedLine,
} from "./sign-off-lines.ts";
import {
  formatStandingLines,
  type Standing,
  type StandingSignOff,
} from "./standing-lines.ts";

/** What the boxes show, when the dashboard has them. */
export type DashboardBoxes = {
  /** What waits on the standing pull request. @example undefined */
  standing: Standing | undefined;

  /**
   * The hidden line of each row whose box stays checked, so a row that names
   * another text or commit is never left checked.
   *
   * @example `new Set(["<!-- okf-draft: docs%2Fa.md 3b18… e8da… -->"])`
   */
  ticked: ReadonlySet<string>;
};

/** One record's part of the issue, before it's fitted to the cap. */
type Entry = {
  /** What changed, folded, as lines; none when there's none. @example [] */
  details: readonly string[];

  /** Whether its sign-off waits to merge. @example false */
  isStanding: boolean;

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

/** How to verify the records listed by their boxes, above the rows. */
const BOX_STEPS: readonly string[] = [
  "**Checking a box says you read that record and it's right.** To verify a record:",
  "",
  "1. Open it and read it.",
  "2. Check its box. Only someone in the okf config's `signers` can.",
  "3. Merge the pull request that then opens or updates. Each record checked here goes on the same one.",
  "",
  "Or run `okf verify` in a terminal, then push.",
];

/** Said when a diff didn't fit. */
const DIFFS_LEFT_OUT =
  "Some changes are too long to show here. To see one, run `okf diff <record>`.";

/** When the list updates, and what an edit does. */
const UPDATES =
  "This list updates on each push to the default branch. Don't edit it: an edit makes the next update open a new issue.";

/** When the list updates, and what an edit of more than a box does. */
const BOX_UPDATES =
  "This list updates on each push to the default branch and each time you check a box. Don't edit anything but the boxes: any other edit makes the next update open a new issue.";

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
   * What the boxes show, or `undefined` for a dashboard with none.
   *
   * @example `{ standing: undefined, ticked: new Set() }`
   */
  boxes: DashboardBoxes | undefined;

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
  const { boxes, commits, records, repoUrl } = params;
  const { head, unread, waiting } = records;
  const words = waiting.map((record) =>
    wordEntry({
      boxes,
      commit: commits.get(record.path) ?? head,
      record,
      repoUrl,
    })
  );
  const open = words.filter(({ isStanding }) => !isStanding);
  const entries = [...open, ...words.filter(({ isStanding }) => isStanding)];
  const steps = boxes === undefined ? STEPS : BOX_STEPS;
  const compose = (parts: {
    /** Whether a diff was left out. @example false */
    isDiffLeftOut: boolean;

    /** The records listed. @example [] */
    listed: readonly Entry[];
  }): string => {
    const rows = (isStanding: boolean): string[] =>
      parts.listed
        .filter((entry) => entry.isStanding === isStanding)
        .flatMap(({ details, row }) => [row, ...details]);

    return [
      ...wordHeading({
        standing: entries.length - open.length,
        unread: unread.length,
        waiting: open.length,
      }),
      ...(open.length === 0 ? [] : ["", ...steps, ""]),
      ...rows(false),
      ...wordStanding({ number: boxes?.standing?.number, rows: rows(true) }),
      ...wordLeftOut(waiting.length - parts.listed.length),
      ...(parts.isDiffLeftOut ? ["", DIFFS_LEFT_OUT] : []),
      ...wordUnread(unread),
      ...(waiting.length + unread.length === 0
        ? []
        : ["", boxes === undefined ? UPDATES : BOX_UPDATES]),
      "",
      ...parts.listed.map(({ line }) => line),
      ...formatStandingLines(boxes?.standing),
      formatHeadLine(head),
      DASHBOARD_MARKER,
    ].join("\n");
  };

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

/** Link a file's page at a commit. */
export function linkFile(params: {
  /** The commit. @example "e8da3644c0b1e8da3644c0b1e8da3644c0b1e8da" */
  commit: string;

  /** The file, from the repo root. @example "docs/decisions/a.md" */
  path: string;

  /** The repo's page. @example "https://github.com/jjloneman/okf-tools" */
  repoUrl: string;
}): string {
  const { commit, path, repoUrl } = params;

  return `${repoUrl}/blob/${commit}/${encodeLinkPath(path)}`;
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
  /** What the boxes show, if it has them. @example undefined */
  boxes: DashboardBoxes | undefined;

  /** The commit its line names. @example "e8da3644c0b1e8da3644c0b1" */
  commit: string;

  /** The record. @example `{ blob: "3b18…", path: "docs/a.md", … }` */
  record: WaitingRecord;

  /** The repo's page. @example "https://github.com/jjloneman/okf-tools" */
  repoUrl: string;
}): Entry {
  const { boxes, commit, record, repoUrl } = params;
  const { blob, path, refusal, why } = record;
  const title =
    record.title === undefined ? undefined : formatOwnTitle(record.title);
  const url = linkFile({ commit, path, repoUrl });
  const name = formatRowName({ path, title, url });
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

  const signOff = boxes?.standing?.signOffs.find(
    (standing) => standing.path === path && standing.blob === blob
  );

  if (signOff !== undefined) {
    return {
      details: [],
      isStanding: true,
      line: formatListedLine(line),
      row: `- ${name} · ${wordSignedOff(signOff)}`,
    };
  }

  const ready = formatDraftLine(line);
  const box =
    boxes === undefined
      ? "- "
      : formatBox({ isTicked: boxes.ticked.has(ready), path });

  return {
    details:
      why.kind === "changed" && why.diff !== undefined && why.diff !== ""
        ? wordDetails({ diff: why.diff, url })
        : [],

    isStanding: false,

    // A sign-off never reads a listed line, so it never takes a record it
    // would refuse.
    line: refusal === undefined ? ready : formatListedLine(line),
    row: `${refusal === undefined ? box : "- "}${name} · ${wordWhy(why)}${refused}`,
  };
}

/** Word the heading, how many records wait, or that none does. */
function wordHeading(params: {
  /** How many records are verified and wait to merge. @example 0 */
  standing: number;

  /** How many problems there were reading them. @example 0 */
  unread: number;

  /** How many records wait to be verified. @example 3 */
  waiting: number;
}): string[] {
  const { standing, unread, waiting } = params;

  if (waiting > 0) {
    return [
      `## 📝 ${String(waiting)} ${waiting === 1 ? "record" : "records"} to verify`,
    ];
  }

  if (standing > 0) {
    return [
      `## ⏳ ${String(standing)} ${standing === 1 ? "record" : "records"} verified, waiting to merge`,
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

/** Word who verified a record whose sign-off waits to merge. */
function wordSignedOff(signOff: StandingSignOff): string {
  return `verified by ${formatOwnText(signOff.login)} on ${formatDay(signOff.at)}.`;
}

/** List the records whose sign-offs wait to merge, when there are any. */
function wordStanding(params: {
  /** The pull request they wait on. @example 512 */
  number: number | undefined;

  /** Their rows. @example ["- [A](…) · `docs/a.md` · verified by `jj` …"] */
  rows: readonly string[];
}): string[] {
  const { number, rows } = params;

  return rows.length === 0
    ? []
    : [
        "",
        `**Verified here.** Merge #${String(number)} to finish:`,
        "",
        ...rows,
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
      return `not verified: ${formatOwnSigner(why.signOff)}'s sign-off is dated ahead of the clock, on ${formatDay(why.signOff.at)}.`;
    }

    case "changed": {
      return `not verified: changed since ${formatOwnSigner(why.signOff)} verified it on ${formatDay(why.signOff.at)}.`;
    }

    case "renew": {
      return `verify again: ${formatOwnSigner(why.signOff)} verified it on ${formatDay(why.signOff.at)}, then ${nameCited({ link: () => undefined, paths: why.cited })} changed.`;
    }

    case "unverified": {
      return "not verified: no signer has verified it yet.";
    }
  }
}
