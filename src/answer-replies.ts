/*
 * Answer the replies in a pull request's review threads that a relay run
 * asked `okf sign-off` to answer, once the signer is checked: sign off each
 * `/okf verify` reply's record and leave each `/okf leave-draft` reply's as
 * a draft, as a comment would, then react to each reply.
 *
 * - `sign-off-command.ts` checks the person, the branch and the attempt
 *   first, as for a comment; `sign-off-reply.ts` picks the replies.
 *
 * - Each reply asks for its thread's record, at the time it showed, so each
 *   is planned on its own, by the plans a comment uses. A sign-off needs its
 *   thread open at the record's blob, posted before the reply, and then the
 *   sign-off comment's line for the record, so a reply in an older thread
 *   never signs the text a newer one shows, and signs only what both show.
 *
 * - Every record to sign goes in one commit, so two replies don't race for
 *   the head; a record two replies ask for is done once, for both.
 *
 * - A record one run's replies ask both to sign off and to leave as a draft
 *   gets neither, and each of those replies is refused, since the run can't
 *   tell which the person meant.
 *
 * - A refusal is a reply in the thread it answers, never a comment on the
 *   conversation, and each reply gets a thumbs up when its record was done,
 *   and a thumbs down otherwise, which also marks it answered.
 */
import { DateTime } from "luxon";

import type { GitHubClient, PullHead } from "./github-client.ts";
import type { Outcome } from "./outcome.ts";
import type { ReviewThread } from "./review-plan.ts";
import type { DraftAnchor } from "./sign-off-history.ts";

import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import { planLeaveDraft, wordLeaveDraftReply } from "./leave-draft-plan.ts";
import { leaveTarget } from "./leave-draft.ts";
import { type Output, toTerminalLine } from "./output.ts";
import { type CheckedHead, checkHead } from "./sign-off-checks.ts";
import {
  isOpenDraft,
  planSignOff,
  type SignTarget,
  sortTargets,
} from "./sign-off-plan.ts";
import {
  readRecordFiles,
  readSignOffConfig,
  type SignOffConfig,
  signPlanned,
} from "./sign-off-records.ts";
import {
  type ReplyReason,
  type ThreadAsk,
  wordReplyRefusal,
} from "./sign-off-reply.ts";

/** How a reply's record ended: done, or why not. */
type ReplyEnd =
  | {
      /** It was done. @example true */
      isDone: true;
    }
  | {
      /** It wasn't done. @example false */
      isDone: false;

      /**
       * Why, as a clause after the record's path, or a sentence about the
       * whole run.
       *
       * @example `{ clause: "has no open draft review comment", path: "kb/a.md" }`
       */
      reason: ReplyReason;
    };

/** How a reply asks again, as a clause. */
export const REPLY_RETRY = "reply in the review thread again";

/**
 * Answer the replies a checked signer posted, signing off or leaving each
 * reply's record, then reacting to each reply.
 *
 * @returns the run's exit code: `0` when any reply's record was done.
 */
export async function answerReplies(params: {
  /** Who signs, as `okf.signers` maps them. @example "human:jjloneman" */
  actor: string;

  /**
   * The sign-off comment's lines, once read.
   *
   * @example `{ isOk: true, value: new Map() }`
   */
  anchors: Outcome<Map<string, DraftAnchor>>;

  /** The replies to answer. @example `[{ command: "verify", … }]` */
  asks: readonly ThreadAsk[];

  /** The pull request's client. @example `createGitHubClient(target)` */
  client: Pick<
    GitHubClient,
    | "createCommentReaction"
    | "createCommit"
    | "readFile"
    | "readObjectIds"
    | "replyToThread"
    | "resolveThread"
  >;

  /** The repo the run is in, as `owner/name`. @example "jjloneman/okf-tools" */
  fullName: string;

  /** Who asked, by login. @example "jjloneman" */
  login: string;

  /** Where the run prints. @example `createOutput("okf")` */
  output: Output;

  /** The pull request's head, once read. @example `{ isOk: true, … }` */
  pull: Outcome<PullHead>;

  /** The pull request's review threads okf started. @example [] */
  threads: readonly ReviewThread[];
}): Promise<ExitCode> {
  const { asks, client, fullName, output, pull } = params;
  const head = checkHead({ fullName, head: pull });
  const answers = head.isOk
    ? await doAsks({ ...params, head: head.value })
    : asks.map((ask) => ({
        ask,
        end: { isDone: false, reason: head.reason } satisfies ReplyEnd,
      }));
  let done = 0;

  for (const { ask, end } of answers) {
    if (end.isDone) {
      done += 1;
    } else {
      const text = wordReplyRefusal({
        command: ask.command,
        login: params.login,
        reason: end.reason,
      });
      const replied = await client.replyToThread({
        body: text,
        threadId: ask.thread.id,
      });

      output.error(toTerminalLine(text));

      if (!replied.isOk) {
        output.error(
          toTerminalLine(`Couldn't reply in the thread: ${replied.reason}`)
        );
      }
    }

    const reacted = await client.createCommentReaction({
      commentId: ask.commentId,
      content: end.isDone ? "+1" : "-1",
      where: "thread",
    });

    if (!reacted.isOk) {
      output.error(
        toTerminalLine(
          `Couldn't react to the reply, so a later run may answer it again: ${reacted.reason}`
        )
      );
    }
  }

  output.info(
    `${String(done)} of ${String(asks.length)} replies done for ${params.login}.`
  );

  return done > 0 ? EXIT_CODES.ok : EXIT_CODES.failure;
}

