/*
 * The text of the sign-off comment: its summary, a row per record with why
 * a draft needs a sign-off folded under it, the steps, and the hidden lines,
 * written from where each record stands.
 *
 * - The comments job writes it whole; a `/okf leave-draft` run rewrites
 *   only what leaving changes, each record's line and row and the summary's
 *   waiting count, with these same writers, so the two never word it apart.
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

import { createHash } from "node:crypto";

import type { CheckFinding } from "./check-engine.ts";
import type { RecordState } from "./sign-off-states.ts";

import {
  DETAILS_END,
  DETAILS_START,
  formatOwnText,
  wordDraftDetails,
} from "./draft-wording.ts";
import { countLinesWaiting, countStatesWaiting } from "./drafts-status.ts";
import { formatCheckboxLine, isCheckboxToggle } from "./sign-off-checkbox.ts";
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

/** Joins the signers' logins, as "a, b, and c". */
const LIST_FORMAT = new Intl.ListFormat("en-US", { type: "conjunction" });

/**
 * The most a comment's text holds before rows are left out, under GitHub's
 * cap, with room for the lines around the rows and for `/okf leave-draft`
 * to lengthen rows later.
 */
const MAX_BODY_LENGTH = 60_000;

/** How the summary of a comment with drafts opens, as a pattern's source. */
const SUMMARY_LEAD = String.raw`\*\*[0-9]+ draft records?\*\*, `;

/** The summary's waiting count, which a leave-draft run rewrites. */
const SUMMARY_WAITING = new RegExp(
  `^(?<lead>${SUMMARY_LEAD})[0-9]+(?<tail> waiting for a sign-off, )`,
  "mu"
);

/** The summary's link to the head, whose page is the pull request's. */
const SUMMARY_LINK = new RegExp(
  String.raw`^${SUMMARY_LEAD}.*\]\((?<url>\S+)\/commits\/[0-9a-f]+\)\.$`,
  "mu"
);

/** What the checkbox step says before the box. */
const CHECKBOX_NOTE =
  "**To sign off every ready record,** tick this box in a web browser. The GitHub mobile app can't, so post `/okf verify all` there.";

/** The blob a line names for a record no longer in the pull request. */
const REMOVED_BLOB = "0";

/** The checkbox step, unticked, with the blank line before it. */
const CHECKBOX_STEP: readonly string[] = [
  "",
  CHECKBOX_NOTE,
  "",
  formatCheckboxLine(false),
];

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
 * Read the pull request's page from the summary's link to the head, or
 * `undefined` when the comment has no draft to sum up.
 */
export function readPullUrl(body: string): string | undefined {
  return SUMMARY_LINK.exec(body)?.groups?.url;
}

/**
 * Rewrite a comment for records a `/okf leave-draft` run left: each one's
 * line gains its `left` token and its row says who left it, and the
 * summary's waiting count drops to match the lines.
 *
 * - The pull request's page is read from the summary's link to the head, so
 *   each row is matched as the run that wrote it worded it.
 *
 * @returns the new text, or `undefined` when a record's ready line or row,
 * or the summary, isn't there as this module writes them.
 */
