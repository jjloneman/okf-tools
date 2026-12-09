/*
 * What changed in a record since the signer last signed it off, for the
 * person to review before signing it again.
 */
import type { DateTime } from "luxon";

import type { RecordSummary } from "./frontmatter/read.ts";
import type { Timestamp } from "./frontmatter/types.ts";
import type { Outcome } from "./outcome.ts";
import type { LineageCommit } from "./record-lineage.ts";

import { getRecordState, readRecordSummary } from "./frontmatter/read.ts";
import { readTime } from "./frontmatter/shared.ts";
import { diffSince, readTextAt } from "./git-blobs.ts";
import { listPathChanges } from "./git-history.ts";
import { readWorkingTree } from "./git-renames.ts";
import { isShallowRepo } from "./git.ts";
import { readRecordLineages } from "./record-lineage.ts";

/** How a line of `git diff` that starts a hunk starts. */
const HUNK_LINE = "@@";

/** How a line of `git diff` that pairs the old path with the new starts. */
const RENAME_LINE = "rename from ";

/** A carriage return's code unit. */
const CARRIAGE_RETURN = 0x0d;

/** A line feed's code unit. */
const LINE_FEED = 0x0a;

/** A tab's code unit. */
const TAB = 0x09;

/** What a record shows for review: its diff, or the whole record. */
export type SignOffDiff =
  | {
      /**
       * The commit that set the signer's `verified.at` held the record at
       * another path, and git can't pair that path with the record's now, so
       * its diff would show another file's changes, or no current text.
       *
       * @example "unpaired"
       */
      kind: "unpaired";

      /**
       * The record's path at that commit.
       *
       * @example "docs/decisions/old/a.md"
       */
      movedFrom: string;

      /**
       * That commit's hash as git abbreviates it.
       *
       * @example "1a2b3c4"
       */
      shortHash: string;

      /**
       * The whole record.
       *
       * @example
       * ```ts
       * "---\ntype: Decision\n---\n"
       * ```
       */
      text: string;
    }
  | {
      /**
       * The commit that set the signer's `verified.at` was found.
       *
       * @example "diff"
       */
      kind: "diff";

      /**
       * The record's path at that commit, when git renamed it since with no
       * change.
       *
       * @example "docs/decisions/old/a.md"
       */
      movedFrom?: string;

      /**
       * That commit's hash as git abbreviates it.
       *
       * @example "1a2b3c4"
       */
      shortHash: string;

      /**
       * The diff from that commit to the record on disk; empty when nothing
       * changed.
       *
       * @example
       * ```ts
       * "@@ -5 +5 @@\n-Body text.\n+New body text.\n"
       * ```
       */
      text: string;
    }
  | {
      /**
       * The record holds a sign-off, but no commit shows what was signed: it
       * was signed by hand and not committed, or the commit that set it holds
       * the record generated again after it.
       *
       * @example "noCommit"
       */
      kind: "noCommit";

      /**
       * The whole record.
       *
       * @example
       * ```ts
       * "---\ntype: Decision\n---\n"
       * ```
       */
      text: string;
    }
  | {
      /**
       * The signer has never signed the record off.
       *
       * @example "unsigned"
       */
      kind: "unsigned";

      /**
       * The whole record.
       *
       * @example
       * ```ts
       * "---\ntype: Decision\n---\n"
       * ```
       */
      text: string;
    };

/** A `SignOffDiff` worded for a person: a heading, then what to show. */
export type SignOffReport = {
  /**
   * The diff or the record, to show under the heading; empty when there's
   * nothing to show.
   *
   * @example
   * ```ts
   * "@@ -5 +5 @@\n-Body text.\n+New body text.\n"
   * ```
   */
  body: string;

  /**
   * One line saying what the body is.
   *
   * @example "docs/decisions/a.md: changes since human:jjloneman's sign-off in 1a2b3c4"
   */
  heading: string;
};

/**
 * Word a record's `SignOffDiff` for a person, naming the record and the
 * signer.
 *
 * - Control characters are shown as escapes, so text in a record can't move
 *   the cursor or erase lines of the review.
 */
export function describeSignOffDiff(params: {
  /**
   * The diff to word, as `readSignOffDiff` found it.
   *
   * @example `{ kind: "diff", … }`
   */
  diff: SignOffDiff;

  /** The record's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;
  /** Who signed, as `<kind>:<name>`. @example "human:jjloneman" */
  verifiedBy: string;
}): SignOffReport {
  const { body, heading } = wordSignOffDiff(params);

  return {
    body: escapeControlCharacters(body),
    heading: escapeControlCharacters(heading),
  };
}

