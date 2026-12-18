/*
 * The sign-offs on disk that `HEAD` doesn't hold yet, such as one a hook's
 * rejected commit left behind, which a `--yes` run commits as they are.
 */

import type { Outcome } from "./outcome.ts";
import type { RunContext } from "./run-context.ts";

import { findEventDisplayName } from "./display-names.ts";
import {
  getRecordState,
  isVerifiedAhead,
  readRecordSummary,
  type RecordSummary,
} from "./frontmatter/read.ts";
import { signOffRecord } from "./frontmatter/sign-off.ts";
import { ENTRY_STYLES, type Timestamp } from "./frontmatter/types.ts";
import { readCommittedText } from "./git-blobs.ts";
import { listDirtyPaths } from "./git-paths.ts";
import { readPlainActor } from "./named-actor.ts";
import { type Candidate, needsSignOff, writeStaleAfter } from "./records.ts";

/** The sign-offs on disk that `HEAD` doesn't hold yet. */
export type UncommittedSignOffs = {
  /**
   * The verified records whose sign-off isn't committed.
   *
   * @example `new Set(["docs/decisions/a.md"])`
   */
  paths: ReadonlySet<string>;

  /**
   * Those whose only change from `HEAD` is the sign-off, so the warning about
   * other uncommitted changes leaves them out.
   *
   * @example `new Set(["docs/decisions/a.md"])`
   */
  signOffOnlyPaths: ReadonlySet<string>;
};

/**
 * Pick out the records whose sign-off is on disk but not committed, such as
 * after a hook rejected the commit, so a re-run can commit them as they are.
 *
 * - A verified record counts when `HEAD` lacks it, `HEAD`'s copy still needs
 *   a sign-off, or the sign-off on disk is later than the one `HEAD` holds.
 *   When `HEAD`'s sign-off is ahead of the clock, only `HEAD`'s text with the
 *   sign-off renewed counts.
 *   So a committed sign-off, or an older one restored over it, is never
 *   committed as a new one.
 *
 * - `git status` must report it too, and is asked only when `HEAD` leaves
 *   some record in doubt, so a run whose sign-offs are all committed never
 *   needs it. That leaves out a file git won't stage, such as an ignored
 *   one, and a path git sees as unchanged, such as a symlink.
 *
 * - When `HEAD` can't be read, the record is left out, as it would have been
 *   before: skipped as already verified.
 */
export function findUncommittedSignOffs(params: {
  /**
   * The chosen records, whose sign-offs are checked against `HEAD`.
   *
   * @example `[]`
   */
  candidates: readonly Candidate[];

  /**
   * The run's settings: the repo's root and who signs.
   *
   * @example `{ repoRoot: "/repo", verifiedBy: "human:jjloneman" }`
   */
  context: Pick<RunContext, "repoRoot" | "verifiedBy">;
}): Outcome<UncommittedSignOffs> {
  const { candidates, context } = params;
  const { repoRoot, verifiedBy } = context;
  const signOffOnlyPaths = new Set<string>();
  const filePaths: string[] = [];

  candidates.forEach((candidate) => {
    const { filePath, summary, text } = candidate;
    const { verifiedAt } = summary;

    if (verifiedAt === undefined || needsSignOff(candidate)) {
      return;
    }

    const committed = readCommittedText({ filePath, repoRoot });

    if (!committed.isOk) {
      return;
    }

    const headText = committed.value;
    const headSummary =
      headText === undefined
        ? undefined
        : readRecordSummary({
            readActor: readPlainActor,
            text: headText,
            verifiedBy,
          });

    const isSignOffOnly =
      headText !== undefined &&
      isSignOffOf({ at: verifiedAt, headText, text, verifiedBy });

    /*
     * A sign-off in HEAD dated ahead of the clock is later than any made now,
     * so only a renewal of HEAD's own text counts as a new one, never an
     * older revision restored over it.
     */
    if (
      headSummary !== undefined &&
      getRecordState(headSummary) === "verified" &&
      (isVerifiedAhead(headSummary)
        ? !isSignOffOnly
        : !isLater({ earlier: headSummary, later: verifiedAt }))
    ) {
      return;
    }

    filePaths.push(filePath);

    if (isSignOffOnly) {
      signOffOnlyPaths.add(filePath);
    }
  });

  if (filePaths.length === 0) {
    return { isOk: true, value: { paths: new Set(), signOffOnlyPaths } };
  }

  const dirty = listDirtyPaths({ filePaths, repoRoot });

  return dirty.isOk
    ? { isOk: true, value: { paths: new Set(dirty.value), signOffOnlyPaths } }
    : dirty;
}

/**
 * Whether a sign-off time is later than the one a record holds, read the way
 * a record's state is read.
 *
 * - `getRecordState` calls a record `verified` when it was generated no later
 *   than it was signed, so a sign-off taken as the generation time is later
 *   exactly when the state comes out `changed`.
 */
function isLater(params: {
  /**
   * The record as `HEAD` holds it, whose sign-off is the one compared with.
   *
   * @example `{ … }`
   */
  earlier: RecordSummary;

  /**
   * The sign-off time of the record on disk, tested as later than `earlier`'s.
   *
   * @example "2026-11-28T00:00:00Z"
   */
  later: Timestamp;
}): boolean {
  const { earlier, later } = params;

  return getRecordState({ ...earlier, generatedAt: later }) === "changed";
}

/**
 * Whether a record on disk is `HEAD`'s copy with only the sign-off added: the
 * same edits, at the same time, in any style, give the same text.
 *
 * - Every style is tried, so a sign-off written before `okf.style` changed
 *   still counts as one.
 *
 * - The disk's own `stale_after` is written too, so a sign-off made with
 *   `--stale-in` still counts as one.
 *
 * - `HEAD`'s `x-okf-restamp-reason` is taken out, as every sign-off takes
 *   it out.
 */
function isSignOffOf(params: {
  /**
   * The sign-off time the record on disk holds, replayed against `HEAD`'s
   * text.
   *
   * @example "2026-11-28T00:00:00Z"
   */
  at: Timestamp;

  /** The record's text as `HEAD` holds it. @example "---…" */
  headText: string;

  /** The record's text on disk. @example "---…" */
  text: string;

  /** Who signs, as `<kind>:<name>`. @example "human:jjloneman" */
  verifiedBy: string;
}): boolean {
  const { at, headText, text, verifiedBy } = params;
  const summary = readRecordSummary({ text, verifiedBy });
  const staleAfter = summary?.staleAfter;

  // The name the event on disk holds, which the run wrote then, even if
  // `okf.displayNames` changed since.
  const displayName = findEventDisplayName({
    at,
    by: verifiedBy,
    verifications: summary?.verifications,
  });

  return Object.values(ENTRY_STYLES).some((style) => {
    const result = signOffRecord({
      at,
      displayName,
      style,
      text: headText,
      verifiedBy,
    });

    if (!result.isOk) {
      return false;
    }

    if (result.text === text) {
      return true;
    }

    if (staleAfter === undefined) {
      return false;
    }

    const withStaleAfter = writeStaleAfter({ staleAfter, text: result.text });

    return withStaleAfter.isOk && withStaleAfter.text === text;
  });
}