/**
 * Why a `/okf verify` reply's own thread can't ask for its record, as a
 * clause, or `undefined` when it can: the thread must be an open draft
 * thread naming the record's blob at the head, posted or last edited
 * before the reply, the same second counting as after.
 */
function checkReplyThread(params: {
  /** The reply. @example `{ command: "verify", thread, … }` */
  ask: ThreadAsk;

  /** The record's blob at the head, if read. @example "3b18e51…" */
  blob: string | undefined;
}): string | undefined {
  const { ask, blob } = params;
  const { thread } = ask;
  const changed = DateTime.fromISO(thread.changedAt ?? "");
  const asked = DateTime.fromISO(ask.askedAt);

  if (!isOpenDraft(thread)) {
    return "has no open draft review comment";
  }

  if (blob !== undefined && thread.blob !== blob) {
    return "changed after its review comment was posted; try again once the OKF check on the latest commit has run";
  }

  return !changed.isValid || !asked.isValid || changed >= asked
    ? `has a review comment posted or edited after you asked, so read it, then ${REPLY_RETRY}`
    : undefined;
}

/**
 * Do what each reply asks, at the head the run read: plan each one, sign
 * every planned record off in one commit, and leave each record asked.
 *
 * @returns each reply with how it ended, in the order of the replies.
 */
async function doAsks(params: {
  /** Who signs. @example "human:jjloneman" */
  actor: string;

  /**
   * The sign-off comment's lines, once read.
   *
   * @example `{ isOk: true, value: new Map() }`
   */
  anchors: Outcome<Map<string, DraftAnchor>>;

  /** The replies to answer. @example `[{ command: "verify", … }]` */
  asks: readonly ThreadAsk[];

  /** The pull request's client. @example `createGitHubClient(target)` */
  client: Pick<
    GitHubClient,
    | "createCommit"
    | "readFile"
    | "readObjectIds"
    | "replyToThread"
    | "resolveThread"
  >;

  /** The head the run read. @example `{ branch: "topic", sha: "4c2a" }` */
  head: CheckedHead;

  /** Who asked, by login. @example "jjloneman" */
  login: string;

  /** The pull request's review threads okf started. @example [] */
  threads: readonly ReviewThread[];
}): Promise<
  {
    /** The reply. @example `{ command: "verify", … }` */
    ask: ThreadAsk;

    /** How its record ended. @example `{ isDone: true }` */
    end: ReplyEnd;
  }[]
