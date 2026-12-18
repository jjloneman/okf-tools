/*
 * The checks on a record's text that decide whether `okf verify` lists it,
 * shared by `repo.ts`, which reads it from the disk, and `okf sign-off`,
 * which reads it through GitHub's API, so the two never disagree.
 *
 * - Nothing here touches the file system; only the state and the
 *   generation time read the clock.
 */

import { isMap } from "yaml";

import type { Candidate } from "./records.ts";

import { splitFrontmatter } from "./frontmatter/fence.ts";
import {
  findFrontmatterProblem,
  getRecordState,
  isGeneratedAhead,
  isVerifiedAhead,
  readRecordSummary,
  type RecordState,
  type RecordTimes,
} from "./frontmatter/read.ts";
import { parseFrontmatter } from "./frontmatter/shared.ts";
import { findSignOffProblem } from "./frontmatter/sign-off.ts";
import { readTime } from "./frontmatter/timestamps.ts";
import { toTerminalLine } from "./output.ts";

/** What a record's text is, for a listing. */
export type CheckedText =
  | {
      /**
       * A record, with its state, summary and text.
       *
       * @example "record"
       */
      kind: "record";

      /**
       * The record, but its path.
       *
       * @example `{ state: "unverified", summary, text: "---\n…" }`
       */
      record: Omit<Candidate, "filePath">;
    }
  | {
      /**
       * It isn't a concept, so it isn't a record (§3.2).
       *
       * @example "notRecord"
       */
      kind: "notRecord";

      /**
       * Why, as a clause.
       *
       * @example "has no frontmatter block"
       */
      problem: string;
    }
  | {
      /**
       * Its frontmatter can't be read or isn't a mapping, or the sign-off would
       * refuse it.
       *
       * @example "invalid"
       */
      kind: "invalid";

      /**
       * Why, as a clause.
       *
       * @example "generated.at is ahead of the clock; fix its time zone"
       */
      problem: string;
    };

/**
 * Check a record's text as `okf verify` does before listing it: its
 * frontmatter, then, unless only read, whether the sign-off would refuse it
 * and whether it was generated ahead of the clock.
 */
export function checkRecordText(params: {
  /**
   * The display name the sign-off would write beside `verifiedBy`, if any,
   * so the check refuses what the sign-off would; a read for a report gives
   * none.
   *
   * @example "Wolfgang Amadeus Mozart"
   */
  displayName: string | undefined;

  /**
   * Whether it's read for a report, skipping the refusals an edit needs.
   *
   * @example true
   */
  isReadOnly: boolean;

  /** The record's text. @example `"---\ntype: Decision\n---\n"` */
  text: string;

  /** The actor its state is read for. @example "human:jjloneman" */
  verifiedBy: string;
}): CheckedText {
  const { displayName, isReadOnly, text, verifiedBy } = params;
  const problem = findFrontmatterProblem(text) ?? findShapeProblem(text);

  if (problem !== undefined) {
    return { kind: "invalid", problem };
  }

  const summary = readRecordSummary({ text, verifiedBy });

  if (summary === undefined) {
    return { kind: "notRecord", problem: "has no frontmatter block" };
  }

  // The same read of `type` as `okf check`'s W120, so the two agree.
  const { type } = summary;

  if (type === undefined) {
    return {
      kind: "notRecord",
      problem: "has no `type` in its frontmatter, or an empty one",
    };
  }

  const record = {
    state: readListedState(summary),
    summary: { ...summary, type },
    text,
  };

  // A report only reads the record, so what would stop an edit doesn't
  // matter to it.
  if (isReadOnly) {
    return { kind: "record", record };
  }

  // A layout the sign-off refuses is reported now, since choosing it would
  // stop the records chosen with it from being written too.
  const editProblem = findSignOffProblem({ displayName, text, verifiedBy });

  if (editProblem !== undefined) {
    return { kind: "invalid", problem: editProblem };
  }

  // No sign-off can be dated against a generation time that can't be read,
  // and one that can't be read can't be checked against the clock either.
  if (
    summary.generatedAt !== undefined &&
    !readTime(summary.generatedAt).isValid
  ) {
    return {
      kind: "invalid",
      problem: `generated.at ${toTerminalLine(summary.generatedAt)} isn't a date-time with an offset or a date (§5), so no sign-off can be dated against it; run okf touch to stamp it again`,
    };
  }

  // No sign-off made now can follow a generation time still to come, and an
  // older one would hide the regeneration, so its time zone is fixed first.
  return isGeneratedAhead(summary)
    ? {
        kind: "invalid",
        problem: "generated.at is ahead of the clock; fix its time zone",
      }
    : { kind: "record", record };
}

/**
 * Find frontmatter that parses but isn't a mapping, such as a list, which
 * `okf check` reports as `E002` rather than as no concept.
 */
function findShapeProblem(text: string): string | undefined {
  const block = splitFrontmatter(text);
  const contents =
    block === undefined ? null : parseFrontmatter(block.text).contents;

  return contents === null || isMap(contents)
    ? undefined
    : "frontmatter isn't a mapping of keys to values";
}

/**
 * Judge a listed record's state, reading the clock as `getRecordState` never
 * does.
 *
 * - A sign-off still to come would hide every regeneration until the clock
 *   passed it, so it counts as `changed`, whatever the generation time.
 */
function readListedState(summary: RecordTimes): RecordState {
  return isVerifiedAhead(summary) ? "changed" : getRecordState(summary);
}
