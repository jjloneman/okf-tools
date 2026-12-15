import { HEAD_COMMIT } from "#test/review";

import type { DraftAnchor } from "../src/sign-off-history.ts";

/** Each changed file's blob at the head. */
export const FILES: ReadonlyMap<string, string> = new Map([
  ["kb/a.md", "aaaa"],
  ["kb/b.md", "bbbb"],
  ["kb/c.md", "cccc"],
  ["kb/d.md", "dddd"],
]);

/**
 * When the run started, after every line was shown by default, and how to ask
 * again.
 */
export const TIMES = {
  askedAt: "2026-11-30T12:00:00Z",
  retry: "start a new run",
};

/** Who left a record with `/okf leave-draft`, and with which comment. */
export const LEFT_BY = { commentId: 9, login: "ann" };

/** The sign-off comment's line for a record, at the given blob. */
export function anchor(params: {
  /** The blob it names. @example "aaaa" */
  blob: string;

  /** The commit it names. @example HEAD_COMMIT */
  commit?: string;

  /** Whether its repo blocks drafts. @example true */
  isBlocked?: boolean;

  /**
   * When it was left, if `/okf leave-draft` left it.
   *
   * @example "2026-11-30T11:00:00Z"
   */
  leftAt?: string | undefined;

  /** The record. @example "kb/a.md" */
  path: string;

  /** When it was shown. @example "2026-11-30T10:00:00Z" */
  shownAt?: string | undefined;
}): [string, DraftAnchor] {
  const {
    blob,
    commit = HEAD_COMMIT,
    isBlocked,
    leftAt,
    path,
    shownAt = "2026-11-30T10:00:00Z",
  } = params;

  return [
    path,
    {
      blob,
      commit,
      ...(isBlocked === undefined ? {} : { isBlocked }),
      ...(leftAt === undefined ? {} : { left: LEFT_BY }),
      leftAt,
      path,
      shownAt,
    },
  ];
}