export function rewriteLeft(params: {
  /** The comment's text now. @example "## 📝 Draft records…" */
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

  if (!read.isOk || pullUrl === undefined) {
    return undefined;
  }

  const lines = new Map(read.value.lines);
  const replacements = new Map<string, string>();
  const wanted: (readonly string[])[] = [];

  for (const [path, leftBy] of left) {
    const line = lines.get(path);

    if (line === undefined) {
      return undefined;
    }

    const files = new Map([[path, line.blob]]);
    const row = (record: RecordState): string =>
      wordRow({ files, pullUrl, record });
    const leftLine = { ...line, left: leftBy };
    const leftRow = row({
      isChanged: false,
      left: leftBy,
      path,
      state: "draft",
    });

    // A ready row reads the same either way but for whether it changed.
    const rows = [false, true].map((isChanged) =>
      row({ blob: line.blob, isChanged, path, state: "sign-off" })
    );

    lines.set(path, leftLine);
    replacements.set(formatDraftLine(line), formatDraftLine(leftLine));
    wanted.push([formatDraftLine(line)], rows);

    for (const text of rows) {
      replacements.set(text, leftRow);
    }
  }

  const waiting = countLinesWaiting({ ...read.value, lines });
  const texts = body.split("\n");

  if (
    waiting === undefined ||
    !SUMMARY_WAITING.test(body) ||
    !wanted.every((options) => options.some((text) => texts.includes(text)))
  ) {
    return undefined;
  }

  const rewritten = texts.map((text) => replacements.get(text) ?? text);

  // The checkbox goes once `/okf verify all` has nothing left to sign.
  return (
    [...lines.values()].every(isLeftLine) ? dropCheckbox(rewritten) : rewritten
  )
    .join("\n")
    .replace(
      SUMMARY_WAITING,
      (_match, lead: string, tail: string) => `${lead}${String(waiting)}${tail}`
    );
}

/**
 * Word the comment: a heading, where things stand, a row per record with
 * why a draft needs a sign-off folded under it, how to sign off when a
 * record needs it, the hidden lines, and the marker.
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
   * Whether to offer the checkbox that signs off every record listed as
   * ready, from `--sign-off-checkbox`; it shows only while someone can sign
   * and `/okf verify all` would sign a record the comment lists.
   *
   * @example true
   */
  hasCheckbox: boolean;

  /** Whether the repo blocks drafts. @example false */
  isBlocked: boolean;

  /**
   * The line for a record, at its blob: an `okf-draft` line for one ready
   * to sign off or left by `/okf leave-draft`, and an `okf-listed` one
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
}): string {
  const { commitId, drafts, files, hasCheckbox, isBlocked, lineFor } = params;
  const { now, pullUrl, signers, states } = params;
  const findings = new Map(drafts.map((finding) => [finding.path, finding]));
  const canTick = hasCheckbox && signers.length > 0;
  const total = states.filter(({ state }) =>
    ["draft", "elsewhere", "sign-off"].includes(state)
  ).length;
  const isReady = (record: RecordState): boolean =>
    record.state === "sign-off" || record.state === "draft";
  const signable = states.filter(isReady).length;
  const waiting = countStatesWaiting({ isBlocked, states });
  const at = `[\`${commitId.slice(0, 7)}\`](${pullUrl}/commits/${commitId})`;
  const time = now.toUTC().setLocale("en-US").toFormat(TIME_FORMAT);
  const summary =
    total === 0
      ? `✅ **Nothing is waiting for a sign-off** at ${at}, checked ${time}.`
      : `**${String(total)} draft ${total === 1 ? "record" : "records"}**, ${String(waiting)} waiting for a sign-off, ${String(signable)} ready to sign off here, as of ${at}.`;
  const steps =
    signable === 0 ? [] : ["", ...wordSignOffSteps({ isBlocked, signers })];
  const records = states.map((record) => {
    const { path } = record;
    const blob = readLineBlob({ files, record });
    const format = isReady(record) ? formatDraftLine : formatListedLine;
    const left = record.state === "draft" ? record.left : undefined;
    const finding = findings.get(path);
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
              lineFor({ blob, ...(left === undefined ? {} : { left }), path })
            ),
      record,
      row: wordRow({ files, pullUrl, record }),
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
     * are also the lines `/okf verify all` signs, so the checkbox shows
     * only while it would sign one.
     */
    const lined = kept.filter(
      ({ line, record }) =>
        line !== undefined &&
        isReady(record) &&
        (record.state === "sign-off" || isBlocked)
    ).length;

    return [
      "## 📝 Draft records",
      "",
      summary,
      "",
      ...kept.flatMap((record) => rowsOf(record, hasDetails)),
      ...more,
      ...(canTick && lined > 0 ? CHECKBOX_STEP : []),
      ...steps,
      "",
      ...kept.flatMap(({ line }) => line ?? []),
      formatHeadLine(commitId),
      formatUnreachableLine(waiting - lined),
      MARKER,
    ].join("\n");
  };

  /*
   * Room for the records beside the rest, its count of those left out and
   * the checkbox as long as they can be; each row, block and line adds its
   * line breaks.
   */
  const room =
    MAX_BODY_LENGTH -
    compose([], false).length -
    (canTick ? CHECKBOX_STEP.join("\n").length + 1 : 0);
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

