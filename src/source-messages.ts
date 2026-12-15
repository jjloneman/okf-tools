/*
 * What `T007` and `T008` say of a cited file that changed or is gone, kept
 * apart from `source-rules.ts`, which finds them.
 */

import { DateTime } from "luxon";

import type { FileChange } from "./check-file.ts";

/** Where git renamed a cited file that's gone, as `T008` says it. */
export type RenamedSource = {
  /**
   * Whether the module changed in where its imports come from, rather
   * than not at all.
   *
   * @example false
   */
  isImportOnly: boolean;

  /** The new path, from the repo root. @example "src/lib/a.ts" */
  renamedTo: string;

  /**
   * The `resource` naming it, or `undefined` when none can.
   *
   * @example "../../src/lib/a.ts"
   */
  written: string | undefined;
};

/**
 * What `T007` says of a cited path with uncommitted changes, after the
 * path, which has no space in it, so `okf verify` can tell the case apart.
 */
export const UNCOMMITTED_CHANGE = " has uncommitted changes";

/** Joins the modules a split moved code to. */
const LIST_FORMAT = new Intl.ListFormat("en-US", { type: "conjunction" });

/**
 * Say how a cited path changed.
 *
 * - By uncommitted changes.
 *
 * - By a commit missing from the history of the record's last re-stamp or
 *   sign-off.
 *
 * - For a record no commit re-stamped or signed off, by a commit later than
 *   when it was written.
 *
 * - For a module a split moved code out of, with where that code went.
 */
export function describeChange(params: {
  /**
   * The change to the cited path.
   *
   * @example `{ at: 1790000000, commit: { hash: "1a2b…", shortHash: "1a2b" } }`
   */
  change: FileChange;

  /**
   * The record's last commit that re-stamped or signed it off, or
   * `undefined` when none did.
   *
   * @example `{ hash: "5e6f…", shortHash: "5e6f7a8" }`
   */
  lastSeen: FileChange["commit"];

  /** The `resource` as written. @example "../../src/check.ts" */
  resource: string;

  /**
   * The modules a split moved its code to that the record doesn't cite yet,
   * from the repo root, or none.
   *
   * @example `["src/check-file.ts"]`
   */
  splitTargets: readonly string[];

  /**
   * When the record was last written or signed off, in whole seconds since
   * the epoch.
   *
   * @example 1790000000
   */
  writtenAt: number;
}): string {
  const { change, lastSeen, resource, splitTargets, writtenAt } = params;
  const since = `since the record was last written or signed off, at ${formatSeconds(writtenAt)}`;

  if (change.commit === undefined) {
    return `source ${resource}${UNCOMMITTED_CHANGE} ${since}`;
  }

  const changed = `source ${resource} changed in ${change.commit.shortHash}, at ${formatSeconds(change.at)}`;
  const unseen =
    lastSeen === undefined
      ? `${changed}, ${since}`
      : `${changed}, which isn't in the history of the record's last re-stamp or sign-off, ${lastSeen.shortHash}`;

  return splitTargets.length === 0
    ? unseen
    : `${unseen}; a split moved code from it to ${LIST_FORMAT.format(splitTargets)}, from the repo root, so cite there each claim about that code`;
}

/**
 * Say that a cited path is gone, and where to cite it now when git renamed
 * it with no change: as `okf format` writes it, or from the repo root when
 * it can't be written as a `resource`; or where a split moved its code.
 *
 * - It says to run `okf format` only when the fix would make the record's
 *   edits, as planned, so it never names a fix that's refused.
 */
export function describeGone(params: {
  /**
   * Whether `okf format` would cite every renamed source of the record
   * where it is now.
   *
   * @example true
   */
  isFixable: boolean;

  /**
   * Where git renamed the path with no change, or a module with none but
   * where its imports come from, or `undefined` when it didn't.
   *
   * @example `{ renamedTo: "src/lib/a.ts", written: "../../src/lib/a.ts" }`
   */
  renamed: RenamedSource | undefined;

  /** The `resource` as written. @example "../../src/a.ts" */
  resource: string;

  /**
   * The modules a split moved its code to, from the repo root, or none.
   *
   * @example `["src/b.ts", "src/c.ts"]`
   */
  splitTargets: readonly string[];
}): string {
  const { isFixable, renamed, resource, splitTargets } = params;

  if (renamed === undefined) {
    const gone = `source ${resource} no longer exists, though git history has it`;

    return splitTargets.length === 0
      ? `${gone}; cite where it is now, or remove the source`
      : `${gone}; a split moved its code to ${LIST_FORMAT.format(splitTargets)}, from the repo root, so cite there each claim about that code, and remove this source`;
  }

  const { isImportOnly, renamedTo, written } = renamed;
  const where = written ?? `${renamedTo}, from the repo root`;
  const moved = isImportOnly
    ? `source ${resource} was moved to ${where}, with no change but its layout and where its imports come from`
    : `source ${resource} was renamed with no change to ${where}`;

  return isFixable && written !== undefined
    ? `${moved}; run okf format to cite it there, which keeps generated and status`
    : `${moved}; cite it there by hand`;
}

/** Write whole seconds since the epoch as a UTC date-time. */
function formatSeconds(seconds: number): string {
  return DateTime.fromSeconds(seconds, { zone: "utc" }).toFormat(
    "yyyy-MM-dd'T'HH:mm:ss'Z'"
  );
}
