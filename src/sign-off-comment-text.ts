/*
 * The text of the sign-off comment: its heading and what's waiting, a row
 * per record with why a draft needs verifying again folded under it, the
 * steps, when it's as of, and the hidden lines, written from where each
 * record stands.
 *
 * - The comments job writes it whole; a `/okf leave-draft` run rewrites
 *   only what leaving changes, each record's line and the end of its row,
 *   the heading's waiting count and the line under it, with these same
 *   writers, so the two never word it apart.
 *
 * - A row keeps the start it was written with, its title included, so a
 *   row an older okf-check wrote with its path alone is found and kept as
 *   it is.
 *
 * - A comment an older okf-check wrote, in other words, isn't rewritten:
 *   the run says to ask again once the OKF check has written it anew.
 *
 * - Every record listed gets a line, so the next run still knows it; one no
 *   longer in the pull request names the blob `0`.
 *
 * - Past what GitHub takes, the folded blocks are left out first, then
 *   records, row and line together, so no line names a record the comment
 *   doesn't list; the ones that wait with no line are counted in a line of
 *   their own.
 */

import type { DateTime } from "luxon";

import type { CheckFinding } from "./check-report.ts";
import type { RecordState } from "./sign-off-states.ts";

import {
  DETAILS_END,
  DETAILS_START,
  wordDraftDetails,
} from "./draft-wording.ts";
import { countLinesWaiting, countStatesWaiting } from "./drafts-status.ts";
import { isCheckboxToggle } from "./sign-off-checkbox.ts";
import {
  linkDiff,
  readWaitingRowStart,
  wordRow,
  wordRowEnd,
} from "./sign-off-comment-rows.ts";
import {
  CHECKBOX_STEP,
  COMMENT_STEP,
  joinLogins,
  NONE_WAITING,
  OR_COMMENT,
  readWaitingHeading,
  readWaitingLogins,
  wordHeading,
  wordSteps,
  wordWaiting,
} from "./sign-off-comment-steps.ts";
import {
  type DraftLine,
  formatDraftLine,
  formatHeadLine,
  formatListedLine,
  formatUnreachableLine,
  type LeftBy,
  readDraftLines,
} from "./sign-off-lines.ts";
import { isLeftLine } from "./sign-off-plan.ts";

/** How the comment writes the time it saw every record settled. */
const TIME_FORMAT = "LLLL d, yyyy, HH:mm 'UTC'";

/**
 * The most a comment's text holds before rows are left out, under GitHub's
 * cap, with room for the lines around the rows and for `/okf leave-draft`
 * to lengthen rows later.
 */
const MAX_BODY_LENGTH = 60_000;

/** What the line that says when the comment is as of says after the link. */
const AS_OF_TAIL = ". Updates on each CI run.";

/** The link to the head the comment is as of, as a pattern's source. */
const AS_OF_HEAD = String.raw`\[\S+\]\((?<url>\S+)\/commits\/[0-9a-f]+\)`;

/** `AS_OF_TAIL`, as a pattern's source. */
const AS_OF_TAIL_SOURCE = String.raw`\. Updates on each CI run\.`;

/** The line that says when the comment is as of, with the head's link. */
const AS_OF_LINK = new RegExp(
  `^As of ${AS_OF_HEAD}${AS_OF_TAIL_SOURCE}$`,
  "mu"
);

/** The blob a line names for a record no longer in the pull request. */
const REMOVED_BLOB = "0";

/** The most characters GitHub takes in a comment's text. */
export const GITHUB_COMMENT_LIMIT = 65_536;

/** The hidden line that ends the comment, by which a later run finds it. */
export const MARKER = "<!-- okf-check: sign-off-comment -->";

/**
 * A comment's text without the folded blocks under its rows, each with the
 * blank line after it, for a `/okf leave-draft` edit that would otherwise
 * grow past what GitHub takes.
 *
 * - A record's own text can't forge the block's last line, since the
 *   reason's `<` is escaped and its lines are indented deeper.
 */
