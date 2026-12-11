/*
 * The pure part of `okf sign-off`: which records a person asked to sign off,
 * which of those it signs, and how it words what it refused.
 *
 * - A record is signed only while the sign-off comment's line for it names
 *   its blob at the pull request's head, and showed before the person
 *   asked, so a sign-off never lands on text the comment didn't show then.
 *
 * - While review threads still post, a record whose thread at that blob was
 *   resolved, to leave it as a draft, isn't signed.
 */
import { DateTime } from "luxon";

import type { Outcome } from "./outcome.ts";
import type { DraftAnchor } from "./sign-off-history.ts";
import type { DraftLine } from "./sign-off-lines.ts";

import { BOT_LOGINS, type ReviewThread } from "./review-plan.ts";
import { formatOwnText } from "./review-wording.ts";

/** A record `okf sign-off` won't sign, and why. */
export type Refusal = {
  /** The record, from the repo root. @example "docs/decisions/a.md" */
  path: string;

  /** Why, as a clause. @example "has no open draft review comment" */
  reason: string;
};

/** Which records were asked for: every open draft, or the ones named. */
export type RequestedPaths = "all" | readonly string[];

/** What a run signed, in which commit, and what it refused. */
export type SignOffOutcome = {
  /**
   * Why nothing was signed, when the run failed after planning.
   *
   * @example "Couldn't commit the sign-off to `topic` over 4c2a: …"
   */
  failure?: string;

  /**
   * The records it won't sign, in the order asked for.
   *
   * @example `[{ path: "docs/b.md", reason: "has no open draft review comment" }]`
   */
  refused: readonly Refusal[];

  /**
   * The commit that signed records off, and those records, or `undefined`
   * when it signed none.
   *
   * @example `{ commit: "9f3c2a1b", paths: ["docs/a.md"] }`
   */
  signed: SignedCommit | undefined;
};

/** What `okf sign-off` signs, and what it refuses. */
export type SignOffPlan = {
  /**
   * The records it won't sign, in the order asked for.
   *
   * @example `[{ path: "docs/b.md", reason: "has no open draft review comment" }]`
   */
  refused: readonly Refusal[];

  /**
   * The records it signs, sorted by path, each with the commit its draft
   * comment was written for.
   *
   * @example `[{ commit: "e8da3644…", path: "docs/decisions/a.md" }]`
   */
  sign: readonly SignTarget[];
};

/** A record to sign, and the commit its draft comment was written for. */
export type SignTarget = {
  /**
   * The commit its draft comment names.
   *
   * @example "e8da3644c0b1e8da3644c0b1e8da3644c0b1e8da"
   */
  commit: string;

  /** The record, from the repo root. @example "docs/decisions/a.md" */
  path: string;
};

/** A commit that signed records off, and the records. */
type SignedCommit = {
  /** The commit's ID. @example "9f3c2a1b" */
  commit: string;

  /** The records it signed, from the repo root. @example ["docs/a.md"] */
  paths: readonly string[];
};

/** The code of the finding a draft's review thread is for. */
const DRAFT_CODE = "T001";

/** The blob a resolved thread's marker holds. */
const RESOLVED_BLOB = "0";

/**
 * Whether a thread is a draft thread someone resolved to leave its record a
 * draft: one `isOpenDraft` would take but for being resolved, which a run
 * never resolves without setting its marker's blob to `0`.
 */
export function isLeftDraft(thread: ReviewThread): boolean {
  return isOpenDraft({ ...thread, isResolved: false }) && thread.isResolved;
}

/**
 * Whether the sign-off comment's line says the record was left as a draft
 * with `/okf leave-draft`, in a repo that doesn't block drafts, so `all`
 * passes it over.
 */
export function isLeftLine(line: DraftLine): boolean {
  return line.left !== undefined && line.isBlocked !== true;
}

/**
 * Whether a thread is an open draft thread the bot started on the record
 * its marker names, as a sign-off needs, whatever blob it names.
 */
