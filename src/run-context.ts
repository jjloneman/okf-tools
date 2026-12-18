import type { EntryStyle } from "./frontmatter/types.ts";
import type { Output } from "./output.ts";

/**
 * What a command needs that works with no one's sign-off, such as
 * `okf index`, `okf tags` or `okf new`.
 */
export type BundleContext = {
  /**
   * How a new `generated` is laid out, from `okf.style`, for the commands
   * that write one; `match` when not given.
   *
   * @example "match"
   */
  style?: EntryStyle | undefined;
} & Pick<
  RunContext,
  "bundleDirs" | "cwd" | "excludeGlobs" | "output" | "repoRoot"
>;

/** What both run modes need once the arguments and config are resolved. */
export type RunContext = {
  /**
   * Bundle directories from the repo root, with `/` separators.
   *
   * @example `["docs/decisions", "docs/references"]`
   */
  bundleDirs: readonly string[];

  /**
   * The directory the command was run from, which record paths are relative
   * to.
   *
   * @example "/repo/docs"
   */
  cwd: string;

  /**
   * The display name `okf.displayNames` gives `verifiedBy`, which a sign-off
   * writes beside it; none when not given.
   *
   * @example "Wolfgang Amadeus Mozart"
   */
  displayName?: string | undefined;

  /**
   * Globs, relative to the repo root, of files and folders in the bundles
   * that hold no records.
   *
   * @example `["docs/decisions/README.md", "docs/drafts"]`
   */
  excludeGlobs: readonly string[];

  /**
   * Where the run prints its non-prompt lines.
   *
   * @example `createOutput("okf")`
   */
  output: Output;

  /**
   * The repo's root directory.
   *
   * @example "/repo"
   */
  repoRoot: string;

  /**
   * Whether an interactive sign-off asks `verifiedBy` for a display name:
   * the repo has a config and its `displayNames` has no key for them, not
   * even `null`.
   *
   * @example true
   */
  shouldAskDisplayName?: boolean | undefined;

  /**
   * Whether to commit the verified files.
   *
   * @example true
   */
  shouldCommit: boolean;

  /**
   * How long a sign-off holds, as an ISO 8601 duration, from `--stale-in`;
   * `undefined` leaves `stale_after` as it is.
   *
   * @example "P90D"
   */
  staleIn: string | undefined;

  /**
   * How a new `verified` event, or a new `generated`, is laid out, from
   * `okf.style`.
   *
   * @example "match"
   */
  style: EntryStyle;

  /**
   * The OKF actor a `verified` entry is recorded as.
   *
   * @example "human:jjloneman"
   */
  verifiedBy: string;
};