> {
  const { actor, anchors, asks, client, head, login, threads } = params;
  const named = asks.filter((ask) => !ask.hasPaths);
  const { failed, files } = await readRecordFiles({
    client,
    paths: [...new Set(named.map(({ thread }) => thread.path))],
    ref: head.sha,
  });
  const blobs = new Map([...files].map(([path, file]) => [path, file.sha]));
  const conflicts = findConflicts(named);
  const unread = new Map(failed.map(({ path, reason }) => [path, reason]));
  const left = new Map<string, ReplyEnd>();
  const toSign = new Map<string, SignTarget>();

  // Each reply's end, or `undefined` while its record waits for the commit.
  const planned: {
    /** The reply. @example `{ command: "verify", … }` */
    ask: ThreadAsk;

    /** How it ended, or `undefined` until the commit. @example undefined */
    end: ReplyEnd | undefined;
  }[] = [];

  for (const ask of asks) {
    const { path } = ask.thread;

    if (ask.hasPaths) {
      planned.push({
        ask,
        end: {
          isDone: false,
          reason: {
            clause: `got a reply that names records, but a reply asks for its own thread's record alone, so reply with just \`/okf ${ask.command}\``,
            path,
          },
        },
      });
    } else if (conflicts.has(path)) {
      planned.push({
        ask,
        end: {
          isDone: false,
          reason: {
            clause:
              "got both a `/okf verify` and a `/okf leave-draft` reply from you in one run, so it was neither signed off nor left as a draft; reply again with just the one you mean",
            path,
          },
        },
      });
    } else if (ask.command === "verify") {
      const threadReason = checkReplyThread({ ask, blob: blobs.get(path) });

      if (threadReason !== undefined) {
        planned.push({
          ask,
          end: { isDone: false, reason: { clause: threadReason, path } },
        });

        continue;
      }

      if (!anchors.isOk) {
        planned.push({ ask, end: { isDone: false, reason: anchors.reason } });

        continue;
      }

      const plan = planSignOff({
        anchors: anchors.value,
        askedAt: ask.askedAt,
        files: blobs,
        requested: [path],
        retry: REPLY_RETRY,
        threads,
        unread,
      });
      const [refused] = plan.refused;

      for (const target of plan.sign) {
        toSign.set(target.path, target);
      }

      planned.push({
        ask,
        end:
          refused === undefined
            ? undefined
            : { isDone: false, reason: { clause: refused.reason, path } },
      });
    } else {
      const end =
        left.get(path) ??
        (await leaveAsked({ ask, blobs, client, login, threads, unread }));

      left.set(path, end);
      planned.push({ ask, end });
    }
  }

  const config: Promise<Outcome<SignOffConfig>> =
    toSign.size === 0
      ? Promise.resolve({ isOk: false, reason: "There's nothing to sign." })
      : readSignOffConfig({ client, ref: head.sha });
  const signed = await signPlanned({
    actor,
    client,
    config,
    files,
    head,
    retry: REPLY_RETRY,
    targets: sortTargets([...toSign.values()]),
  });
  const signEnd = (path: string): ReplyEnd => {
    if (!signed.isOk) {
      return { isDone: false, reason: signed.reason };
    }

    const refused = signed.value.records.refused.find(
      (refusal) => refusal.path === path
    );

    return refused === undefined
      ? { isDone: true }
      : { isDone: false, reason: { clause: refused.reason, path } };
  };

  return planned.map(({ ask, end }) => ({
    ask,
    end: end ?? signEnd(ask.thread.path),
  }));
}

/**
 * Find the records one run's replies ask both to sign off and to leave as
 * drafts, which the run does neither to, since it can't tell which the
 * person meant.
 */
function findConflicts(asks: readonly ThreadAsk[]): Set<string> {
  const verified = new Set(
    asks
      .filter(({ command }) => command === "verify")
      .map(({ thread }) => thread.path)
  );

  return new Set(
    asks
      .filter(
        ({ command, thread }) =>
          command === "leave-draft" && verified.has(thread.path)
      )
      .map(({ thread }) => thread.path)
  );
}

/**
 * Leave one reply's record as a draft, by the plan a comment uses, with
 * every thread on the record, so each of its open threads is resolved.
 *
 * @returns how the record ended.
 */
async function leaveAsked(params: {
  /** The reply. @example `{ command: "leave-draft", … }` */
  ask: ThreadAsk;

  /** Each record's blob at the head. @example `new Map([["kb/a.md", "3b18"]])` */
  blobs: ReadonlyMap<string, string>;

  /** The pull request's client. @example `createGitHubClient(target)` */
  client: Pick<GitHubClient, "replyToThread" | "resolveThread">;

  /** Who asked, by login. @example "jjloneman" */
  login: string;

  /** The pull request's review threads okf started. @example [] */
  threads: readonly ReviewThread[];

  /**
   * Why each record that couldn't be read wasn't.
   *
   * @example `new Map([["kb/a.md", "couldn't be read at the head: …"]])`
   */
  unread: ReadonlyMap<string, string>;
}): Promise<ReplyEnd> {
  const { ask, blobs, client, login, threads, unread } = params;
  const { path } = ask.thread;
  const plan = planLeaveDraft({
    askedAt: ask.askedAt,
    files: blobs,
    login,
    requested: [path],
    retry: REPLY_RETRY,
    threads,
    unread,
  });
  const [refused] = plan.refused;
  const [target] = plan.leave;

  if (refused !== undefined) {
    return { isDone: false, reason: { clause: refused.reason, path } };
  }

  if (target === undefined) {
    return { isDone: true };
  }

  const leaving = await leaveTarget({
    client,
    reply: wordLeaveDraftReply({ login, url: ask.url }),
    retry: REPLY_RETRY,
    target,
  });

  return leaving.isOk
    ? { isDone: true }
    : { isDone: false, reason: { clause: leaving.reason, path } };
}
