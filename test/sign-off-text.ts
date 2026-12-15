/*
 * Generated sign-off comments, imported as `#test/sign-off-text`, for the
 * property tests that check the comments job and a `/okf leave-draft` run
 * agree on the comment and its count.
 *
 * - Each case is the record states a comments job writes the comment from,
 *   and the changed files' blobs, as the job would see them: a record that
 *   waits to be verified is in the diff at its blob, as `listRecordStates`
 *   puts it.
 */

import fc from "fast-check";
import { DateTime } from "luxon";

import type { CheckFinding } from "../src/check-report.ts";
import type { RecordState } from "../src/sign-off-states.ts";

import { wordSignOffComment } from "../src/sign-off-comment-text.ts";
import { HEAD_COMMIT } from "./review.ts";

/** One generated comment's input. */
export type CommentCase = {
  /** The changed files' blobs, by path. @example `new Map()` */
  files: ReadonlyMap<string, string>;

  /** Whether the repo blocks drafts. @example false */
  isBlocked: boolean;

  /** Each record's state, one per path. @example [] */
  states: readonly RecordState[];

  /**
   * Each record's title, by path, for those that have one.
   *
   * @example `new Map([["kb/a.md", "A"]])`
   */
  titles?: ReadonlyMap<string, string>;
};

/** The fabricated pull request's page. */
export const PULL_URL = "https://github.com/acme/kb/pull/5";

/** The time the generated comments were checked at. */
const NOW = DateTime.fromISO("2026-12-09T18:04:00Z", { zone: "utc" });

/** One record's state and whether the diff holds it. */
const RECORD_ARB = fc.record({
  blob: fc.stringMatching(/^[0-9a-f]{4}$/u),
  isInDiff: fc.boolean(),
  isNew: fc.boolean(),
  left: fc.record({
    commentId: fc.integer({ max: 999_999, min: 1 }),
    login: fc.constantFrom("ann", "jj", "mona_acme", "renovate[bot]"),
  }),
  state: fc.constantFrom(
    "draft",
    "elsewhere",
    "removed",
    "settled",
    "sign-off"
  ),
  title: fc.option(
    fc.oneof(
      fc.string(),
      fc.constantFrom(
        "A [b] `c` \\ d",
        "x](u) · `kb/r0 x.md` · not verified: ",
        "@ann <!-- & -->",
        "  \n  "
      )
    ),
    { nil: undefined }
  ),
});

/** A comment's records, each at its own path, and the diff's blobs. */
export const COMMENT_CASE_ARB: fc.Arbitrary<CommentCase> = fc
  .tuple(fc.array(RECORD_ARB, { maxLength: 8 }), fc.boolean())
  .map(([records, isBlocked]) => {
    const files = new Map<string, string>();
    const titles = new Map<string, string>();
    const states = records.map((record, index): RecordState => {
      const path = `kb/r${String(index)} x.md`;
      const isInDiff = record.isInDiff || record.state === "sign-off";

      if (record.title !== undefined) {
        titles.set(path, record.title);
      }

      if (isInDiff) {
        files.set(path, record.blob);
      }

      const base = { path };

      switch (record.state) {
        case "draft": {
          return { ...base, left: { ...record.left }, state: "draft" };
        }

        case "sign-off": {
          return {
            ...base,
            blob: record.blob,
            isNew: record.isNew,
            state: "sign-off",
          };
        }

        default: {
          return { ...base, state: record.state };
        }
      }
    });

    return { files, isBlocked, states, titles };
  });

/**
 * Word a case's comment as the comments job would, at `HEAD_COMMIT` unless
 * given, in a repo that blocks drafts only when it says so.
 */
export function wordCase(
  params: {
    /** The head the comment is as of. @example "4c2a9f0e…" */
    commitId?: string;

    /**
     * The drafts `okf check` reported, whose facts each row folds under it.
     *
     * @example `[{ code: "T001", path: "kb/a.md", … }]`
     */
    drafts?: readonly CheckFinding[];

    /** Whether to offer the checkbox. @example true */
    hasCheckbox?: boolean;

    /** Whether the repo blocks drafts. @example true */
    isBlocked?: boolean;

    /** The logins in `okf.signers`. @example ["jj"] */
    signers?: readonly string[];
  } & Omit<CommentCase, "isBlocked">
): string {
  const {
    commitId = HEAD_COMMIT,
    drafts = [],
    hasCheckbox = false,
    isBlocked = false,
    signers = ["jj"],
  } = params;

  return wordSignOffComment({
    commitId,
    drafts,
    files: params.files,
    hasCheckbox,
    isBlocked,
    lineFor: (record) => ({
      ...record,
      commit: commitId,
      ...(isBlocked ? { isBlocked } : {}),
    }),
    now: NOW,
    pullUrl: PULL_URL,
    signers,
    states: params.states,
    titles: params.titles ?? new Map(),
  });
}
