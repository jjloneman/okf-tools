/*
 * What changed in a record since the signer last signed it off, for the
 * person to review before signing it again.
 */

import type { Outcome } from "./outcome.ts";

import { readRecordSummary } from "./frontmatter/read.ts";
import { diffSince, readTextAt } from "./git-blobs.ts";
import { listPathChanges } from "./git-history.ts";
import { readWorkingTree } from "./git-renames.ts";
import { isShallowRepo } from "./git.ts";
import { readPlainActor } from "./named-actor.ts";
import { type LineageCommit, readRecordLineages } from "./record-lineage.ts";
import { findSignOffCommit } from "./sign-off-commit.ts";

/** How a line of `git diff` that starts a hunk starts. */
const HUNK_LINE = "@@";

/**
 * A line of `git diff` that names the file's mode on either side, before its
 * first hunk.
 */
const MODE_LINE = /^(?:old|new) mode \d+$/u;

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
       * The commit that set the signer's `verified.at` was found.
       *
       * @example "diff"
       */
      kind: "diff";

      /**
       * The record's path at that commit, when it moved since.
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
       * was signed by hand and not committed, the commit that set it holds
       * the record generated again after it, or the record moved from one that
       * can't be told.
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
   * @example
   * "docs/decisions/a.md: changes since human:jjloneman's sign-off in 1a2b3c4"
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
 * - The sign-off commit is the one `findSignOffCommit` finds among the
 *   record's commits, followed back across its moves, as `record-lineage.ts`
 *   reads them for `okf check`.
 *
 * - The diff runs from there to the disk, uncommitted changes included, from
 *   the path the record had there.
 *
 * - When no commit qualifies, as for a sign-off made by hand and not
 *   committed, one a commit restored after the record was regenerated, or one
 *   on a record that moved from one that can't be told, the whole record is
 *   shown.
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
  const signedAt = readRecordSummary({
    readActor: readPlainActor,
    text,
    verifiedBy,
  })?.verifiedAt;

  if (signedAt === undefined) {
    return { isOk: true, value: { kind: "unsigned", text } };
  }

  const commits = readLineage({ filePath, repoRoot });

  if (!commits.isOk) {
    return commits;
  }

  const signed = findSignOffCommit({
    commits: commits.value,
    isShallow: () => isShallowRepo(repoRoot),
    readText: ({ at, ref }) => readTextAt({ filePath: at, ref, repoRoot }),
    signedAt,
    verifiedBy,
  });

  if (!signed.isOk) {
    return signed;
  }

  if (signed.value === undefined) {
    return { isOk: true, value: { kind: "noCommit", text } };
  }

  const { hash, path, shortHash } = signed.value;

  return path === filePath
    ? diffFromCommit({ commit: hash, filePath, repoRoot, shortHash })
    : diffFromMove({
        commit: hash,
        filePath,
        movedFrom: path,
        repoRoot,
        shortHash,
      });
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
 * before it moved.
 *
 * - A diff with no hunk is empty, and the lines that name a mode are left
 *   out, since this form of `git diff` reads the disk's mode whatever
 *   `core.fileMode` says, and a mode isn't part of what was signed.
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
}): Outcome<SignOffDiff> {
  const { commit, filePath, movedFrom, repoRoot, shortHash } = params;
  const diff = diffSince({ commit, filePath, fromPath: movedFrom, repoRoot });

  if (!diff.isOk) {
    return diff;
  }

  const lines = diff.value.split("\n");
  const hunk = lines.findIndex((line) => line.startsWith(HUNK_LINE));

  return {
    isOk: true,
    value: {
      kind: "diff",
      movedFrom,
      shortHash,
      text:
        hunk === -1
          ? ""
          : lines
              .filter((line, index) => index > hunk || !MODE_LINE.test(line))
              .join("\n"),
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
 * List the record's commits, newest first, across every move it made, each
 * with its path there and in its parents.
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

    case "unsigned": {
      return {
        body: diff.text,
        heading: `${filePath}: never signed off by ${verifiedBy}, so here is the whole record`,
      };
    }
  }
}
