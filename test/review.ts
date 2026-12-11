/*
 * A draft finding and the review threads GitHub answers with, for the tests
 * of `okf review-comments` and its plan.
 */
import type { CheckFinding } from "../src/check-engine.ts";
import type { DraftFacts } from "../src/draft-facts.ts";
import type { ChangedFiles } from "../src/github-files.ts";
import type { ReviewThread } from "../src/review-plan.ts";

import { type ThreadCommands, wordComment } from "../src/review-wording.ts";

/** A blob the fabricated record holds at the head. */
export const BLOB = "aaaa1111";

/** A fabricated commit ID: the head the fabricated run checked. */
export const HEAD_COMMIT = "e8da3644c0b1e8da3644c0b1e8da3644c0b1e8da";

/** The lines a comment gives for the fabricated record. */
export const COMMANDS: ThreadCommands = {
  canReply: false,
  leaveDraft: "/okf leave-draft kb/a.md",
  verify: "/okf verify kb/a.md",
};

/** The facts of the fabricated record's outdated sign-off. */
export const FACTS: DraftFacts = {
  changedAt: "2026-10-03T09:05:00Z",
  signedOffAt: "2026-10-02T15:00:00Z",
  signedOffBy: "human:a",
};

/** A draft finding on the fabricated record. */
export const DRAFT: CheckFinding = {
  code: "T001",
  draft: FACTS,
  line: 3,
  message:
    "the record was marked as changed at 2026-10-03T09:05:00Z, after human:a's sign-off at 2026-10-02T15:00:00Z, so that sign-off no longer covers the record (§5.3) and its status is back to draft; okf verify signs it off again",
  path: "kb/a.md",
  rule: "draft",
  severity: "info",
};

/** A draft on the fabricated record that was never signed off. */
export const NEW_DRAFT: CheckFinding = {
  code: DRAFT.code,
  line: DRAFT.line,
  message: "the record's status is draft",
  path: DRAFT.path,
  rule: DRAFT.rule,
  severity: DRAFT.severity,
};

/** A fabricated commit ID a later run's comments name. */
export const NEXT_COMMIT = "0123456789abcdef0123456789abcdef01234567";

/** The fabricated pull request's page. */
export const PULL_URL = "https://github.com/acme/kb/pull/5";

/** The changed files, with their blobs, none removed. */
export function changed(
  entries: readonly (readonly [string, string])[]
): ChangedFiles {
  return { blobs: new Map(entries), removed: new Set() };
}

/**
 * A draft thread as `readReviewThread` reads it, on the fabricated record
 * at its blob, open and trusted, with each field given in place of its
 * default.
 */
export function reviewThread(params: Partial<ReviewThread>): ReviewThread {
  const path = params.path ?? DRAFT.path;
  const blob = params.blob ?? BLOB;

  return {
    blob,
    changedAt: "2026-12-09T10:00:00Z",
    code: "T001",
    commentBody: wordComment({
      blob,
      commit: HEAD_COMMIT,
      finding: { ...DRAFT, path },
    }),
    commentId: 7,
    commit: HEAD_COMMIT,
    editor: undefined,
    id: `T-${path}`,
    isResolved: false,
    path,
    threadPath: path,
    ...params,
  };
}

/** A review thread node, as GitHub's GraphQL API answers with it. */
export function reviewThreadNode(params: {
  /** The blob its marker names. @example "aaaa1111" */
  blob?: string;

  /** Its first comment's text, when not the draft's. @example "x" */
  body?: string;

  /** Its node ID. @example "T2" */
  id?: string;

  /** Whether it's resolved. @example true */
  isResolved?: boolean;

  /** Who made its first comment. @example "github-actions" */
  login?: string;

  /**
   * The file GitHub has it on, which `okf sign-off` trusts only when it's
   * the record its marker names; none, unless given.
   *
   * @example "kb/a.md"
   */
  threadPath?: string;
}): unknown {
  const {
    blob = BLOB,
    body = wordComment({ blob, commit: HEAD_COMMIT, finding: DRAFT }),
    id = "T1",
    isResolved = false,
    login = "github-actions",
    threadPath,
  } = params;

  return {
    comments: { nodes: [{ author: { login }, body, databaseId: 7 }] },
    id,
    isResolved,
    ...(threadPath === undefined ? {} : { path: threadPath }),
  };
}