/**
 * Find what changed in a record since `verifiedBy` last signed it off.
 *
 * - The sign-off commit is the newest of the record's commits that holds the
 *   disk's sign-off when none of its parents does, and whose record is
 *   verified, not generated again after it. A merge, or a branch whose
 *   commits interleave with it by date, never ends the search early, and a
 *   commit that adds the record already signed, as `okf verify` or a squash
 *   does, counts when what it adds is what was signed.
 *
 * - The record's commits are followed back across each rename git made of
 *   it with no change, as `record-lineage.ts` reads them for `okf check`,
 *   and each commit and its parents are read at the path the record had
 *   there, so a move is never taken for the sign-off.
 *
 * - The diff runs from there to the disk, uncommitted changes included, from
 *   the path the record had there; when git can't pair that path with the
 *   record's now, the whole record is shown.
 *
 * - When no commit qualifies, as for a sign-off made by hand and not
 *   committed, or one a commit restored after the record was regenerated, the
 *   whole record is shown.
 */
export function readSignOffDiff(params: {
  /** The record's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
  /** The record's text on disk. @example "---…" */
  text: string;
  /** Who signed, as `<kind>:<name>`. @example "human:jjloneman" */
  verifiedBy: string;
}): Outcome<SignOffDiff> {
  const { filePath, repoRoot, text, verifiedBy } = params;
  const signedAt = readRecordSummary({ text, verifiedBy })?.verifiedAt;

  if (signedAt === undefined) {
    return { isOk: true, value: { kind: "unsigned", text } };
  }

  const commits = readLineage({ filePath, repoRoot });

  if (!commits.isOk) {
    return commits;
  }

  // A commit is read again as the next one's parent, so each is read once.
  const cache = new Map<string, Outcome<RecordSummary | undefined>>();
  const readAt = (where: {
    /** The path the record had there. @example "docs/decisions/a.md" */
    at: string;
    /** The commit to read it at. @example "1a2b3c4d…" */
    ref: string;
  }): Outcome<RecordSummary | undefined> => {
    const { at, ref } = where;
    const key = `${ref}:${at}`;
    const cached =
      cache.get(key) ??
      readCommittedSummary({ filePath: at, ref, repoRoot, verifiedBy });
    cache.set(key, cached);

    return cached;
  };

  for (const { hash, parentPath, parents, path, shortHash } of commits.value) {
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
    if (parents.length === 0 && isShallowRepo(repoRoot)) {
      break;
    }

    return path === filePath
      ? diffFromCommit({ commit: hash, filePath, repoRoot, shortHash })
      : diffFromMove({
          commit: hash,
          filePath,
          movedFrom: path,
          repoRoot,
          shortHash,
          text,
        });
  }

  return { isOk: true, value: { kind: "noCommit", text } };
}

/** Diff a record from the commit that signed it off at the path it has now. */
function diffFromCommit(params: {
  /** The sign-off commit, as a full hash. @example "1a2b3c4d…" */
  commit: string;
  /** The record's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
  /** The commit's hash as git abbreviates it. @example "1a2b3c4" */
  shortHash: string;
}): Outcome<SignOffDiff> {
  const { commit, filePath, repoRoot, shortHash } = params;
  const diff = diffSince({ commit, filePath, repoRoot });

  return diff.isOk
    ? { isOk: true, value: { kind: "diff", shortHash, text: diff.value } }
    : diff;
}

/**
 * Diff a record from the commit that signed it off at the path it had
 * before git renamed it with no change.
 *
 * - A diff with no hunk is empty, so git's rename lines alone never read as
 *   a change, even when the disk's bytes differ from the commit's only as
 *   git's line-ending conversion writes them.
 *
 * - A diff with no `rename from` line didn't pair the two paths, so the
 *   whole record is shown instead. Lines are split at line feeds alone, so
 *   a carriage return inside a record's line never starts one.
 */
function diffFromMove(params: {
  /** The sign-off commit, as a full hash. @example "1a2b3c4d…" */
  commit: string;
  /** The record's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /**
   * The record's path at the commit, from the repo root.
   *
   * @example "docs/decisions/old/a.md"
   */
  movedFrom: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
  /** The commit's hash as git abbreviates it. @example "1a2b3c4" */
  shortHash: string;
  /** The record's text on disk. @example "---…" */
  text: string;
}): Outcome<SignOffDiff> {
  const { commit, filePath, movedFrom, repoRoot, shortHash, text } = params;
  const diff = diffSince({ commit, filePath, fromPath: movedFrom, repoRoot });

  if (!diff.isOk) {
    return diff;
  }

  const lines = diff.value.split("\n");

  if (!lines.some((line) => line.startsWith(RENAME_LINE))) {
    return {
      isOk: true,
      value: { kind: "unpaired", movedFrom, shortHash, text },
    };
  }

  return {
    isOk: true,
    value: {
      kind: "diff",
      movedFrom,
      shortHash,
      text: lines.some((line) => line.startsWith(HUNK_LINE)) ? diff.value : "",
    },
  };
}

