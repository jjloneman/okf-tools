/*
 * The report `okf check --format json` prints, whose shape is public: a
 * change to it bumps `CHECK_SCHEMA_VERSION`.
 */

import type { DraftFacts } from "./draft-facts.ts";
import type { SourceChangeFacts } from "./source-facts.ts";

/** A finding as `okf check` reports it. */
export type CheckFinding = {
  /**
   * The rule's code, as upstream's `validate.py` numbers it.
   *
   * @example "E005"
   */
  code: string;

  /**
   * Why a draft signed off before needs signing off again, on `T001` alone.
   *
   * @example `{ changedAt: "2026-10-03T09:00:00Z", … }`
   */
  draft?: DraftFacts;

  /**
   * The 1-based line it's on, or `null` when it's about a file that isn't
   * there.
   *
   * @example 3
   */
  line: null | number;

  /**
   * What's wrong, naming the spec section.
   *
   * @example "a log.md date heading must be YYYY-MM-DD (§9); found \"May 1\""
   */
  message: string;

  /**
   * The file's path from the repo root: a Markdown file in a bundle, or,
   * for a finding about the okf config (`C001`), the file that holds it.
   *
   * @example "docs/decisions/log.md"
   */
  path: string;

  /**
   * The rule's name.
   *
   * @example "log-date-heading"
   */
  rule: string;

  /**
   * How much it matters: an `error` fails the run.
   *
   * @example "error"
   */
  severity: CheckSeverity;

  /**
   * The commit that changed the cited file and the sign-off it came after,
   * on a `T007` for a committed change alone.
   *
   * @example `{ commit: "1a2b…", signedOffBy: "human:jjloneman", … }`
   */
  sourceChange?: SourceChangeFacts;

  /**
   * The cited sources its message names, in the order it names them, when
   * it names any.
   *
   * @example `[{ path: "src/check.ts", resource: "../../src/check.ts" }]`
   */
  sources?: readonly FindingSource[];
};

/**
 * What `okf check --format json` prints.
 *
 * - The shape is public: a change to it bumps `schemaVersion`.
 */
export type CheckReport = {
  /**
   * How many findings there are at each severity.
   *
   * @example `{ error: 1, info: 0, warning: 2 }`
   */
  counts: Record<CheckSeverity, number>;

  /**
   * How many Markdown files were checked.
   *
   * @example 12
   */
  filesChecked: number;

  /**
   * Every finding: the okf config's first, then the rest by bundle, then
   * path, then line.
   *
   * @example `[{ code: "E005", line: 3, … }]`
   */
  findings: CheckFinding[];

  /**
   * The version of this shape.
   *
   * @example 1
   */
  schemaVersion: typeof CHECK_SCHEMA_VERSION;

  /**
   * The files that couldn't be read, so weren't checked, and why.
   *
   * @example `[{ path: "docs/decisions/b.md", reason: "…" }]`
   */
  skipped: CheckSkipped[];
};

/**
 * How much a finding matters: an `error` breaks the bundle's conformance
 * with OKF, or is a near-miss fence or an anchor set twice, and fails the
 * run; a `warning` is a value OKF calls invalid or advises against, which
 * still conforms; `info` needs no fix.
 */
export type CheckSeverity = (typeof CHECK_SEVERITIES)[number];

/** A file `okf check` couldn't read, and why. */
export type CheckSkipped = {
  /**
   * Its path from the repo root.
   *
   * @example "docs/decisions/b.md"
   */
  path: string;

  /**
   * Why it couldn't be read, naming the path.
   *
   * @example "docs/decisions/b.md can't be read: EACCES: permission denied"
   */
  reason: string;
};

/** A cited source a finding's message names. */
export type FindingSource = {
  /** The path it resolves to, from the repo root. @example "src/check.ts" */
  path: string;

  /**
   * Its `resource`, as the record writes it and the message names it.
   *
   * @example "../../src/check.ts"
   */
  resource: string;
};

/**
 * The version of the JSON report's shape; `6` added `signedOffByDisplayName`
 * to `draft` and `sourceChange`.
 */
export const CHECK_SCHEMA_VERSION = 6;

/** The severities, from most to least serious. */
export const CHECK_SEVERITIES = ["error", "warning", "info"] as const;
