/*
 * Fabricated records and the stamps they hold, shared across the tests.
 *
 * - Pure strings and builders with no side effects, so a test of pure text
 *   loads no git or disk helper; `test/repo.ts` re-exports the builders.
 *
 * - An exported text built from other names is joined with `+`, so it keeps
 *   the `string` annotation `isolatedDeclarations` needs, which lint drops
 *   from a template.
 */

import type {
  TrustTier,
  VerifyRecordParams,
} from "../src/frontmatter/types.ts";

import { getTrustTier, readRecordSummary } from "../src/frontmatter/read.ts";

/** The body every fabricated record shares. */
export const BODY = "\n# Title\n\nBody text.\n";

/** A record no rule finds anything in. */
export const CONCEPT_A: string = record(["type: Decision", 'title: "A"']);

/** A draft record's frontmatter lines, never signed off. */
export const DRAFT_LINES: readonly string[] = [
  "type: Decision",
  'title: "What every export promises"',
  "status: draft",
  "generated: { by: claude-code/model, at: 2026-10-01T15:00:00Z }",
];

/** A fabricated draft whose `generated` an edit has made stale. */
export const DRAFT_RECORD: string = record([
  "type: Decision",
  "status: draft",
  "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
]);

/** The frontmatter lines every record of a sign-off test starts with. */
export const HEAD_LINES = [
  "type: Decision",
  'title: "B"',
  "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
] as const;

/** The record every move test moves, unless it says otherwise. */
export const MOVE_FROM = "docs/decisions/a.md";

/** The record every `okf new` test writes, unless it names another. */
export const NEW_RECORD_PATH = "docs/decisions/new.md";

/**
 * Drafts in `docs/decisions` that OKF v0.3 §3.2 doesn't call concepts, by
 * path: no `type`, an empty or null one, and one under a dot-folder or named
 * with a dot, each of which every listing leaves out.
 */
export const NON_CONCEPTS: Readonly<Record<string, string>> = {
  "docs/decisions/.dotted.md": draftRecord("Dotted"),
  "docs/decisions/.drafts/hidden.md": draftRecord("Hidden"),
  "docs/decisions/empty-type.md": record(['type: ""', "status: draft"]),
  "docs/decisions/no-type.md": record(['title: "No type"', "status: draft"]),
  "docs/decisions/null-type.md": record(["type: ~", "status: draft"]),
};

/** The `generated` mapping a record holds before it's re-stamped. */
export const OLD_STAMP = "{ by: claude-code/2.1.0, at: 2026-10-01T15:00:00Z }";

/** Why the edits refuse `refusedRecord()`, after its path. */
export const REFUSAL_REASON =
  "`verified` holds a single value, not an entry or a list; edit the record by hand";

/** A valid root `index.md`, declared v0.3. */
export const ROOT_INDEX = '---\nokf_version: "0.3"\n---\n# KB\n';

/** The time a fixture's sign-off holds, or a test's sign-off writes. */
export const SIGNED_AT = "2026-10-02T13:30:00Z";

/**
 * The time the fake clock is set to, which a re-stamp writes as
 * `generated.at` and a sign-off as `verified.at`.
 */
export const STAMP_AT = "2026-11-25T10:00:00Z";

/** The producer each re-stamp is given as its `by`, as `generated.by`. */
export const STAMP_BY = "claude-code/2.2.0";

/**
 * The `generated` mapping a re-stamp writes, from `STAMP_BY` and `STAMP_AT`,
 * both double-quoted.
 */
export const NEW_STAMP: string =
  '{ by: "' + STAMP_BY + '", at: "' + STAMP_AT + '" }';

/** Who signs records off in the tests. */
export const VERIFIED_BY = "human:jjloneman";

/** The sign-off most tests make: `VERIFIED_BY` at `SIGNED_AT`. */
export const VERIFY_OPTIONS: Pick<VerifyRecordParams, "at" | "verifiedBy"> = {
  at: SIGNED_AT,
  verifiedBy: VERIFIED_BY,
};

/** A record of the type `Decision`, with more frontmatter lines. */
export function concept(lines: readonly string[]): string {
  return record(["type: Decision", ...lines]);
}

/** A fabricated draft record with the given title. */
export function draftRecord(title: string): string {
  return record([
    "type: Decision",
    `title: "${title}"`,
    "status: draft",
    "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
  ]);
}

/** Read the trust tier of a record's text, unverified when it has none. */
export function readTier(text: string): TrustTier {
  return getTrustTier({
    generatedAt: undefined,
    ...readRecordSummary({ text, verifiedBy: VERIFIED_BY }),
  });
}

/** Build a fabricated record from its frontmatter lines. */
export function record(frontmatter: readonly string[]): string {
  return `---\n${frontmatter.join("\n")}\n---\n${BODY}`;
}

/**
 * A fabricated draft of the given type whose `verified` holds a single
 * value, which the edits refuse.
 */
export function refusedRecord(type: string): string {
  return record([`type: ${type}`, "status: draft", "verified: human:someone"]);
}

/** A fabricated record signed off by `by` after it was generated. */
export function verifiedRecord(params: {
  /** Who signed the record off. @example "human:jjloneman" */
  by: string;

  /** The record's `title`. @example "What every export promises" */
  title: string;
}): string {
  const { by, title } = params;

  return record([
    "type: Decision",
    `title: "${title}"`,
    "status: stable",
    "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
    `verified: { by: ${by}, at: ${SIGNED_AT} }`,
  ]);
}