export function isOpenDraft(thread: ReviewThread): boolean {
  return (
    !thread.isResolved &&
    thread.code === DRAFT_CODE &&
    thread.blob !== RESOLVED_BLOB &&
    isTrusted(thread)
  );
}

/**
 * List the records a sign-off could sign, so only those are read at the
 * head: each asked for that the sign-off comment has a line for.
 */
export function listCandidates(params: {
  /**
   * The sign-off comment's lines, by path.
   *
   * @example `new Map([["docs/a.md", { blob: "3b18…", … }]])`
   */
  anchors: ReadonlyMap<string, DraftAnchor>;

  /** The records asked for. @example "all" */
  requested: RequestedPaths;
}): string[] {
  const { anchors, requested } = params;

  return requested === "all"
    ? [...anchors.values()]
        .filter((anchor) => !isLeftLine(anchor))
        .map(({ path }) => path)
    : requested.filter((path) => anchors.has(path));
}

/**
 * Plan a sign-off: each record asked for is signed when the sign-off
 * comment's line for it names its blob at the head, and showed before the
 * person asked, and refused otherwise.
 *
 * - `all` asks for every record the comment has a line for.
 *
 * - A line shown after the person asked, as when a queued run starts later,
 *   is text they never saw, so its record is refused; so is one shown in
 *   the same second, since GitHub's times stop at the second.
 *
 * - A record whose review thread at that blob was resolved, to leave it as
 *   a draft, is skipped by `all`, and refused when named, even when someone
 *   edited that thread, since a veto can only stop a sign-off.
 *
 * - A record whose line says it was left with `/okf leave-draft` is skipped
 *   by `all` too, but signed when named, since naming it asks for exactly
 *   that; it's refused when it was left at or after the person asked, so
 *   no one overrides a choice they couldn't have seen.
 *
 * - A record that couldn't be read at the head is refused for that.
 */
export function planSignOff(params: {
  /**
   * The sign-off comment's lines, by path, from a trusted comment.
   *
   * @example `new Map([["docs/a.md", { blob: "3b18…", … }]])`
   */
  anchors: ReadonlyMap<string, DraftAnchor>;

  /** When the person asked, in ISO 8601. @example "2026-11-30T20:00:00Z" */
  askedAt: string;

  /**
   * Each record's blob at the pull request's head.
   *
   * @example `new Map([["docs/a.md", "3b18e512"]])`
   */
  files: ReadonlyMap<string, string>;

  /** The records asked for. @example "all" */
  requested: RequestedPaths;

  /**
   * How to ask again, as a clause, by how they asked.
   *
   * @example "post the command again"
   */
  retry: string;

  /** The pull request's review threads okf started. @example [] */
  threads: readonly ReviewThread[];

  /**
   * Why each record that couldn't be read at the head wasn't, as a clause.
   *
   * @example `new Map([["docs/a.md", "couldn't be read at the head: …"]])`
   */
  unread: ReadonlyMap<string, string>;
}): SignOffPlan {
  const { anchors, askedAt, files, requested, retry, threads, unread } = params;
  const asked = DateTime.fromISO(askedAt);

  // Any resolved draft thread at the blob counts, whoever edited it, since
  // a veto can only stop a sign-off.
  const isLeft = (path: string): boolean =>
    threads.some(
      (thread) =>
        thread.isResolved &&
        thread.code === DRAFT_CODE &&
        thread.path === path &&
        thread.blob === files.get(path)
    );
  const paths =
    requested === "all"
      ? listCandidates({ anchors, requested }).filter((path) => !isLeft(path))
      : requested;
  const refused: Refusal[] = [];
  const sign = new Map<string, SignTarget>();

  for (const path of paths) {
    const anchor = anchors.get(path);
    const shown = DateTime.fromISO(anchor?.shownAt ?? "");
    const leftAt = DateTime.fromISO(anchor?.leftAt ?? "");
    const unreadReason = unread.get(path);

    if (anchor === undefined) {
      refused.push({
        path,
        reason: "isn't listed as ready to sign off in the sign-off comment",
      });
    } else if (unreadReason !== undefined) {
      refused.push({ path, reason: unreadReason });
    } else if (files.get(path) !== anchor.blob) {
      refused.push({
        path,
        reason:
          "changed after the sign-off comment listed it; try again once the OKF check on the latest commit has run",
      });
    } else if (isLeft(path)) {
      refused.push({
        path,
        reason:
          "was left as a draft: its review comment is resolved, so unresolve it first to sign it off here",
      });
    } else if (
      isLeftLine(anchor) &&
      (!leftAt.isValid || !asked.isValid || leftAt >= asked)
    ) {
      refused.push({
        path,
        reason: `was left as a draft after you asked, so read the sign-off comment, then ${retry}`,
      });
    } else if (!shown.isValid || !asked.isValid || shown >= asked) {
      refused.push({
        path,
        reason: `was listed in the sign-off comment after you asked, so read it, then ${retry}`,
      });
    } else {
      sign.set(path, { commit: anchor.commit, path });
    }
  }

  return { refused, sign: sortTargets([...sign.values()]) };
}