/** A comment's lines without its checkbox step, ticked or not. */
function dropCheckbox(texts: readonly string[]): readonly string[] {
  const start =
    texts.indexOf(CHECKBOX_NOTE) - CHECKBOX_STEP.indexOf(CHECKBOX_NOTE);
  const end = start + CHECKBOX_STEP.length;

  return texts.includes(CHECKBOX_NOTE) &&
    isCheckboxToggle({
      after: texts.slice(start, end).join("\n"),
      before: CHECKBOX_STEP.join("\n"),
    })
    ? [...texts.slice(0, start), ...texts.slice(end)]
    : texts;
}

/**
 * Where a file is in the pull request's diff, or nothing when the diff
 * doesn't hold it.
 */
function linkDiff(params: {
  /** Each changed file's blob. @example `new Map([["docs/a.md", "3b1…"]])` */
  files: ReadonlyMap<string, string>;

  /** The file, from the repo root. @example "docs/a.md" */
  path: string;

  /** The pull request's page. @example "https://github.com/o/r/pull/1" */
  pullUrl: string;
}): string | undefined {
  const { files, path, pullUrl } = params;

  // GitHub anchors each file of a pull request's diff by its path's SHA-256.
  const hash = createHash("sha256").update(path).digest("hex");

  return files.has(path) ? `${pullUrl}/files#diff-${hash}` : undefined;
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
  const code = formatOwnText(params.path);
  const url = linkDiff(params);

  return url === undefined ? code : `[${code}](${url})`;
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

  if (record.state === "sign-off") {
    return record.blob;
  }

  return record.state === "removed" ? REMOVED_BLOB : files.get(record.path);
}

/** Word one record's row: its path, then where it stands. */
function wordRow(params: {
  /** Each changed file's blob. @example `new Map([["docs/a.md", "3b1…"]])` */
  files: ReadonlyMap<string, string>;

  /** The pull request's page. @example "https://github.com/o/r/pull/1" */
  pullUrl: string;

  /** The record's state. @example `{ path: "docs/a.md", state: "sign-off", … }` */
  record: RecordState;
}): string {
  const { files, pullUrl, record } = params;
  const { path } = record;
  const left =
    record.state === "draft"
      ? `left as a draft by ${formatOwnText(record.left.login)} ([comment](${pullUrl}#issuecomment-${String(record.left.commentId)})). To sign it off anyway: ${formatOwnText(`/okf verify ${path}`)}.`
      : "";
  const states: Record<RecordState["state"], string> = {
    draft: left,
    elsewhere:
      "not changed by this pull request, so sign it off in a terminal: run `okf verify` and push.",
    removed: "no longer in this pull request.",
    settled: "✅ no longer a draft.",
    "sign-off": record.isChanged
      ? "needs a new sign-off."
      : "needs a sign-off.",
  };

  return `- ${linkRecord({ files, path, pullUrl })} · ${states[record.state]}`;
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
      "**To sign off,** run `okf verify` in a terminal and push. Each CI run updates this comment.",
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
        "**To leave them as drafts instead,** post this as a new comment, with why on the next lines if it helps. To leave some, name them in place of `all`, split by commas.",
        "",
        "```text",
        "/okf leave-draft all",
        "```",
      ];
  const update = isBlocked
    ? "Each CI run updates this comment."
    : "Each CI run updates this comment, and so does `/okf leave-draft`, right away.";

  return [
    "**To sign off,** post this as a new comment, with nothing before it. To sign off some, name them in place of `all`, split by commas, or run `okf verify` in a terminal and push.",
    "",
    "```text",
    "/okf verify all",
    "```",
    ...leaveDraft,
    "",
    `**Who can:** ${logins}, with write access to this repo.`,
    "",
    update,
    ...blocked,
  ];
}
