/*
 * Signs a record off by editing its frontmatter in place.
 *
 * - Edits replace only the characters they change, at the positions the
 *   parser reports, never a YAML round-trip, so nothing else in the file is
 *   reformatted.
 *
 * - Every edit is planned against one parse and applied from the end of the
 *   text, and `checkMeaning` checks the result before it is returned.
 *
 * - Nothing here touches the file system or the clock; the caller passes the
 *   timestamp in.
 */

import {
  hasUnwritableCharacter,
  normalizeActor,
  quoteEscaped,
  UNWRITABLE_ACTOR,
} from "../actor.ts";
import { checkDisplayName } from "../display-name-rule.ts";
import { findFenceProblem, splitFrontmatter } from "./fence.ts";
import { readEditableLayout } from "./layout.ts";
import { checkMeaning, findAmbiguity } from "./meaning.ts";
import { refuseLayout } from "./refuse.ts";
import {
  describeYamlErrors,
  ENTRY_STYLE_NAMES,
  isEntryStyle,
  parseFrontmatter,
} from "./shared.ts";
import { applyEdits, writeScalar } from "./text-edit.ts";
import { isWritableTimestamp } from "./timestamps.ts";
import {
  ENTRY_STYLES,
  RECORD_STATUSES,
  REFUSAL_KINDS,
  type RefusalKind,
  type VerifyRecordParams,
} from "./types.ts";
import { planVerifiedEdit } from "./verified-edit.ts";

/**
 * The timestamp `findEditProblem` and `findSignOffProblem` plan with; no
 * refusal depends on it, since any valid timestamp is written as one value on
 * one line, and the last second of the year 9999 in UTC is before only a
 * `generated.at` past it, written with a negative offset.
 */
export const LISTING_AT = "9999-12-31T23:59:59Z";

/** What `findEditProblem` needs: the record, and who would sign it. */
export type FindEditProblemParams = Pick<
  VerifyRecordParams,
  "displayName" | "text" | "verifiedBy"
>;

/** The outcome of verifying one record: its new text, or why it was refused. */
export type RecordVerification =
  | {
      /**
       * Whether the record was verified; `false` here.
       *
       * @example false
       */
      isOk: false;

      /**
       * Why the record can't be verified, as a code to switch on.
       *
       * @example "noFrontmatter"
       */
      kind: RefusalKind;

      /**
       * Why the record can't be verified, in words.
       *
       * @example "no frontmatter block"
       */
      reason: string;
    }
  | {
      /**
       * Whether the record was verified; `true` here.
       *
       * @example true
       */
      isOk: true;

      /**
       * The record's new text.
       *
       * @example `"---\nstatus: stable\n---\n"`
       */
      text: string;
    };

/**
 * Say why a record can't be signed off by `verifiedBy` as it stands, so a
 * listing can report it before anyone chooses it.
 *
 * - It plans with a fixed, valid timestamp, so it never reports the refusal
 *   `verifyRecord` gives for a caller's own `at`.
 *
 * - It plans in the default style, `match`, since no refusal depends on the
 *   style; the property tests check every style against every layout.
 *
 * - It reports only `verifyRecord`'s refusals; `findSignOffProblem` reports
 *   `signOffRecord`'s.
 *
 * @returns the refusal `verifyRecord` would give, or `undefined` when none.
 */
export function findEditProblem(
  params: FindEditProblemParams
): string | undefined {
  const result = verifyRecord({ ...params, at: LISTING_AT });

  return result.isOk ? undefined : result.reason;
}

/**
 * Mark a record verified: `draft` becomes `stable`, and `verifiedBy` gains a
 * `verified` event at `at`, or has its latest renewed.
 *
 * - The signer's latest event is renewed when nothing changed since it, and
 *   otherwise a new event is appended, every earlier event kept as history
 *   (§5.3); `planVerifiedEdit` says when each is done.
 *
 * - Only the layouts `readEditableLayout` allows are edited; any other, or
 *   frontmatter that isn't valid YAML, is refused for a person to edit by hand.
 *
 * - An `at` that isn't a timestamp as `VerifyRecordParams` describes is
 *   refused, so every sign-off it writes can be dated; it reads as `verified`
 *   since `at` is written with milliseconds when it falls in the same second
 *   as a later `generated.at`, and one still before `generated.at` is refused,
 *   since it would never be current.
 *
 * - A refusal carries a `kind` to switch on, beside its `reason`.
 *
 * - A first event lands after the `generated` field, or after `status` when
 *   there is no `generated`, or at the end, bare or in a `-` list as `style`
 *   says, `match` by default.
 *
 * - A new event has `by` and `at` double-quoted, `by` composed (NFC), and a
 *   renewed `at` is written double-quoted.
 *
 * - A `displayName` goes in the event as `x-okf-display-name`, quoted and
 *   composed; a renewal adds, rewrites or takes out the event's own to match,
 *   and a name `checkDisplayName` refuses is refused as `invalidParams`.
 *
 * - Everything outside the edited characters, line endings included, is kept
 *   byte for byte, `x-okf-restamp-reason` too; `signOffRecord` is the
 *   sign-off `okf verify` makes, which also takes that reason out.
 */
