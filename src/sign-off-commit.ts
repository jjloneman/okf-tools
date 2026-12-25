/*
 * Which of a record's commits set the sign-off it holds now, for
 * `sign-off-diff.ts`, which reads one record's commits as it goes, and
 * `sign-off-diffs.ts`, which reads every record's first.
 */

import type { Timestamp } from "./frontmatter/types.ts";
import type { Outcome } from "./outcome.ts";
import type { LineageCommit } from "./record-lineage.ts";

import {
  getRecordState,
  readRecordSummary,
  type RecordSummary,
} from "./frontmatter/read.ts";
import { toSeconds } from "./frontmatter/shared.ts";
import { readTime } from "./frontmatter/timestamps.ts";
import { readPlainActor } from "./named-actor.ts";

/** Where a commit holds a record. */
export type RecordPlace = {
  /** The record's path there. @example "docs/decisions/a.md" */
  at: string;

  /** The commit, as a full hash. @example "1a2b3c4d…" */
  ref: string;
};

/**
 * Find the commit that set the sign-off a record holds now.
 *
 * - It's the newest of the record's commits that holds that sign-off when
 *   none of its parents does, and whose record is verified, not generated
 *   again after it. A merge, or a branch whose commits interleave with it by
 *   date, never ends the search early, and a commit that adds the record
 *   already signed, as `okf verify` or a squash does, counts when what it
 *   adds is what was signed.
 *
 * - Each commit and its parents are read at the path the record had there, so
 *   a move is never taken for the sign-off.
 *
 * @returns the commit, or `undefined` when none shows what was signed.
 */
export function findSignOffCommit(params: {
  /** The record's commits, newest first. @example `[{ hash: "1a2b…", … }]` */
  commits: readonly LineageCommit[];

  /**
   * Whether the clone's history ends early, asked only when it matters.
   *
   * @example `() => isShallowRepo(repoRoot)`
   */
  isShallow: () => boolean;

  /**
   * Read the record as a commit holds it, `undefined` when it doesn't.
   *
   * @example `({ at, ref }) => readTextAt({ filePath: at, ref, repoRoot })`
   */
  readText: (place: RecordPlace) => Outcome<string | undefined>;

  /** The time of the sign-off held now. @example "2026-10-02T13:30:00Z" */
  signedAt: Timestamp;

  /** Who signed, as `<kind>:<name>`. @example "human:jjloneman" */
  verifiedBy: string;
}): Outcome<LineageCommit | undefined> {
  const { commits, isShallow, readText, signedAt, verifiedBy } = params;

  // A commit is read again as the next one's parent, so each is read once.
  const cache = new Map<string, Outcome<RecordSummary | undefined>>();
  const readAt = (place: RecordPlace): Outcome<RecordSummary | undefined> => {
    const key = `${place.ref}:${place.at}`;
    const cached =
      cache.get(key) ?? readSummary({ text: readText(place), verifiedBy });

    cache.set(key, cached);

    return cached;
  };

  for (const commit of commits) {
    const { hash, isOriginUnclear, parentPath, parents, path } = commit;
    const committed = readAt({ at: path, ref: hash });

    if (!committed.isOk) {
      return committed;
    }

    if (
      committed.value === undefined ||
      !isSameTime({ committedAt: committed.value.verifiedAt, signedAt }) ||
      getRecordState(committed.value) !== "verified"
    ) {
      continue;
    }

    let isInherited = false;

    for (const parent of parents) {
      const inParent = readAt({ at: parentPath, ref: parent });

      if (!inParent.isOk) {
        return inParent;
      }

      isInherited = isSameTime({
        committedAt: inParent.value?.verifiedAt,
        signedAt,
      });

      if (isInherited) {
        break;
      }
    }

    if (isInherited) {
      continue;
    }

    // A shallow clone lists its oldest commits with no parents, so one of
    // them can't be told from the commit that added the record.
    return {
      isOk: true,
      value:
        isOriginUnclear || (parents.length === 0 && isShallow())
          ? undefined
          : commit,
    };
  }

  return { isOk: true, value: undefined };
}

/**
 * Whether a committed sign-off is the one on disk: written the same, or the
 * same time to the second, however it's written.
 */
function isSameTime(params: {
  /**
   * The time the commit's sign-off holds, when it holds one.
   *
   * @example "2026-10-02T13:30:00Z"
   */
  committedAt: Timestamp | undefined;

  /** The time of the sign-off on disk. @example "2026-10-02T13:30:00Z" */
  signedAt: Timestamp;
}): boolean {
  const { committedAt, signedAt } = params;

  if (committedAt === undefined) {
    return false;
  }

  if (committedAt === signedAt) {
    return true;
  }

  const committedTime = readTime(committedAt);
  const signedTime = readTime(signedAt);

  return (
    committedTime.isValid &&
    signedTime.isValid &&
    toSeconds(committedTime) === toSeconds(signedTime)
  );
}

/**
 * Read a record's summary from its text at a commit, for `verifiedBy`.
 *
 * @returns the summary, or `undefined` when the commit doesn't hold the
 *   record, or holds it with no frontmatter.
 */
function readSummary(params: {
  /** The text read. @example `{ isOk: true, value: "---…" }` */
  text: Outcome<string | undefined>;

  /** Who signed, as `<kind>:<name>`. @example "human:jjloneman" */
  verifiedBy: string;
}): Outcome<RecordSummary | undefined> {
  const { text, verifiedBy } = params;

  if (!text.isOk) {
    return text;
  }

  return {
    isOk: true,
    value:
      text.value === undefined
        ? undefined
        : readRecordSummary({
            readActor: readPlainActor,
            text: text.value,
            verifiedBy,
          }),
  };
}
