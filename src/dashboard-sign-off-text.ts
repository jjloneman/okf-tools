/*
 * What a sign-off from the dashboard says: the comment on the issue for what
 * it wouldn't sign or no longer holds, and the standing pull request's text.
 *
 * - Each path and login is set as code on one line, as the sign-off comment
 *   sets them, so a record's name can't break the layout or ping anyone.
 *
 * - Each list is numbered, and each path links to its record at the commit
 *   the records were read at, as the dashboard's rows link, so a phone can
 *   count them and open one; a record deleted at that commit isn't linked.
 */

import type { Refusal } from "./sign-off-plan.ts";
import type { StandingSignOff } from "./standing-lines.ts";

import { linkFile } from "./dashboard-text.ts";
import { formatOwnText } from "./draft-wording.ts";

/** Write a record's path as the text shows it: linked, or as code alone. */
type NameRecord = (path: string) => string;

/** Where each record's link goes. */
type RecordPages = {
  /**
   * The commit the records were read at.
   *
   * @example "4c2a9f0e8b1d4c2a9f0e8b1d4c2a9f0e8b1d4c2a"
   */
  commit: string;

  /** The repo's page. @example "https://github.com/jjloneman/okf-tools" */
  repoUrl: string;
};

/**
 * The most a text holds with its links, under GitHub's 65,536-character cap
 * on a pull request's or a comment's text (`GITHUB_COMMENT_LIMIT`), with
 * room for the lines around the lists.
 */
const MAX_LINKED_LENGTH = 60_000;

/** Word the comment for a run that couldn't finish what a signer checked. */
export function wordFailure(reason: string): string {
  const isWhole = /[.!?]$/u.test(reason);

  return `**OKF verify from the dashboard**: this run didn't finish. ${reason}${isWhole ? "" : "."}\n\nThe boxes stay checked, and the next update tries again.`;
}

/**
 * Word the comment for one person's records: those they checked that can't
 * be verified, and those they verified that no longer wait to merge.
 */
export function wordRefusals(
  params: {
    /**
     * The records taken off the pull request, and why, as clauses.
     *
     * @example `[{ path: "docs/a.md", reason: "changed on main" }]`
     */
    dropped: readonly Refusal[];

    /**
     * The records that are files at `commit`; any other, deleted since, is
     * named without a link, which would open nothing.
     *
     * @example `new Set(["docs/a.md"])`
     */
    files: ReadonlySet<string>;

    /** Whose records they are, by login. @example "jjloneman" */
    login: string;

    /**
     * The records they checked that weren't verified, and why, as clauses.
     *
     * @example `[{ path: "docs/b.md", reason: "isn't a file" }]`
     */
    refused: readonly Refusal[];
  } & RecordPages
): string {
  const { dropped, files, login, refused, ...pages } = params;

  return fitLinks({
    pages,
    word: (link) => {
      const name: NameRecord = (path) =>
        files.has(path) ? link(path) : formatOwnText(path);

      return [
        `**OKF verify for ${formatOwnText(login)}**`,
        ...wordList({ heading: "Not verified:", name, refusals: refused }),
        ...wordList({
          heading:
            "Taken off the pull request, so check the box again if it's still listed:",
          name,
          refusals: dropped,
        }),
      ].join("\n");
    },
  });
}

/**
 * Word the standing pull request's text: how many records it verifies, then
 * each signer's records, numbered, under their login.
 */
export function wordStandingPull(
  params: {
    /** Every sign-off that waits, sorted by path. @example [] */
    signOffs: readonly StandingSignOff[];
  } & RecordPages
): string {
  const { signOffs, ...pages } = params;
  const count = signOffs.length;
  const logins = [...new Set(signOffs.map(({ login }) => login))].sort();

  return fitLinks({
    pages,
    word: (name) =>
      [
        `Merge this to finish verifying ${count === 1 ? "this record" : `these ${String(count)} records`}, checked on the dashboard.`,
        ...logins.flatMap((login) => [
          "",
          `Verified by ${formatOwnText(login)}:`,
          "",
          ...numberItems(
            signOffs
              .filter((signOff) => signOff.login === login)
              .map(({ path }) => name(path))
          ),
        ]),
        "",
        "- **Don't push to this branch.** It's rebuilt from the dashboard, so anything else on it is lost.",
        "- **A record that changes on the default branch before you merge is taken off,** and goes back on the dashboard.",
        "- **To decline them all, close this.** The next update puts them back on the dashboard.",
      ].join("\n"),
  });
}

/**
 * Word a text with each record's path linked, or as code alone when the
 * links would take it past `MAX_LINKED_LENGTH`.
 */
function fitLinks(params: {
  /** Where each link goes. @example `{ commit: "4c2a…", repoUrl: "…" }` */
  pages: RecordPages;

  /** Word the text, naming each record as given. @example `(name) => …` */
  word: (name: NameRecord) => string;
}): string {
  const { pages, word } = params;
  const linked = word(
    (path) => `[${formatOwnText(path)}](${linkFile({ ...pages, path })})`
  );

  return linked.length <= MAX_LINKED_LENGTH ? linked : word(formatOwnText);
}

/** Number each item, from 1, as an ordered list's lines. */
function numberItems(items: readonly string[]): string[] {
  return items.map((item, index) => `${String(index + 1)}. ${item}`);
}

/** Word a numbered list of records and why, or nothing with none. */
function wordList(params: {
  /** What the list is. @example "Not verified:" */
  heading: string;

  /** Write a record's path. @example formatOwnText */
  name: NameRecord;

  /** The records, and why. @example [] */
  refusals: readonly Refusal[];
}): string[] {
  const { heading, name, refusals } = params;

  return refusals.length === 0
    ? []
    : [
        "",
        heading,
        "",
        ...numberItems(
          refusals.map(({ path, reason }) => `${name(path)} ${reason}.`)
        ),
      ];
}