/**
 * Read which records a person asked for: `all` in any case, as a phone's
 * keyboard may capitalize it, or paths from the repo root
 * split at commas or line breaks, each trimmed, a leading `./` dropped, so a
 * path may hold a space.
 */
export function readRequestedPaths(text: string): Outcome<RequestedPaths> {
  const paths = text
    .split(/[\n,]/u)
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .map((part) => part.replace(/^(?:\.\/)+/u, ""));

  if (paths.length === 0) {
    return {
      isOk: false,
      reason: "Name the records, or all.",
    };
  }

  if (paths.some((part) => part.toLowerCase() === "all")) {
    return paths.length === 1
      ? { isOk: true, value: "all" }
      : { isOk: false, reason: "Name records, or all, not both." };
  }

  return { isOk: true, value: [...new Set(paths)] };
}

/** Sort records to sign by path, as `Array.prototype.sort` sorts strings. */
export function sortTargets(targets: readonly SignTarget[]): SignTarget[] {
  return [...targets].sort(
    (left, right) =>
      Number(left.path > right.path) - Number(left.path < right.path)
  );
}

/**
 * Word the comment that says what a sign-off refused, and what it signed,
 * for the pull request's conversation.
 *
 * - Each path and the login are set as code on one line, as a review comment
 *   sets them, so a record's name can't break the layout.
 */
export function wordSignOffComment(params: {
  /** Who asked, by login. @example "jjloneman" */
  login: string;

  /** What the run did, or why it did nothing. @example "…" */
  outcome: SignOffOutcome | string;
}): string {
  const { login, outcome } = params;
  const heading = `**OKF sign-off for ${formatOwnText(login)}**`;

  if (typeof outcome === "string") {
    return `${heading}: refused. ${outcome}`;
  }

  const lines = [heading, ""];

  if (outcome.failure !== undefined) {
    lines.push(`Nothing was signed off. ${outcome.failure}`, "");
  }

  if (outcome.signed !== undefined) {
    const { commit, paths } = outcome.signed;

    lines.push(`Signed off in ${commit}:`, "");
    lines.push(...paths.map((path) => `- ${formatOwnText(path)}`), "");
  }

  lines.push("Refused:", "");

  lines.push(
    ...outcome.refused.map(
      ({ path, reason }) => `- ${formatOwnText(path)} ${reason}.`
    )
  );

  return lines.join("\n");
}

/**
 * Whether a thread is the bot's own on the file its marker names: GitHub put
 * it on that file, and no one but the bot edited its comment.
 */
function isTrusted(thread: ReviewThread): boolean {
  return (
    thread.threadPath === thread.path &&
    (thread.editor === undefined || BOT_LOGINS.has(thread.editor))
  );
}
