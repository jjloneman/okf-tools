/*
 * What a sign-off from the dashboard says: the comment on the issue for what
 * it wouldn't sign or no longer holds, and the standing pull request's text.
 *
 * - Each path and login is set as code on one line, as the sign-off comment
 *   sets them, so a record's name can't break the layout or ping anyone.
 */

import type { Refusal } from "./sign-off-plan.ts";
import type { StandingSignOff } from "./standing-lines.ts";

import { formatOwnText } from "./draft-wording.ts";

/** Word the comment for a run that couldn't finish what a signer checked. */
export function wordFailure(reason: string): string {
  const isWhole = /[.!?]$/u.test(reason);

  return `**OKF verify from the dashboard**: this run didn't finish. ${reason}${isWhole ? "" : "."}\n\nThe boxes stay checked, and the next update tries again.`;
}

/**
 * Word the comment for one person's records: those they checked that can't
 * be verified, and those they verified that no longer wait to merge.
 */
export function wordRefusals(params: {
  /**
   * The records taken off the pull request, and why, as clauses.
   *
   * @example `[{ path: "docs/a.md", reason: "changed on main" }]`
   */
  dropped: readonly Refusal[];

  /** Whose records they are, by login. @example "jjloneman" */
  login: string;

  /**
   * The records they checked that weren't verified, and why, as clauses.
   *
   * @example `[{ path: "docs/b.md", reason: "isn't a file" }]`
   */
  refused: readonly Refusal[];
}): string {
  const { dropped, login, refused } = params;

  return [
    `**OKF verify for ${formatOwnText(login)}**`,
    ...wordList({ heading: "Not verified:", refusals: refused }),
    ...wordList({
      heading:
        "Taken off the pull request, so check the box again if it's still listed:",
      refusals: dropped,
    }),
  ].join("\n");
}

/** Word the standing pull request's text, naming who verified each record. */
export function wordStandingPull(signOffs: readonly StandingSignOff[]): string {
  const isOne = signOffs.length === 1;

  return [
    `Merge this to finish verifying ${isOne ? "this record" : "these records"}, checked on the dashboard:`,
    "",
    ...signOffs.map(
      ({ login, path }) =>
        `- ${formatOwnText(path)}, verified by ${formatOwnText(login)}`
    ),
    "",
    "- **Don't push to this branch.** It's rebuilt from the dashboard, so anything else on it is lost.",
    "- **A record that changes on the default branch before you merge is taken off,** and goes back on the dashboard.",
    "- **To decline them all, close this.** The next update puts them back on the dashboard.",
  ].join("\n");
}

/** Word a list of records and why, or nothing with none. */
function wordList(params: {
  /** What the list is. @example "Not verified:" */
  heading: string;

  /** The records, and why. @example [] */
  refusals: readonly Refusal[];
}): string[] {
  const { heading, refusals } = params;

  return refusals.length === 0
    ? []
    : [
        "",
        heading,
        "",
        ...refusals.map(
          ({ path, reason }) => `- ${formatOwnText(path)} ${reason}.`
        ),
      ];
}
