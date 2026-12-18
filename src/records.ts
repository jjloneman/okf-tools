import { DateTime, Duration } from "luxon";
import path from "node:path";

import type { RecordVerification } from "./frontmatter/edit.ts";
import type { EntryStyle, Timestamp } from "./frontmatter/types.ts";

import { writeFields } from "./frontmatter/fields.ts";
import {
  readStatusText,
  type RecordState,
  type RecordSummary,
} from "./frontmatter/read.ts";
import { FRONTMATTER_KEYS } from "./frontmatter/shared.ts";
import { signOffRecord } from "./frontmatter/sign-off.ts";
import { findBundleDir } from "./repo-paths.ts";

/** A record in a bundle that could be verified. */
export type Candidate = {
  /**
   * Path from the repo root, with `/` separators, as git prints it.
   *
   * @example "docs/decisions/package-promise.md"
   */
  filePath: string;

  /**
   * What changed in the files the record cites since its last re-stamp or
   * sign-off, one line per file, as `T007` reports it, so a record whose
   * sign-off is current still needs one again; absent when nothing did, or
   * when the run didn't look.
   *
   * @example ["source ../src/a.ts changed in 1b0764c, at 2026-12-13T02:07:32Z"]
   */
  sourceChanges?: readonly string[];

  /**
   * Whether the record still needs a sign-off.
   *
   * @example "unverified"
   */
  state: RecordState;

  /**
   * The frontmatter fields shown and decided on, with the non-empty `type`
   * that makes the file a concept, and so a record (§3.2).
   *
   * @example `{ status: "draft", title: "What every export promises", … }`
   */
  summary: {
    /** The record's `type`, never empty. @example "Decision" */
    type: string;
  } & RecordSummary;

  /**
   * The record as it is on disk.
   *
   * @example
   * ```ts
   * "---\ntype: Decision\n---\n"
   * ```
   */
  text: string;
};

/** The edits for the records that accept them, and why the rest refused. */
export type PreparedEdits = {
  /**
   * The new text of each record that accepted the edit.
   *
   * @example `[{ filePath: "docs/decisions/a.md", originalText: "---\nstatus: draft\n---\n", text: "---\nstatus: stable\n---\n" }]`
   */
  edits: RecordEdit[];

  /**
   * One line per record that refused it.
   *
   * @example `["docs/decisions/a.md: no frontmatter block"]`
   */
  failures: string[];
};

/** A record's path and the text to write there. */
export type RecordEdit = {
  /**
   * Path from the repo root.
   *
   * @example "docs/decisions/package-promise.md"
   */
  filePath: string;

  /**
   * The record's text before the edit, to restore if a later write fails.
   *
   * @example `"---\nstatus: draft\n---\n"`
   */
  originalText: string;

  /**
   * The record's new text.
   *
   * @example `"---\nstatus: stable\n---\n"`
   */
  text: string;
};

/**
 * Build the commit message: a subject counting the records, then one bullet
 * per record, for a sign-off or, with `isRevoke`, for revoking one.
 *
 * - The scope is the bundle's folder name, or `okf` when the records span more
 *   than one bundle or the bundle is the repo root.
 *
 * - A record's bundle is the first of `bundleDirs` that holds it, at any
 *   depth, so records in a bundle's subfolders share its scope.
 */
export function buildCommitMessage(params: {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /** Whether the records' sign-offs were revoked, not made. @example false */
  isRevoke?: boolean | undefined;

  /** The records chosen for sign-off. @example [candidate] */
  selected: readonly Candidate[];
}): string {
  const { isRevoke = false, selected } = params;
  const bundleDirs = new Set(
    selected.map(({ filePath }) =>
      findBundleDir({ bundleDirs: params.bundleDirs, filePath })
    )
  );

  const types = new Set(selected.map(({ summary }) => summary.type));
  const [onlyBundle] = bundleDirs.size === 1 ? bundleDirs : [];
  const [onlyType] = types.size === 1 ? types : [];
  const noun = onlyType?.toLowerCase() ?? "okf";
  const count = selected.length;

  const bullets = selected.map(({ filePath, summary }) => {
    const fileName = path.posix.basename(filePath);

    return `- ${summary.title ?? fileName} (${fileName})`;
  });

  return [
    `docs(${scopeFor(onlyBundle)}): 📝 ${isRevoke ? "revoke sign-off on" : "verify"} ${count} ${noun} ${count === 1 ? "record" : "records"}`,
    "",
    ...bullets,
  ].join("\n");
}

/** The current UTC time, to the second, as a record writes it. */
export function currentTimestamp(): string {
  return DateTime.utc().startOf("second").toISO({ suppressMilliseconds: true });
}