export function dropDetails(body: string): string {
  const start = `  ${DETAILS_START}`;
  const end = `  ${DETAILS_END}`;
  const kept: string[] = [];
  let isInside = false;
  let isAfter = false;

  for (const text of body.split("\n")) {
    if (text === start) {
      isInside = true;
    } else if (isInside) {
      isInside = text !== end;
      isAfter = !isInside;
    } else if (isAfter && text === "") {
      isAfter = false;
    } else {
      isAfter = false;
      kept.push(text);
    }
  }

  return kept.join("\n");
}

/**
 * Read the pull request's page from the link to the head the comment is as
 * of, or `undefined` when it lists no draft, or an older okf-check wrote it.
 */
export function readPullUrl(body: string): string | undefined {
  return AS_OF_LINK.exec(body)?.groups?.url;
}

/**
 * Rewrite a comment for records a `/okf leave-draft` run left: each one's
 * line gains its `left` token and its row says who left it, and the
 * heading's waiting count, and the line under it, drop to match the lines.
 *
 * - The pull request's page is read from the link to the head the comment
 *   is as of, so each row is found as the run that wrote it linked it.
 *
 * - The signers are read back from the line under the heading, which must
 *   be the one this module writes for the heading's count.
 *
 * @returns the new text, or `undefined` when a record's ready line or row,
 * the heading or the line under it, isn't there as this module writes them,
 * as in a comment an older okf-check wrote.
 */
export function rewriteLeft(params: {
  /** The comment's text now. @example "## 📝 1 draft to verify…" */
  body: string;

  /**
   * Who left each record, by path.
   *
   * @example `new Map([["docs/a.md", { commentId: 9, login: "jjloneman" }]])`
   */
  left: ReadonlyMap<string, LeftBy>;
}): string | undefined {
  const { body, left } = params;
  const read = readDraftLines(body);
  const pullUrl = readPullUrl(body);
  const texts = body.split("\n");

  // The heading opens the comment, and the line under it follows a blank
  // line; a slice reads either as empty when the text is too short.
  const heading = texts.slice(0, 1).join("");
  const status = texts.slice(2, 3).join("");
  const before = readWaitingHeading(heading);

  if (!read.isOk || pullUrl === undefined || before === undefined) {
    return undefined;
  }

  const isBlocked = [...read.value.lines.values()].some(
    (line) => line.isBlocked === true
  );
  const logins = readWaitingLogins({
    isBlocked,
    text: status,
    waiting: before,
  });

  if (logins === false) {
    return undefined;
  }

  const lines = new Map(read.value.lines);

  for (const [path, leftBy] of left) {
    const line = lines.get(path);

    if (line === undefined) {
      return undefined;
    }

    const files = new Map([[path, line.blob]]);
    const starts = texts.map((text) =>
      readWaitingRowStart({ files, path, pullUrl, text })
    );
    const lineAt = texts.indexOf(formatDraftLine(line));
    const rowAt = starts.findIndex((start) => start !== undefined);
    const start = starts[rowAt];

    if (lineAt === -1 || start === undefined) {
      return undefined;
    }

    const leftLine = { ...line, left: leftBy };

    lines.set(path, leftLine);
    texts[lineAt] = formatDraftLine(leftLine);

    // The row keeps its start, the title included, which no line holds.
    texts[rowAt] = `${start}${wordRowEnd({
      pullUrl,
      record: { left: leftBy, path, state: "draft" },
    })}`;
  }

  const waiting = countLinesWaiting({ ...read.value, lines });

  if (waiting === undefined) {
    return undefined;
  }

  texts[0] = wordHeading(waiting);
  texts[2] = wordStatus({ isBlocked, logins, waiting });

  // The checkbox goes once `/okf verify all` has nothing left to verify.
  return (
    [...lines.values()].every(isLeftLine) ? dropCheckbox(texts) : texts
  ).join("\n");
}

/**
 * Word the comment: a heading and what's waiting, a row per record with
 * why a draft needs verifying again folded under it, how to verify when a
 * record needs it, when it's as of, the hidden lines, and the marker.
 *
 * - Past what GitHub takes, every folded block is left out first; then
 *   records are left out, row and line together, and counted, so no line
 *   names a record the comment doesn't list.
 */
