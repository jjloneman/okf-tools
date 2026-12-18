/*
 * The `unsigned-not-draft` house rule: a record no current sign-off covers,
 * whose `status` isn't `draft` either, so nothing that lists drafts, such as
 * the sign-off comment on a pull request, says it's waiting for one.
 *
 * - A record is judged as `okf status` judges it, by `checkRecordText`, once
 *   for each signer the repo names, and is fine when any one's sign-off is
 *   current, as `okf dashboard` has it.
 *
 * - A cited file that changed, or a `stale_after` that passed, isn't a
 *   reason, since the text is still the one signed off.
 */

import type { CheckRule, RuleHit } from "./check-engine.ts";

import { type CheckedFile, readNodeLine } from "./check-file.ts";
import {
  isGeneratedAhead,
  isVerifiedAhead,
  readStatusText,
  type RecordState,
  type RecordTimes,
} from "./frontmatter/read.ts";
import { FRONTMATTER_KEYS } from "./frontmatter/shared.ts";
import { readTime } from "./frontmatter/timestamps.ts";
import { RECORD_STATUSES } from "./frontmatter/types.ts";
import { isBlank } from "./frontmatter/values.ts";
import { checkRecordText } from "./record-text.ts";
import { readParsed } from "./spec-readers.ts";
import { readCurrentEvents } from "./trust-events.ts";

/** A rule's check of one file. */
type FileCheck = NonNullable<CheckRule["checkFile"]>;

/** A file, and the actors whose sign-off counts for it. */
type SignedFileParams = {
  /**
   * The file to judge.
   *
   * @example `readCheckedFile({ … })`
   */
  file: CheckedFile;

  /**
   * Every actor whose sign-off counts, from `listSigningActors`.
   *
   * @example ["human:jjloneman"]
   */
  signers: readonly string[];
};

/** Where a record stands with one signer. */
type Standing = {
  /**
   * The record's state, read for the signer.
   *
   * @example "changed"
   */
  state: RecordState;

  /**
   * When it was generated, and when the signer last signed it off.
   *
   * @example `{ generatedAt: "2026-10-03T09:00:00Z", verifiedAt: undefined }`
   */
  times: RecordTimes;
};

/**
 * Report a record that needs a sign-off but isn't a draft, on its `status`
 * line, or on the first line when it has none.
 *
 * - With no signer named, no record can be judged, so it finds nothing; nor
 *   does it in a file that isn't a record, as `checkRecordText` reads one.
 *
 * - The message names the command that makes it a draft, or a hand edit where
 *   that command would re-stamp a `generated` that's still true.
 */
export function checkUnsigned(params: SignedFileParams): RuleHit[] {
  const { file, signers } = params;
  const parsed = readParsed(file);

  if (file.kind !== "markdown" || parsed === undefined) {
    return [];
  }

  const node = parsed.get(FRONTMATTER_KEYS.status);
  const status = isBlank(node) ? undefined : readStatusText(file.text);

  // One is listed as waiting already, and one is retired.
  if (
    status === RECORD_STATUSES.deprecated ||
    status === RECORD_STATUSES.draft
  ) {
    return [];
  }

  const standings = signers.flatMap((verifiedBy) =>
    readStanding({ text: file.text, verifiedBy })
  );

  return standings.length === 0 ||
    standings.some(({ state }) => state === "verified")
    ? []
    : [
        {
          line: readNodeLine({ file, node }),
          message: `${describeCause(standings)}, but ${describeStatus(status)}, so it isn't listed as waiting for a sign-off; ${describeFix({ hasSignOff: readCurrentEvents(parsed).length > 0, standings, status })}`,
        },
      ];
}

/**
 * Keep a rule's check quiet on a record `checkUnsigned` reports, which says
 * the same and what to do, so the record gets one finding.
 */
export function withoutUnsigned(
  params: {
    /** The check to quiet. @example `(file) => []` */
    checkFile: FileCheck;
  } & Pick<SignedFileParams, "signers">
): FileCheck {
  const { checkFile, signers } = params;

  return (file) => {
    const hits = checkFile(file);

    return hits.length > 0 && checkUnsigned({ file, signers }).length > 0
      ? []
      : hits;
  };
}

/** Say why no sign-off covers the record, as the first half of a sentence. */
function describeCause(standings: readonly Standing[]): string {
  if (standings.some(({ times }) => isGeneratedAhead(times))) {
    return "generated.at is later than now, so no sign-off covers the record";
  }

  if (standings.some(({ times }) => isVerifiedAhead(times))) {
    return "the record's sign-off is dated later than now, so it doesn't count";
  }

  if (standings.some(isEdited)) {
    return "the record changed after it was signed off, so no sign-off covers it";
  }

  return standings.some(({ times }) => isVerifiedUnreadable(times))
    ? "the time of the record's sign-off can't be read, so it doesn't count"
    : "no signer the okf config's verifiedBy or signers names has signed the record off";
}

/** Say how to make the record a draft, leaving `generated` true. */
function describeFix(params: {
  /**
   * Whether a sign-off still counts for `T006`, such as one by an actor the
   * config doesn't name.
   *
   * @example false
   */
  hasSignOff: boolean;

  /**
   * Where the record stands with each signer.
   *
   * @example `[{ state: "unverified", times }]`
   */
  standings: readonly Standing[];

  /** The record's `status` as written, if it has one. @example "published" */
  status: string | undefined;
}): string {
  const { hasSignOff, standings, status } = params;
  const isRestampTrue = standings.some(
    (standing) => isGeneratedAhead(standing.times) || isEdited(standing)
  );

  // `okf touch --draft` keeps a status OKF doesn't define, and `T006` asks
  // for a re-stamp once one changes under a sign-off that still counts.
  if (
    status !== undefined &&
    status !== RECORD_STATUSES.stable &&
    (isRestampTrue || hasSignOff)
  ) {
    return "write `status: draft` by hand, then run okf touch";
  }

  return isRestampTrue
    ? "run okf touch --draft"
    : "write `status: draft` by hand, so generated still says who wrote the text and when";
}

/** Say what the record's `status` is, as the second half of a sentence. */
function describeStatus(status: string | undefined): string {
  if (status === undefined) {
    return "it has no status, which OKF reads as stable (§5.4)";
  }

  return status === RECORD_STATUSES.stable
    ? "its status is stable"
    : `its status is "${status}", which OKF doesn't define (§5.4)`;
}

/**
 * Say whether someone edited the record after the signer signed it off.
 *
 * - A sign-off ahead of the clock, or whose time can't be read, reads as
 *   changed too, though no one edited the record, so a re-stamp would claim
 *   an edit.
 */
function isEdited({ state, times }: Standing): boolean {
  return (
    state === "changed" &&
    !isVerifiedAhead(times) &&
    !isVerifiedUnreadable(times)
  );
}

/** Say whether the signer signed the record off at a time no one can read. */
function isVerifiedUnreadable({ verifiedAt }: RecordTimes): boolean {
  return verifiedAt !== undefined && !readTime(verifiedAt).isValid;
}

/** Read where a record stands with one signer, or nothing if it can't be. */
function readStanding(params: {
  /** The record's text. @example `"---\ntype: Decision\n---\n"` */
  text: string;

  /** The signer to read it for. @example "human:jjloneman" */
  verifiedBy: string;
}): Standing[] {
  const read = checkRecordText({
    ...params,
    displayName: undefined,
    isReadOnly: true,
  });

  return read.kind === "record"
    ? [{ state: read.record.state, times: read.record.summary }]
    : [];
}
