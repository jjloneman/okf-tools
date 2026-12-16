/*
 * What `okf init --list` reports: the shape of `--format json`, which is
 * public API, and of the rows it's built from.
 */

/** One part okf-tools offers, as it stands in the repo. */
export type ListedPart = {
  /**
   * The part's name, which stays the same across releases.
   *
   * @example "claude-hook"
   */
  name: string;

  /**
   * The part's title, as the text report prints it.
   *
   * @example "Claude Code hook"
   */
  title: string;
} & PartReading;

/** How a part stands in the repo, and what to do about it. */
export type PartReading = {
  /**
   * What was found.
   *
   * @example "no okf hook in .claude/settings.json"
   */
  detail: string;

  /**
   * The steps that add or fix the part, in order: a command to run, or an
   * edit to make where there's no command. Empty when there's nothing to do.
   *
   * @example `["pnpm exec okf init --claude-hook"]`
   */
  next: readonly string[];

  /** How the part stands. @example "missing" */
  state: PartState;
};

/** What `okf init --list --format json` prints. */
export type PartsReport = {
  /**
   * Every part, in the order the text report prints them.
   *
   * @example `[{ name: "okf-tools", state: "in-use", … }]`
   */
  parts: readonly ListedPart[];

  /**
   * Why `package.json` or its `okf` config can't be read, which leaves the
   * parts that depend on it unchecked, or `null` when it can.
   *
   * @example "`okf.bundles` in package.json must be a list of directories."
   */
  problem: null | string;

  /**
   * The okf-tools version the repo has, as `package.json` asks for it or as
   * it's installed, or `null` when it has none.
   *
   * @example "0.5.0"
   */
  repoVersion: null | string;

  /** The report's shape, as a whole number. @example 1 */
  schemaVersion: number;

  /**
   * The okf-tools version that made the report, whose parts it lists.
   *
   * @example "0.7.0"
   */
  version: string;
};

/**
 * How a part stands in the repo: there and current, there but partial or out
 * of date, not there, or not one the repo can use or wants.
 */
export type PartState = (typeof PART_STATES)[number];

/** Every state a part can have. */
export const PART_STATES = [
  "in-use",
  "missing",
  "not-applicable",
  "outdated",
] as const;

/** The version of the JSON report's shape, bumped when a change breaks it. */
export const LIST_SCHEMA_VERSION = 1;