export function wordSignOffComment(params: {
  /** The head commit the run checked. @example "e8da3644c0b1" */
  commitId: string;

  /**
   * The drafts `okf check` reported, whose facts each row folds under it.
   *
   * @example `[{ code: "T001", path: "docs/a.md", … }]`
   */
  drafts: readonly CheckFinding[];

  /** Each changed file's blob. @example `new Map([["docs/a.md", "3b1…"]])` */
  files: ReadonlyMap<string, string>;

  /**
   * Whether to offer the checkbox that verifies every draft listed as not
   * verified, from `--sign-off-checkbox`; it shows only while someone can
   * verify and `/okf verify all` would verify a record the comment lists.
   *
   * @example true
   */
  hasCheckbox: boolean;

  /** Whether the repo blocks drafts. @example false */
  isBlocked: boolean;

  /**
   * The line for a record, at its blob: an `okf-draft` line for one ready
   * to verify or left by `/okf leave-draft`, and an `okf-listed` one
   * otherwise.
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

  /**
   * Each record's `title` at the head, by path, for the records the diff
   * holds that have one; a record with none starts its row with its path.
   *
   * @example `new Map([["docs/a.md", "How rows are worded"]])`
   */
  titles: ReadonlyMap<string, string>;
}): string {
  const { commitId, drafts, files, hasCheckbox, isBlocked, lineFor } = params;
  const { now, pullUrl, signers, states, titles } = params;
  const findings = new Map(
    drafts.flatMap((finding) =>
      finding.code === "T001" ? [[finding.path, finding] as const] : []
    )
  );
  const logins = joinLogins(signers);
  const canTick = hasCheckbox && logins !== undefined;
  const total = states.filter(({ state }) =>
    ["behind", "draft", "elsewhere", "renew", "sign-off"].includes(state)
  ).length;
  const isReady = (record: RecordState): boolean =>
    record.state === "sign-off" ||
    record.state === "draft" ||
    record.state === "renew";
  const signable = states.filter(isReady).length;
  const renewals = states.filter(({ state }) => state === "renew").length;
  const waiting = countStatesWaiting({ isBlocked, states });
  const at = `[\`${commitId.slice(0, 7)}\`](${pullUrl}/commits/${commitId})`;
  const time = now.toUTC().setLocale("en-US").toFormat(TIME_FORMAT);
  const status =
    total === 0
      ? `✅ **Nothing to verify** at ${at}, checked ${time}.`
      : wordStatus({ isBlocked, logins, waiting });
  const asOf = total === 0 ? [] : ["", `As of ${at}${AS_OF_TAIL}`];
  const records = states.map((record) => {
    const { path } = record;
    const blob = readLineBlob({ files, record });
    const format = isReady(record) ? formatDraftLine : formatListedLine;
    const left = record.state === "draft" ? record.left : undefined;
    const isRenewal = record.state === "renew" || record.state === "renewed";
    const finding = findings.get(path);
    const title = titles.get(path);
    const details =
      finding === undefined
        ? []
        : wordDraftDetails({
            diffUrl: (cited) => linkDiff({ files, path: cited, pullUrl }),
            finding,
          });

    return {
      // Indented under the row, with a blank line after, so the block ends
      // before the next row starts.
      details: details.map((text) => (text === "" ? "" : `  ${text}`)),
      line:
        blob === undefined
          ? undefined
          : format(
              lineFor({
                blob,
                ...(isRenewal ? { isRenewal } : {}),
                ...(left === undefined ? {} : { left }),
                path,
              })
            ),
      record,
      row: wordRow({
        ...(finding?.draft === undefined ? {} : { draft: finding.draft }),
        files,
        pullUrl,
        record,
        ...(title === undefined ? {} : { title }),
      }),
    };
  });
  const rowsOf = (
    record: (typeof records)[number],
    hasDetails: boolean
  ): string[] =>
    hasDetails && record.details.length > 0
      ? [record.row, ...record.details, ""]
      : [record.row];
  const compose = (kept: typeof records, hasDetails: boolean): string => {
    const cut = records.length - kept.length;
    const more =
      cut === 0 ? [] : [`- …and ${String(cut)} more, left out for length.`];

    /*
     * The lines `countLinesWaiting` counts, so the two counts add up; they
     * are also the lines `/okf verify all` verifies, so the checkbox shows
     * only while it would verify one.
     */
    const lined = kept.filter(
      ({ line, record }) =>
        line !== undefined &&
        (record.state === "sign-off" || (record.state === "draft" && isBlocked))
    ).length;
    const renewing = kept.filter(
      ({ line, record }) => line !== undefined && record.state === "renew"
    ).length;
    const steps =
      signable === 0
        ? []
        : wordSteps({
            hasCheckbox: canTick && lined + renewing > 0,
            isBlocked,
            logins,
            renewals,
            signable,
          });

    return [
      wordHeading(waiting),
      "",
      status,
      "",
      ...kept.flatMap((record) => rowsOf(record, hasDetails)),
      ...more,
      ...steps,
      ...asOf,
      "",
      ...kept.flatMap(({ line }) => line ?? []),
      formatHeadLine(commitId),
      formatUnreachableLine(waiting - lined),
      MARKER,
    ].join("\n");
  };

  /*
   * Room for the records beside the rest, its count of those left out and
   * the checkbox in place of the plain step, as long as they can be; each
   * row, block and line adds its line breaks.
   */
  const room =
    MAX_BODY_LENGTH -
    compose([], false).length -
    (canTick
      ? CHECKBOX_STEP.join("\n").length - COMMENT_STEP.join("\n").length
      : 0);
  const fit = (hasDetails: boolean): typeof records => {
    const kept: typeof records = [];
    let used = 0;

    for (const record of records) {
      used +=
        rowsOf(record, hasDetails).join("\n").length +
        1 +
        (record.line === undefined ? 0 : record.line.length + 1);

      if (used > room) {
        break;
      }

      kept.push(record);
    }

    return kept;
  };
  const withDetails = fit(true);

  return withDetails.length === records.length
    ? compose(withDetails, true)
    : compose(fit(false), false);
}

