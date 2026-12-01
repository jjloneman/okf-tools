/*
 * The pure part of `okf sign-off`: which records a person asked to sign off,
 * which of those it signs, and how it words what it refused.
 *
 * - A record is signed only while its draft has an open review thread whose
 *   marker names the record's blob at the pull request's head, so a sign-off
 *   never lands on text that changed after the thread a person read.
 */
import { DateTime } from "luxon";

import type { Outcome } from "./outcome.ts";
import type { ReviewThread } from "./review-plan.ts";

import { BOT_LOGINS, formatOwnText } from "./review-plan.ts";

/** A record `okf sign-off` won't sign, and why. */
export type Refusal = {
  /** The record, from the repo root. @example "docs/decisions/a.md" */
  path: string;

  /** Why, as a clause. @example "has no open draft review comment" */
  reason: string;
};

/** Which records were asked for: every open draft, or the ones named. */
export type RequestedPaths = "all" | readonly string[];

/** What `okf sign-off` signs, and what it refuses. */
export type SignOffPlan = {
  /**
   * The records it won't sign, in the order asked for.
   *
   * @example `[{ path: "docs/b.md", reason: "has no open draft review comment" }]`
   */
  refused: readonly Refusal[];

  /**
   * The records it signs, sorted.
   *
   * @example `["docs/decisions/a.md"]`
   */
  sign: readonly string[];
};

/** The code of the finding a draft's review thread is for. */
const DRAFT_CODE = "T001";

/** The blob a resolved thread's marker holds. */
const RESOLVED_BLOB = "0";

/**
 * Plan a sign-off: each record asked for is signed when it has an open draft
 * thread whose marker names its blob at the head, and whose comment was last
 * posted or edited before the person asked, and refused otherwise.
 *
 * - `all` asks for every record with an open draft thread.
 *
 * - Of several open threads on one record, the one naming its blob counts.
 *
 * - A comment changed after the person asked, as when a queued run starts
 *   later, shows text they never saw, so its record is refused; so is one
 *   changed in the same second, since GitHub's times stop at the second.
 *
 * - Only a thread on the file its marker names, whose comment no one but the
 *   bot edited, counts, so a forged or edited marker can't pick a record.
 */
export function planSignOff(params: {
  /** When the person asked, in ISO 8601. @example "2026-11-30T20:00:00Z" */
  askedAt: string;

  /**
   * Each record's blob as the checkout's head holds it.
   *
   * @example `new Map([["docs/a.md", "3b18e512"]])`
   */
  files: ReadonlyMap<string, string>;

  /** The records asked for. @example "all" */
  requested: RequestedPaths;

  /** The pull request's review threads okf started. @example [] */
  threads: readonly ReviewThread[];
}): SignOffPlan {
  const { askedAt, files, requested, threads } = params;
  const asked = DateTime.fromISO(askedAt);
  const open = new Map<string, ReviewThread>();

  for (const thread of threads) {
    const isOpenDraft =
      !thread.isResolved &&
      thread.code === DRAFT_CODE &&
      thread.blob !== RESOLVED_BLOB &&
      isTrusted(thread);
    const isCurrent = files.get(thread.path) === thread.blob;

    if (isOpenDraft && (isCurrent || !open.has(thread.path))) {
      open.set(thread.path, thread);
    }
  }

  const paths = requested === "all" ? [...open.keys()] : requested;
  const refused: Refusal[] = [];
  const sign = new Set<string>();

  for (const path of paths) {
    const thread = open.get(path);
    const changed = DateTime.fromISO(thread?.changedAt ?? "");

    if (thread === undefined) {
      refused.push({ path, reason: "has no open draft review comment" });
    } else if (files.get(path) !== thread.blob) {
      refused.push({
        path,
        reason:
          "changed after its review comment was posted; try again once the OKF check on the latest commit has run",
      });
    } else if (!changed.isValid || !asked.isValid || changed >= asked) {
      refused.push({
        path,
        reason:
          "has a review comment posted or edited after this run was started, so read it, then start a new run",
      });
    } else {
      sign.add(path);
    }
  }

  return { refused, sign: [...sign].sort() };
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
      reason: "Name the records to sign off, or all.",
    };
  }

  if (paths.some((part) => part.toLowerCase() === "all")) {
    return paths.length === 1
      ? { isOk: true, value: "all" }
      : { isOk: false, reason: "Name records, or all, not both." };
  }

  return { isOk: true, value: [...new Set(paths)] };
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

  /** The plan, or a reason nothing could be planned. @example "…" */
  outcome: SignOffPlan | string;
}): string {
  const { login, outcome } = params;
  const heading = `**OKF sign-off for ${formatOwnText(login)}**`;

  if (typeof outcome === "string") {
    return `${heading}: refused. ${outcome}`;
  }

  const lines = [heading, ""];

  if (outcome.sign.length > 0) {
    lines.push(
      "Signed off in this run's commit, which reaches the branch only if the run's push succeeds:",
      ""
    );
    lines.push(...outcome.sign.map((path) => `- ${formatOwnText(path)}`), "");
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
