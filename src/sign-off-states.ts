/*
 * Where each record stands, as the sign-off comment lists it, read from the
 * draft review threads as the run left them.
 *
 * - A record counts as needing a sign-off only when its open draft thread
 *   names its blob at the head, by `isOpenDraft`, so the comment never
 *   offers what a command refuses.
 *
 * - The run's own actions are applied to the threads it read, rather than
 *   reading them back, which could miss a thread GitHub hasn't caught up on.
 *
 * - A record is left as a draft when the comment's own line for it says
 *   `left` at its blob, as `/okf leave-draft` writes it, or, until review
 *   threads go, when its draft thread at that blob is resolved; a repo that
 *   blocks drafts never counts a `left` line.
 */
import type { CheckFinding } from "./check-engine.ts";
import type { ChangedFiles } from "./github-files.ts";
import type { ReviewAction, ReviewThread } from "./review-plan.ts";
import type { DraftLine, LeftBy } from "./sign-off-lines.ts";

import { isOpenDraft } from "./sign-off-plan.ts";

/** Where a record stands, as the comment lists it. */
export type RecordState = (
  | {
      /**
       * The record's blob at the head, which its line names.
       *
       * @example "3b18e512dba79e4c8300dd08aeb37f8e728b8dad"
       */
      blob: string;

      /** It needs a sign-off a comment can make. @example "sign-off" */
      state: "sign-off";
    }
  | {
      /**
       * Where else it stands: it can't be signed off from the
       * conversation, it's no longer a draft, or it's no longer in the pull
       * request.
       *
       * @example "elsewhere"
       */
      state: "elsewhere" | "removed" | "settled";
    }
  | {
      /**
       * Who left it as a draft with `/okf leave-draft`, by the comment's
       * line; absent when its review thread was resolved instead.
       *
       * @example `{ commentId: 2_400_000_002, login: "jjloneman" }`
       */
      left?: LeftBy;

      /** It was left as a draft at its blob. @example "draft" */
      state: "draft";
    }
) & {
  /**
   * Whether the record was signed off before and changed since, for a
   * record that needs a sign-off.
   *
   * @example true
   */
  isChanged: boolean;

  /** The record, from the repo root. @example "docs/decisions/a.md" */
  path: string;
};

/** The code of the finding a draft's review thread is for. */
const DRAFT_CODE = "T001";

/** The blob a resolved thread's marker names. */
const RESOLVED_BLOB = "0";

/** The ID a thread this run posted stands under, before GitHub reads it. */
const POSTED_ID = "posted";

/**
 * List where each record stands, one row per record, sorted by path: each
 * reported draft, and each record a draft thread was ever started on.
 *
 * - A reported draft needs a sign-off when it has an open thread
 *   `okf sign-off` trusts, naming its blob at the head; it was left as a
 *   draft when that thread is resolved; anything else, such as a draft
 *   outside the diff, can't be signed off from the conversation.
 *
 * - A record that's no longer reported is settled while the pull request
 *   still changes it, and removed once it doesn't, or deletes it.
 */
export function listRecordStates(params: {
  /** The drafts `okf check` reported. @example `[{ code: "T001", … }]` */
  drafts: readonly CheckFinding[];

  /**
   * The files the pull request changes, with their blobs.
   *
   * @example `{ blobs: new Map([["docs/a.md", "3b18e51…"]]), removed: … }`
   */
  files: ChangedFiles;

  /**
   * Whether the repo blocks drafts with `okf.drafts: block`, so no `left`
   * line counts; absent means it doesn't.
   *
   * @example true
   */
  isBlocked?: boolean;

  /**
   * Each record's line in the comment, by path, read only from a comment
   * no one but the bot ever wrote; absent when there's none.
   *
   * @example `new Map([["docs/a.md", { blob: "3b18e51…", … }]])`
   */
  lines?: ReadonlyMap<string, DraftLine>;

  /**
   * The draft threads, as they stand after the run's own edits.
   *
   * @example `[{ blob: "3b18e51…", code: "T001", … }]`
   */
  threads: readonly ReviewThread[];
}): RecordState[] {
  const { drafts, files, isBlocked = false, lines, threads } = params;
  const reported = new Map(drafts.map((finding) => [finding.path, finding]));
  const own = threads.filter(({ code }) => code === DRAFT_CODE);
  const paths = new Set([...reported.keys(), ...own.map(({ path }) => path)]);

  return [...paths].sort().map((path) => {
    const finding = reported.get(path);
    const blob = files.blobs.get(path);
    const current = own.filter(
      (thread) => thread.path === path && thread.blob === blob
    );
    const isChanged = finding?.draft !== undefined;

    if (finding === undefined) {
      return {
        isChanged,
        path,
        state:
          blob === undefined || files.removed.has(path) ? "removed" : "settled",
      };
    }

    const left = lines?.get(path)?.left;

    if (left !== undefined && !isBlocked && lines?.get(path)?.blob === blob) {
      return { isChanged, left, path, state: "draft" };
    }

    const open = current.find((thread) => isOpenDraft(thread));

    if (open !== undefined) {
      return { blob: open.blob, isChanged, path, state: "sign-off" };
    }

    return current.some(({ isResolved }) => isResolved)
      ? { isChanged, path, state: "draft" }
      : { isChanged, path, state: "elsewhere" };
  });
}

/**
 * The draft threads as they stand once the run's own actions are done,
 * without reading them back, which could miss a thread GitHub hasn't
 * caught up on.
 *
 * - A posted thread is open, trusted, at its blob; an edited one moves to
 *   its blob and is the bot's own again; a resolved one names no blob.
 */
export function settleThreads(params: {
  /** The actions GitHub took. @example `[{ kind: "create", … }]` */
  actions: readonly ReviewAction[];

  /** The threads before the run. @example `[{ blob: "3b18e51…", … }]` */
  threads: readonly ReviewThread[];
}): ReviewThread[] {
  const { actions, threads } = params;
  const settled = threads.map((thread) => {
    for (const action of actions) {
      if (action.kind === "resolve" && action.threadId === thread.id) {
        return { ...thread, blob: RESOLVED_BLOB, isResolved: true };
      }

      if (action.kind === "update" && action.commentId === thread.commentId) {
        return {
          ...thread,
          blob: action.blob,
          commentBody: action.body,
          commit: action.commit,
          editor: undefined,
        };
      }
    }

    return thread;
  });
  const posted = actions.flatMap((action) =>
    action.kind === "create"
      ? [
          {
            blob: action.blob,
            changedAt: undefined,
            code: action.finding.code,
            commentBody: action.body,
            commentId: 0,
            commit: action.commit,
            editor: undefined,
            id: `${POSTED_ID}:${action.finding.path}`,
            isResolved: false,
            path: action.finding.path,
            threadPath: action.finding.path,
          },
        ]
      : []
  );

  return [...settled, ...posted];
}
