/*
 * A draft finding and the review threads GitHub answers with, for the tests
 * of `okf review-comments` and its plan.
 */
import type { CheckFinding } from "../src/check-engine.ts";

import { wordComment } from "../src/review-plan.ts";

/** A blob the fabricated record holds at the head. */
export const BLOB = "aaaa1111";

/** A draft finding on the fabricated record. */
export const DRAFT: CheckFinding = {
  code: "T001",
  draft: {
    changedAt: "2026-10-03T09:05:00Z",
    signedOffAt: "2026-10-02T15:00:00Z",
    signedOffBy: "human:a",
  },
  line: 3,
  message:
    "the record was marked as changed at 2026-10-03T09:05:00Z, after human:a's sign-off at 2026-10-02T15:00:00Z, so that sign-off no longer covers the record (§5.3) and its status is back to draft; okf verify signs it off again",
  path: "kb/a.md",
  rule: "draft",
  severity: "info",
};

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
}): unknown {
  const {
    blob = BLOB,
    body = wordComment({ blob, finding: DRAFT }),
    id = "T1",
    isResolved = false,
    login = "github-actions",
  } = params;

  return {
    comments: { nodes: [{ author: { login }, body, databaseId: 7 }] },
    id,
    isResolved,
  };
}