/**
 * A comment's lines with its checkbox step, checked or not, in place of
 * the plain step to post a comment.
 */
function dropCheckbox(texts: readonly string[]): readonly string[] {
  const end = texts.indexOf(OR_COMMENT) + 1;
  const start = end - CHECKBOX_STEP.length;

  return start >= 0 &&
    isCheckboxToggle({
      after: texts.slice(start, end).join("\n"),
      before: CHECKBOX_STEP.join("\n"),
    })
    ? [...texts.slice(0, start), ...COMMENT_STEP, ...texts.slice(end)]
    : texts;
}

/**
 * The blob a record's hidden line names: its blob in the diff, `0` for a
 * record no longer in the pull request, or none for a draft outside it.
 */
function readLineBlob(params: {
  /** Each changed file's blob. @example `new Map([["docs/a.md", "3b1…"]])` */
  files: ReadonlyMap<string, string>;

  /** The record's state. @example `{ path: "docs/a.md", state: "draft", … }` */
  record: RecordState;
}): string | undefined {
  const { files, record } = params;

  switch (record.state) {
    case "behind": {
      return undefined;
    }

    case "removed": {
      return REMOVED_BLOB;
    }

    case "renew":
    case "sign-off": {
      return record.blob;
    }

    // A renewal outside the diff keeps its line as no longer in it does, so
    // the next run still lists it once.
    case "renewed": {
      return files.get(record.path) ?? REMOVED_BLOB;
    }

    default: {
      return files.get(record.path);
    }
  }
}

/**
 * Word the line under the heading of a comment that lists drafts: who
 * needs to verify the ones waiting, or that none waits.
 */
function wordStatus(params: {
  /** Whether the repo blocks drafts. @example false */
  isBlocked: boolean;

  /** The signers' logins, joined, or none. @example "`jj`" */
  logins: string | undefined;

  /** How many drafts wait. @example 1 */
  waiting: number;
}): string {
  return params.waiting === 0 ? NONE_WAITING : wordWaiting(params);
}
