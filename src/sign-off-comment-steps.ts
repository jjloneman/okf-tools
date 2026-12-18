/*
 * The sign-off comment's words around its rows: the heading and the line
 * under it, which say what's waiting, and the steps that verify a draft or
 * leave it as one.
 *
 * - The heading counts the drafts waiting, and the line under it says who
 *   needs to verify them; a `/okf leave-draft` run rewrites both with these
 *   same writers, reading the signers back from the line.
 *
 * - The steps count the drafts the comment's commands act on, the waiting
 *   and the left alike, so leaving one never changes them.
 */

import { formatOwnText } from "./draft-wording.ts";
import { formatCheckboxLine } from "./sign-off-checkbox.ts";

/** The heading of a comment with nothing waiting. */
const SETTLED_HEADING = "## 📝 Draft records";

/** The line under the heading while drafts are listed but none waits. */
export const NONE_WAITING =
  "✅ **Nothing blocks this pull request from merging.**";

/** The line that leads to the commands once the checkbox is offered. */
export const OR_COMMENT = "**Or post a comment:**";

/** The steps' start with the checkbox, unchecked, each after a blank line. */
export const CHECKBOX_STEP: readonly string[] = [
  "",
  formatCheckboxLine(false),
  "",
  OR_COMMENT,
];

/** The steps' start with no checkbox, after a blank line. */
export const COMMENT_STEP: readonly string[] = [
  "",
  "**To verify, post a comment:**",
];

/** What the line under the heading says before who needs to verify. */
const NEEDS_VERIFY = " needs to verify ";

/** A heading that counts the drafts waiting. */
const WAITING_HEADING = /^## 📝 (?<count>[1-9][0-9]*) drafts? to verify$/u;

/**
 * Join the signers' logins, each set as code, as "`a`, `b` or `c`", or
 * `undefined` when there are none.
 */
export function joinLogins(logins: readonly string[]): string | undefined {
  const codes = logins.map((login) => formatOwnText(login));
  const last = codes.pop();

  if (last === undefined) {
    return undefined;
  }

  return codes.length === 0 ? last : `${codes.join(", ")} or ${last}`;
}

/**
 * Read how many drafts a heading counts as waiting, or `undefined` when it
 * counts none, as this module writes it.
 */
export function readWaitingHeading(heading: string): number | undefined {
  const count = WAITING_HEADING.exec(heading)?.groups?.count;

  return count === undefined ? undefined : Number(count);
}

/**
 * Read the signers the line under the heading names, as it joined them,
 * and check the line is the one this module writes for that many drafts.
 *
 * @returns the joined logins, `undefined` for a line that names none, or
 * `false` when it isn't the line this module writes.
 */
export function readWaitingLogins(params: {
  /** Whether the repo blocks drafts. @example false */
  isBlocked: boolean;

  /** The line under the heading. @example "`jj` needs to verify it, …" */
  text: string;

  /** How many drafts its heading counts. @example 1 */
  waiting: number;
}): false | string | undefined {
  const { isBlocked, text, waiting } = params;
  const at = text.indexOf(NEEDS_VERIFY);
  const logins = at === -1 ? undefined : text.slice(0, at);

  return wordWaiting({ isBlocked, logins, waiting }) === text ? logins : false;
}

/** Word the heading: how many drafts wait, or none. */
export function wordHeading(waiting: number): string {
  if (waiting === 0) {
    return SETTLED_HEADING;
  }

  return `## 📝 ${String(waiting)} ${waiting === 1 ? "draft" : "drafts"} to verify`;
}

/**
 * Word the steps under the rows: what verifying says, then how to verify
 * from the conversation, with the checkbox when it's offered, how to leave
 * drafts when the repo lets them merge, and the terminal.
 */
export function wordSteps(params: {
  /** Whether to offer the checkbox. @example true */
  hasCheckbox: boolean;

  /** Whether the repo blocks drafts. @example false */
  isBlocked: boolean;

  /** The signers' logins, joined, or none. @example "`jj`" */
  logins: string | undefined;

  /**
   * How many of those are signed-off records to verify again, which no one
   * leaves as drafts; absent means none.
   *
   * @example 1
   */
  renewals?: number;

  /** How many records the commands act on. @example 2 */
  signable: number;
}): string[] {
  const { hasCheckbox, isBlocked, logins, renewals = 0, signable } = params;
  const noun = renewals === 0 ? "draft" : "record";
  const drafts = signable - renewals;
  const lead = [
    "",
    signable === 1
      ? `**Verifying says you read it and it's right.** It adds your name to the ${noun} in a commit on this branch.`
      : `**Verifying says you read them and they're right.** It adds your name to each ${noun} in a commit on this branch.`,
  ];

  if (logins === undefined) {
    return [
      ...lead,
      "",
      "**To verify,** run `okf verify` in a terminal and push.",
    ];
  }

  // A blocked draft can't merge as a draft, so it gets no way to leave one,
  // and a renewal is no draft to leave.
  const leaveDraft =
    isBlocked || drafts === 0
      ? []
      : [
          "",
          `**To merge ${nameDrafts({ drafts, renewals })} on purpose,** post this, with why on the next lines:`,
          "",
          "```text",
          "/okf leave-draft all",
          "```",
        ];

  return [
    ...lead,
    ...(hasCheckbox ? CHECKBOX_STEP : COMMENT_STEP),
    "",
    "```text",
    "/okf verify all",
    "```",
    ...leaveDraft,
    "",
    `- **For some ${noun}s,** put their paths in place of \`all\`, split by commas.`,
    "- **In a terminal,** run `okf verify` and push.",
  ];
}

/**
 * Word the line under the heading while drafts wait: who needs to verify
 * them, or leave them as drafts, before the pull request can merge.
 */
export function wordWaiting(params: {
  /** Whether the repo blocks drafts. @example false */
  isBlocked: boolean;

  /** The signers' logins, joined, or none. @example "`jj` or `ann`" */
  logins: string | undefined;

  /** How many drafts wait. @example 1 */
  waiting: number;
}): string {
  const { isBlocked, logins, waiting } = params;
  const isOne = waiting === 1;
  const it = isOne ? "it" : "them";
  const who =
    logins === undefined
      ? `Verify ${it} in a terminal`
      : `${logins}${NEEDS_VERIFY}${it}`;
  const leave =
    isBlocked || logins === undefined
      ? ""
      : `, or leave ${isOne ? "it as a draft" : "them as drafts"},`;
  const blocked = isBlocked
    ? `; this repo blocks drafts with \`drafts: block\` in its okf config, so ${isOne ? "it can't merge as a draft" : "they can't merge as drafts"}`
    : "";

  return `${who}${leave} before this pull request can merge${blocked}. Until then the \`⏳ OKF drafts\` check fails.`;
}

/**
 * Name the drafts a `/okf leave-draft all` step leaves, as "it as a draft",
 * or "the drafts as drafts" beside records to verify again.
 */
function nameDrafts(params: {
  /** How many drafts it leaves. @example 2 */
  drafts: number;

  /** How many records to verify again are listed too. @example 1 */
  renewals: number;
}): string {
  const { drafts, renewals } = params;

  if (drafts === 1) {
    return renewals === 0 ? "it as a draft" : "the draft as a draft";
  }

  return renewals === 0 ? "them as drafts" : "the drafts as drafts";
}
