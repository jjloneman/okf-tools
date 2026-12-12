/*
 * A draft finding and its facts, for the tests of `okf review-comments`,
 * its plan and its comment.
 */
import type { CheckFinding } from "../src/check-engine.ts";
import type { DraftFacts } from "../src/draft-facts.ts";
import type { ChangedFiles } from "../src/github-files.ts";

/** A blob the fabricated record holds at the head. */
export const BLOB = "aaaa1111";

/** A fabricated commit ID: the head the fabricated run checked. */
export const HEAD_COMMIT = "e8da3644c0b1e8da3644c0b1e8da3644c0b1e8da";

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

/** The changed files, with their blobs, none added or removed. */
export function changed(
  entries: readonly (readonly [string, string])[]
): ChangedFiles {
  return { added: new Set(), blobs: new Map(entries), removed: new Set() };
}