/**
 * Show a text's control characters as `\\x..` escapes.
 *
 * - Tabs, line feeds, and a carriage return that ends a line are kept.
 */
function escapeControlCharacters(text: string): string {
  let escaped = "";

  // By code unit, since every control character is one, and a surrogate
  // pair passes through unchanged a half at a time.
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    const isLineBreak =
      code === TAB ||
      code === LINE_FEED ||
      (code === CARRIAGE_RETURN && text.charCodeAt(index + 1) === LINE_FEED);
    const isControl = code < 0x20 || (code >= 0x7f && code <= 0x9f);

    escaped +=
      isControl && !isLineBreak
        ? `\\x${code.toString(16).padStart(2, "0")}`
        : text.charAt(index);
  }

  return escaped;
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
 * Read the record's summary as a commit holds it, for `verifiedBy`.
 *
 * @returns the summary, or `undefined` when the commit doesn't hold the
 * record, or holds it with no frontmatter.
 */
function readCommittedSummary(params: {
  /**
   * The record's path at the commit, from the repo root.
   *
   * @example "docs/decisions/a.md"
   */
  filePath: string;

  /** The commit to read the record at. @example "1a2b3c4" */
  ref: string;
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
  /** Who signed, as `<kind>:<name>`. @example "human:jjloneman" */
  verifiedBy: string;
}): Outcome<RecordSummary | undefined> {
  const { filePath, ref, repoRoot, verifiedBy } = params;
  const committed = readTextAt({ filePath, ref, repoRoot });

  if (!committed.isOk) {
    return committed;
  }

  return {
    isOk: true,
    value:
      committed.value === undefined
        ? undefined
        : readRecordSummary({ text: committed.value, verifiedBy }),
  };
}

/**
 * List the record's commits, newest first, across every rename git made of
 * it with no change, each with its path there and in its parents.
 *
 * - A branch with no commits fails, as `git log` does there, so a `HEAD`
 *   git can't read is never taken for one with no history.
 */
function readLineage(params: {
  /** The record's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<LineageCommit[]> {
  const { filePath, repoRoot } = params;
  const changes = listPathChanges({ filePath, hasHead: true, repoRoot });

  if (!changes.isOk) {
    return changes;
  }

  const { failures, lineages } = readRecordLineages({
    hasHead: true,
    readSinceHead: () => readWorkingTree(repoRoot),
    records: [{ changes: changes.value, filePath }],
    repoRoot,
  });
  const lineage = lineages.get(filePath);

  return lineage === undefined
    ? { isOk: false, reason: failures.join("\n") }
    : { isOk: true, value: lineage };
}

/** Read a time as whole seconds since the epoch, dropping any fraction. */
function toSeconds(time: DateTime): number {
  return Math.floor(time.toSeconds());
}

/** Word a record's `SignOffDiff` before its control characters are escaped. */
function wordSignOffDiff(params: {
  /** The diff to word. @example `{ kind: "diff", … }` */
  diff: SignOffDiff;
  /** The record's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;
  /** Who signed, as `<kind>:<name>`. @example "human:jjloneman" */
  verifiedBy: string;
}): SignOffReport {
  const { diff, filePath, verifiedBy } = params;

  switch (diff.kind) {
    case "diff": {
      const where =
        diff.movedFrom === undefined
          ? diff.shortHash
          : `${diff.shortHash}, at ${diff.movedFrom}`;

      return {
        body: diff.text,
        heading:
          diff.text === ""
            ? `${filePath}: unchanged since ${verifiedBy}'s sign-off in ${where}`
            : `${filePath}: changes since ${verifiedBy}'s sign-off in ${where}`,
      };
    }

    case "noCommit": {
      return {
        body: diff.text,
        heading: `${filePath}: no commit shows what ${verifiedBy} signed off, so here is the whole record`,
      };
    }

    case "unpaired": {
      return {
        body: diff.text,
        heading: `${filePath}: git can't show what changed since ${verifiedBy}'s sign-off in ${diff.shortHash}, at ${diff.movedFrom}, so here is the whole record`,
      };
    }

    case "unsigned": {
      return {
        body: diff.text,
        heading: `${filePath}: never signed off by ${verifiedBy}, so here is the whole record`,
      };
    }
  }
}
