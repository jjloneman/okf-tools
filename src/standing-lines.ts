/*
 * The hidden lines of the dashboard that keep the sign-offs waiting on the
 * standing pull request: one naming the commit and the pull request, then
 * one for each record, with who checked its box, when, and on which issue.
 *
 * - They say where to look, and prove nothing: any workflow in the repo can
 *   write the issue as the bot, so a run takes a sign-off only from the
 *   person's own check in that issue's edit history, which none can write.
 *
 * - The `sign-off` job hands the same lines to the job that writes the
 *   issue, so they're read back one way.
 */

/** The sign-offs waiting on the standing pull request. */
export type Standing = {
  /**
   * The commit that holds them.
   *
   * @example "9f3c2a1be8da3644c0b1e8da3644c0b1e8da3644"
   */
  commit: string;

  /** The pull request's number. @example 512 */
  number: number;

  /** Each sign-off, sorted by path. @example `[{ path: "docs/a.md", … }]` */
  signOffs: readonly StandingSignOff[];
};

/** One sign-off that waits: whose check of which record's box it is. */
export type StandingSignOff = {
  /** When they checked it, in UTC. @example "2026-12-16T20:00:00Z" */
  at: string;

  /**
   * The record's blob when it was last judged, which says whether its row
   * is still about the same text.
   *
   * @example "3b18e512dba79e4c8300dd08aeb37f8e728b8dad"
   */
  blob: string;

  /** The issue they checked it on. @example 481 */
  issue: number;

  /** Who checked it, by login. @example "jjloneman" */
  login: string;

  /** The record, from the repo root. @example "docs/decisions/a.md" */
  path: string;
};

/** A full SHA-1 or SHA-256 commit ID, as a pattern's source. */
const COMMIT_ID = "[0-9a-f]{40}(?:[0-9a-f]{24})?";

/** The record a waiting sign-off's line names, as a pattern's source. */
const RECORD_NAMES = String.raw`(?<path>\S+) (?<blob>[0-9a-f]+)`;

/** When a box was checked, as a pattern's source. */
const CHECKED_AT = String.raw`(?<at>\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ)`;

/** Who checked a box, as a pattern's source. */
const CHECKED_BY = String.raw`(?<login>[\w-]+)`;

/** The issue a box was checked on, as a pattern's source. */
const CHECKED_ON = String.raw`(?<issue>[1-9]\d*)`;

/** Whose check a line is, when and where, as a pattern's source. */
const RECORD_CHECK = `${CHECKED_BY} ${CHECKED_AT} ${CHECKED_ON}`;

/** A waiting sign-off's line, matched whole. */
const RECORD_LINE = new RegExp(
  `^<!-- okf-standing-record: ${RECORD_NAMES} ${RECORD_CHECK} -->$`,
  "u"
);

/** The line naming the commit and the pull request, matched whole. */
const STANDING_LINE = new RegExp(
  `^<!-- okf-standing: (?<commit>${COMMIT_ID}) (?<number>[1-9][0-9]*) -->$`,
  "u"
);

/** What the `sign-off` job hands on when no sign-off waits. */
export const NOTHING_STANDING = "none";

/** Write the lines that keep the sign-offs waiting, or none with none. */
export function formatStandingLines(standing: Standing | undefined): string[] {
  return standing === undefined
    ? []
    : [
        `<!-- okf-standing: ${standing.commit} ${String(standing.number)} -->`,
        ...standing.signOffs.map(formatSignOff),
      ];
}

/** Whether two lists hold the same sign-offs, in the same order. */
export function isSameSignOffs(params: {
  /** The sign-offs now. @example [] */
  after: readonly StandingSignOff[];

  /** The sign-offs before. @example [] */
  before: readonly StandingSignOff[];
}): boolean {
  const { after, before } = params;

  return (
    after.map(formatSignOff).join("\n") === before.map(formatSignOff).join("\n")
  );
}

/**
 * Read the sign-offs waiting from a text's lines, or `undefined` when there's
 * no text, or it names no commit or holds none.
 */
export function readStanding(text: string | undefined): Standing | undefined {
  let head: Pick<Standing, "commit" | "number"> | undefined;
  const signOffs: StandingSignOff[] = [];

  for (const line of (text ?? "").split(/\r\n|\r|\n/u)) {
    const { commit, number } = STANDING_LINE.exec(line)?.groups ?? {};

    if (commit !== undefined) {
      head ??= { commit, number: Number(number) };
    }

    const signOff = readSignOff(line);

    if (signOff !== undefined) {
      signOffs.push(signOff);
    }
  }

  return head === undefined || signOffs.length === 0
    ? undefined
    : { ...head, signOffs };
}

/** Write one waiting sign-off's line. */
function formatSignOff(signOff: StandingSignOff): string {
  const { at, blob, issue, login, path } = signOff;

  return `<!-- okf-standing-record: ${encodeURIComponent(path)} ${blob} ${login} ${at} ${String(issue)} -->`;
}

/** Read one line's sign-off, or nothing when it isn't one. */
function readSignOff(line: string): StandingSignOff | undefined {
  const {
    at = "",
    blob = "",
    issue,
    login = "",
    path,
  } = RECORD_LINE.exec(line)?.groups ?? {};

  if (path === undefined) {
    return undefined;
  }

  try {
    return {
      at,
      blob,
      issue: Number(issue),
      login,
      path: decodeURIComponent(path),
    };
  } catch {
    return undefined;
  }
}
