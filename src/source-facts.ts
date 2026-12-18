/*
 * The facts `T007` gives about a committed change to a file a record cites,
 * each on its own, as `T001` gives a draft's.
 *
 * - The sign-off comment reads them from `okf check --review-file`'s file,
 *   so it needn't read them back out of the finding's message.
 *
 * - The sign-off is the record's latest current one, and only a record that
 *   isn't a draft has one here, so the comment can tell a signed-off record
 *   from a draft even under `okf.drafts: allow`, which reports no `T001`.
 */

import type { ParsedFile } from "./spec-readers.ts";

import { readDisplayName } from "./display-name-rule.ts";
import { findLatestIndex } from "./frontmatter/shared.ts";
import { readText } from "./frontmatter/values.ts";
import { readPath } from "./json.ts";
import { readCurrentEvents } from "./trust-events.ts";

/** A committed change to a cited file, and the sign-off it came after. */
export type SourceChangeFacts = {
  /**
   * The full hash of the newest commit that changed the file since the
   * record was last written or signed off.
   *
   * @example "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b"
   */
  commit: string;

  /**
   * Whether the pull request's head holds that commit, as `--review-file`
   * reads it in a pull request's checkout; absent when it couldn't tell,
   * which a reader takes as held.
   *
   * @example false
   */
  isInHead?: boolean;

  /**
   * When the record's latest current sign-off was made, when it has one and
   * isn't a draft.
   *
   * @example "2026-10-02T15:00:00Z"
   */
  signedOffAt?: string;

  /**
   * Who made that sign-off, as the record names the actor.
   *
   * @example "human:jjloneman"
   */
  signedOffBy?: string;

  /**
   * The display name that sign-off holds beside `signedOffBy`, when it
   * holds one.
   *
   * @example "Wolfgang Amadeus Mozart"
   */
  signedOffByDisplayName?: string;
};

/** A commit's full hash: 40 hex digits for SHA-1, or 64 for SHA-256. */
const COMMIT_HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u;

/**
 * Build a change's facts from the commit that made it and the record's
 * frontmatter.
 */
export function buildSourceChangeFacts(params: {
  /**
   * The full hash of the commit that changed the cited file.
   *
   * @example "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b"
   */
  commit: string;

  /**
   * The record's parsed frontmatter.
   *
   * @example `readParsed(file)`
   */
  parsed: ParsedFile;
}): SourceChangeFacts {
  const { commit, parsed } = params;

  if (readText(parsed.get("status")) === "draft") {
    return { commit };
  }

  const events = readCurrentEvents(parsed);
  const latest = events[findLatestIndex(events.map(({ at }) => at))];

  return latest === undefined
    ? { commit }
    : {
        commit,
        signedOffAt: latest.at,
        signedOffBy: latest.by,
        ...(latest.displayName === undefined
          ? {}
          : { signedOffByDisplayName: latest.displayName }),
      };
}

/**
 * Whether a finding is one `okf review-comments` lists: a draft's `T001`, or
 * a `T007` for a committed change, which alone carries a change's facts.
 */
export function isReviewFinding(finding: {
  /** The rule's code. @example "T007" */
  code: string;

  /**
   * The facts `T007` gives about a committed change, when it gave any.
   *
   * @example `{ commit: "1a2b…" }`
   */
  sourceChange?: SourceChangeFacts | undefined;
}): boolean {
  return (
    finding.code === "T001" ||
    (finding.code === "T007" && finding.sourceChange !== undefined)
  );
}

/**
 * Read a finding's source-change facts from parsed JSON, or nothing when the
 * commit isn't a full hash, so a findings file can't slip in a field of
 * another type; a sign-off counts only with both its time and its actor,
 * and `isInHead` only as a boolean.
 */
export function readSourceChangeFacts(
  value: unknown
): SourceChangeFacts | undefined {
  const commit = readPath({ keys: ["commit"], value });
  const isInHead = readPath({ keys: ["isInHead"], value });
  const signedOffAt = readPath({ keys: ["signedOffAt"], value });
  const signedOffBy = readPath({ keys: ["signedOffBy"], value });
  const signedOffByDisplayName = readDisplayName(
    readPath({ keys: ["signedOffByDisplayName"], value })
  );

  if (typeof commit !== "string" || !COMMIT_HASH.test(commit)) {
    return undefined;
  }

  return {
    commit,
    ...(typeof isInHead === "boolean" ? { isInHead } : {}),
    ...(typeof signedOffAt === "string" && typeof signedOffBy === "string"
      ? {
          signedOffAt,
          signedOffBy,
          ...(signedOffByDisplayName === undefined
            ? {}
            : { signedOffByDisplayName }),
        }
      : {}),
  };
}