/** Word a candidate's state as a short hint. */
export function describeState(candidate: Candidate): string {
  const hints: Record<RecordState, string> = {
    changed: "changed since you verified it",
    unverified: describeStatus(candidate),
    verified:
      candidate.sourceChanges === undefined
        ? "already verified, unchanged"
        : "a file it cites changed since its last sign-off",
  };

  return hints[candidate.state];
}

/**
 * Whether a record still needs a sign-off from the actor it was read for:
 * one that isn't current, or a current one older than a change to a file
 * the record cites.
 */
export function needsSignOff(candidate: Candidate): boolean {
  return (
    candidate.state !== "verified" || candidate.sourceChanges !== undefined
  );
}

/**
 * Work out every chosen record's new text, before anything is written.
 *
 * - Returns both lists, so a caller that already knows every record accepts
 *   (the texts it checked haven't changed) can take the edits as they are.
 *
 * - A caller treats any failure as "edit nothing".
 */
export function prepareEdits(params: {
  /** The sign-off time, in UTC. @example "2026-11-25T21:24:51Z" */
  at: string;

  /** The records chosen for sign-off. @example [candidate] */
  candidates: readonly Candidate[];

  /**
   * The display name written beside `verifiedBy`, if any.
   *
   * @example "Wolfgang Amadeus Mozart"
   */
  displayName: string | undefined;

  /** The `--stale-in` duration to set `stale_after` by. @example "P90D" */
  staleIn: string | undefined;

  /** How a new `verified` entry is laid out. @example "match" */
  style: EntryStyle;

  /** Who is signing off. @example "human:jjloneman" */
  verifiedBy: string;
}): PreparedEdits {
  const { at, candidates, displayName, staleIn, style, verifiedBy } = params;
  const staleAfter =
    staleIn === undefined ? undefined : addDuration({ at, duration: staleIn });

  const edits: RecordEdit[] = [];
  const failures: string[] = [];

  candidates.forEach(({ filePath, text }) => {
    const verified = signOffRecord({
      at,
      displayName,
      style,
      text,
      verifiedBy,
    });
    const result =
      verified.isOk && staleAfter !== undefined
        ? writeStaleAfter({ staleAfter, text: verified.text })
        : verified;

    if (result.isOk) {
      edits.push({ filePath, originalText: text, text: result.text });
    } else {
      failures.push(`${filePath}: ${result.reason}`);
    }
  });

  return { edits, failures };
}

/**
 * Write a signed-off record's `stale_after`, replacing any it holds, after
 * its `verified`, where a sign-off has just put one.
 */
export function writeStaleAfter(params: {
  /**
   * The time after which the sign-off goes stale.
   *
   * @example "2027-02-23T21:24:51Z"
   */
  staleAfter: Timestamp;

  /** The signed-off record's text. @example `"---\ntype: Decision\n---\n"` */
  text: string;
}): RecordVerification {
  const { staleAfter, text } = params;

  return writeFields({
    fields: [
      {
        after: FRONTMATTER_KEYS.verified,
        key: FRONTMATTER_KEYS.staleAfter,
        value: staleAfter,
      },
    ],
    text,
  });
}

/**
 * Add an ISO 8601 duration, which `--stale-in` checked, to a sign-off time,
 * in UTC to the second.
 */
function addDuration(params: {
  /** The sign-off time to add to. @example "2026-11-25T21:24:51Z" */
  at: Timestamp;

  /** The ISO 8601 duration to add. @example "P90D" */
  duration: string;
}): Timestamp {
  const { at, duration } = params;

  return DateTime.fromISO(at, { zone: "utc" })
    .plus(Duration.fromISO(duration))
    .toFormat("yyyy-MM-dd'T'HH:mm:ss'Z'");
}

/**
 * Word an unverified record's status for its hint.
 *
 * - A status OKF doesn't define, such as `wip`, is named as written, since
 *   "no status" would send someone looking for a field that's there.
 */
function describeStatus(candidate: Candidate): string {
  const { summary, text } = candidate;

  if (summary.status !== undefined) {
    return summary.status;
  }

  const written = readStatusText(text);

  if (written === undefined) {
    return "no status";
  }

  // The hint is one line of a terminal prompt, so the record's own text can't
  // break it, send the terminal control codes, or reorder it with bidi marks.
  const shown = written.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();

  return `status "${shown}", which OKF doesn't define`;
}

/**
 * Name a commit's scope after its one bundle, or `okf` for none or the root.
 */
function scopeFor(bundleDir: string | undefined): string {
  return bundleDir === undefined || bundleDir === "."
    ? "okf"
    : path.posix.basename(bundleDir);
}