export function verifyRecord(params: VerifyRecordParams): RecordVerification {
  const { at, style = ENTRY_STYLES.match, text: recordText } = params;
  const verifiedBy = normalizeActor(params.verifiedBy);
  const displayName = params.displayName?.normalize("NFC");

  // A control character would be written as an escape, and an override
  // shows the name in another order than it's stored.
  if (hasUnwritableCharacter(verifiedBy)) {
    return {
      isOk: false,
      kind: REFUSAL_KINDS.invalidParams,
      reason: `the signer's name ${UNWRITABLE_ACTOR}`,
    };
  }

  const nameProblem =
    displayName === undefined ? undefined : checkDisplayName(displayName);

  if (displayName !== undefined && nameProblem !== undefined) {
    return {
      isOk: false,
      kind: REFUSAL_KINDS.invalidParams,
      reason: `the display name ${quoteEscaped(displayName)} ${nameProblem}`,
    };
  }

  // Any other `at` would be written as a sign-off the reads can't date, or
  // one other tools date differently.
  if (!isWritableTimestamp(at)) {
    return {
      isOk: false,
      kind: REFUSAL_KINDS.invalidParams,
      reason: `the timestamp ${JSON.stringify(at)} isn't an RFC 3339 date and time with seconds and a zone, such as 2026-10-02T13:30:00Z`,
    };
  }

  // A caller without the types could pass any value, which would otherwise
  // write inline without a word.
  if (!isEntryStyle(style)) {
    return {
      isOk: false,
      kind: REFUSAL_KINDS.invalidParams,
      reason: `the style ${JSON.stringify(style)} isn't one of ${ENTRY_STYLE_NAMES}`,
    };
  }

  const block = splitFrontmatter(recordText);

  if (block === undefined) {
    return {
      isOk: false,
      kind: REFUSAL_KINDS.noFrontmatter,
      reason: findFenceProblem(recordText) ?? "no frontmatter block",
    };
  }

  const { lineBreak, text } = block;
  const doc = parseFrontmatter(text);
  const inputProblem = describeYamlErrors(doc);

  if (inputProblem !== undefined) {
    return {
      isOk: false,
      kind: REFUSAL_KINDS.invalidYaml,
      reason: inputProblem,
    };
  }

  // YAML 1.2 ends a line at a lone carriage return, though the parser reads
  // it as text, so other tools could read the edited record differently.
  if (/\r(?!\n)/u.test(text)) {
    return refuseLayout({
      problem:
        "the frontmatter holds a carriage return that doesn't end a line",
    });
  }

  const ambiguity = findAmbiguity(doc);

  if (ambiguity !== undefined) {
    return refuseLayout({ problem: ambiguity });
  }

  const layout = readEditableLayout({ doc, text, verifiedBy });

  if (!layout.isOk) {
    return refuseLayout({ problem: layout.reason });
  }

  const plan = planVerifiedEdit({
    at,
    displayName,
    doc,
    layout: layout.layout,
    lineBreak,
    style,
    text,
    verifiedBy,
  });

  if (plan.problem !== undefined) {
    return refuseLayout({ problem: plan.problem });
  }

  // An event before `generated.at` is never current (§5.3), so writing one
  // would only add history no read trusts; the CLI refuses the same record.
  if (!plan.isCurrent) {
    return {
      isOk: false,
      kind: REFUSAL_KINDS.invalidParams,
      reason: `the timestamp ${JSON.stringify(at)} is before generated.at, so the sign-off would never be current`,
    };
  }

  const edits = [...plan.edits];
  const { status } = layout.layout;

  if (status !== undefined) {
    edits.push(
      writeScalar({ node: status, text, value: RECORD_STATUSES.stable })
    );
  }

  const edited = applyEdits({ edits, text });

  const editedDoc = parseFrontmatter(edited);
  const meaningProblem = checkMeaning({
    at: plan.at,
    displayName,
    doc,
    editedDoc,
    isList: plan.isList,
    shouldAppend: plan.shouldAppend,
    verifiedBy,
  });

  if (meaningProblem !== undefined) {
    return refuseLayout({ problem: meaningProblem });
  }

  return {
    isOk: true,
    text: [
      recordText.slice(0, block.start),
      edited,
      recordText.slice(block.end),
    ].join(""),
  };
}
