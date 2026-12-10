/*
 * The pure part of `okf review-comments`: what a run does for each draft and
 * each review thread an earlier run started, read back by the hidden marker
 * that ends each comment.
 *
 * - The marker names the record, the code, and the record's blob at the pull
 *   request's head, so a later run finds its own comment by the record's
 *   text, not its line.
 *
 * - `review-wording.ts` words each comment, writes its marker, and matches
 *   it with `readMarker`; this file decodes the marker's path.
 */
import { createHash } from "node:crypto";

import type { CheckFinding } from "./check-engine.ts";

import { readArray, readPath } from "./json.ts";
import {
  readMarker,
  type ThreadCommands,
  wordComment,
  wordRelease,
} from "./review-wording.ts";

/** One thing a run does: post, edit, resolve, or annotate instead. */
export type ReviewAction =
  | {
      /**
       * The comment's text with its marker's blob set to `0`.
       *
       * @example "…okf check resolved this thread…"
       */
      body: string;

      /**
       * The thread's first comment, which holds the marker.
       *
       * @example 2_400_000_001
       */
      commentId: number;

      /**
       * Resolve a thread whose draft is no longer reported as it was.
       *
       * @example "resolve"
       */
      kind: "resolve";

      /** The record the thread is on. @example "docs/a.md" */
      path: string;

      /** The thread's GraphQL node ID. @example "PRRT_kwDO…" */
      threadId: string;
    }
  | {
      /**
       * The draft it annotates.
       *
       * @example `{ code: "T001", path: "docs/a.md", … }`
       */
      finding: CheckFinding;

      /**
       * Annotate the draft instead, as a file outside the diff needs.
       *
       * @example "annotate"
       */
      kind: "annotate";
    }
  | {
      /** The record's blob its marker names. @example "3b18e51…" */
      blob: string;

      /** The comment's new text. @example "**T001 draft** (info) …" */
      body: string;

      /** The comment to edit. @example 2_400_000_001 */
      commentId: number;

      /**
       * The draft it posts.
       *
       * @example `{ code: "T001", path: "docs/a.md", … }`
       */
      finding: CheckFinding;

      /** Edit a comment of an earlier run. @example "update" */
      kind: "update";
    }
  | {
      /** The record's blob its marker names. @example "3b18e51…" */
      blob: string;

      /** The comment's text. @example "**T001 draft** (info) …" */
      body: string;

      /**
       * The draft it posts.
       *
       * @example `{ code: "T001", path: "docs/a.md", … }`
       */
      finding: CheckFinding;

      /** Post a new comment. @example "create" */
      kind: "create";
    };

/** A review thread an earlier run started, read back by its marker. */
export type ReviewThread = {
  /**
   * The record's blob its marker names, or `0` once a run resolved it.
   *
   * @example "3b18e512dba79e4c8300dd08aeb37f8e728b8dad"
   */
  blob: string;

  /**
   * When its first comment was last posted or edited, in ISO 8601, or
   * `undefined` when GitHub didn't say.
   *
   * @example "2026-11-30T10:00:00Z"
   */
  changedAt: string | undefined;

  /** The finding's code its marker names. @example "T001" */
  code: string;

  /** Its first comment's text. @example "**T001 draft** (info) …" */
  commentBody: string;

  /** Its first comment's REST ID. @example 2_400_000_001 */
  commentId: number;

  /**
   * Who last edited its first comment, or `undefined` when no one did.
   *
   * @example "github-actions"
   */
  editor: string | undefined;

  /** Its GraphQL node ID. @example "PRRT_kwDO…" */
  id: string;

  /** Whether someone resolved it. @example false */
  isResolved: boolean;

  /**
   * Its last comment's text, which is its first's when no one replied, or
   * `undefined` when GitHub didn't say.
   *
   * @example "📝 Leaving this record as a draft on purpose, as `jj` asked."
   */
  lastBody?: string | undefined;

  /** The record its marker names. @example "docs/a.md" */
  path: string;

  /**
   * The file GitHub has the thread on, which a forged marker could differ
   * from, or `undefined` when GitHub didn't say.
   *
   * @example "docs/a.md"
   */
  threadPath: string | undefined;
};

/** The logins a comment made with a workflow's `GITHUB_TOKEN` shows. */
export const BOT_LOGINS: ReadonlySet<string> = new Set([
  "github-actions",
  "github-actions[bot]",
]);

/**
 * Plan what a run does for each draft and each earlier thread.
 *
 * - A thread for the same blob is kept as it is, resolved or not, its text
 *   edited only when the wording changed; else an open thread is edited to
 *   the new blob; else a new comment is posted, so a resolved thread stays
 *   resolved until the record changes again.
 *
 * - Every other open thread is resolved, its marker's blob set to `0`, so a
 *   resolution the owner never made can't stand for theirs if the record
 *   comes back as it was.
 *
 * - A draft the pull request doesn't change is annotated, since GitHub takes
 *   a comment only on a file in the diff; its thread is left as it is.
 */
export function planReviewComments(params: {
  /**
   * The comment lines a draft's comment gives for its record, or nothing
   * when the comment gives only `okf verify` and a reply by hand; none,
   * unless given.
   *
   * @example `(path) => ({ leaveDraft: "/okf leave-draft " + path, … })`
   */
  commandFor?: ((path: string) => ThreadCommands | undefined) | undefined;

  /** The head commit the run checked. @example "e8da3644c0b1" */
  commitId: string;

  /**
   * The drafts' findings, from `okf check --review-file`.
   *
   * @example `[{ code: "T001", path: "docs/a.md", … }]`
   */
  drafts: readonly CheckFinding[];

  /**
   * Each file the pull request changes, by path, with its blob at the head.
   *
   * @example `new Map([["docs/a.md", "3b18e51…"]])`
   */
  files: ReadonlyMap<string, string>;

  /**
   * The pull request's page, which a cited source in its diff links into.
   *
   * @example "https://github.com/jjloneman/okf-tools/pull/162"
   */
  pullUrl: string;

  /**
   * Whether a thread for the draft's blob keeps its text as it is, since
   * which sign-off step to give couldn't be read; it doesn't, unless given.
   *
   * @example true
   */
  shouldKeepText?: boolean | undefined;

  /**
   * The threads earlier runs started.
   *
   * @example `[{ blob: "3b18e51…", code: "T001", … }]`
   */
  threads: readonly ReviewThread[];
}): ReviewAction[] {
  const {
    commandFor = () => undefined,
    commitId,
    drafts,
    files,
    pullUrl,
    shouldKeepText = false,
    threads,
  } = params;

  // GitHub anchors each file of a pull request's diff by its path's SHA-256.
  const diffUrl = (path: string): string | undefined => {
    const hash = createHash("sha256").update(path).digest("hex");

    return files.has(path) ? `${pullUrl}/files#diff-${hash}` : undefined;
  };
  const actions: ReviewAction[] = [];
  const kept = new Set<string>();

  for (const finding of drafts) {
    const blob = files.get(finding.path);
    const own = threads.filter(
      ({ code, path }) => code === finding.code && path === finding.path
    );
    const thread =
      own.find((candidate) => candidate.blob === blob) ??
      [...own].reverse().find(({ isResolved }) => !isResolved);

    if (thread !== undefined) {
      kept.add(thread.id);
    }

    if (blob === undefined) {
      actions.push({ finding, kind: "annotate" });

      continue;
    }

    const body = wordComment({
      blob,
      commands: commandFor(finding.path),
      diffUrl,
      finding,
    });
    const isKept = shouldKeepText && thread?.blob === blob;

    if (thread === undefined) {
      actions.push({ blob, body, finding, kind: "create" });
    } else if (thread.commentBody !== body && !isKept) {
      actions.push({
        blob,
        body,
        commentId: thread.commentId,
        finding,
        kind: "update",
      });
    }
  }

  for (const thread of threads) {
    if (!thread.isResolved && !kept.has(thread.id)) {
      const isReported = drafts.some(
        ({ code, path }) => code === thread.code && path === thread.path
      );

      actions.push({
        body: wordRelease({ commitId, isReported, pullUrl, thread }),
        commentId: thread.commentId,
        kind: "resolve",
        path: thread.path,
        threadId: thread.id,
      });
    }
  }

  return actions;
}

/**
 * Read a review thread's first comment back as one an earlier run made, or
 * nothing when it isn't one.
 *
 * - Only a comment made with a workflow's token counts, so no one else's
 *   comment can stand in for one.
 */
export function readReviewThread(node: unknown): ReviewThread | undefined {
  const [comment] = readArray(
    readPath({ keys: ["comments", "nodes"], value: node })
  );
  const body = readPath({ keys: ["body"], value: comment });
  const commentId = readPath({ keys: ["databaseId"], value: comment });
  const id = readPath({ keys: ["id"], value: node });
  const isResolved = readPath({ keys: ["isResolved"], value: node });
  const login = readPath({ keys: ["author", "login"], value: comment });
  const edited = readPath({ keys: ["lastEditedAt"], value: comment });
  const created = readPath({ keys: ["createdAt"], value: comment });
  const editor = readPath({ keys: ["editor", "login"], value: comment });
  const threadPath = readPath({ keys: ["path"], value: node });
  const [last] = readArray(readPath({ keys: ["last", "nodes"], value: node }));
  const lastBody = readPath({ keys: ["body"], value: last });
  const groups = typeof body === "string" ? readMarker(body) : undefined;
  const path =
    typeof groups?.path === "string"
      ? decodeMarkerPath(groups.path)
      : undefined;

  if (
    groups === undefined ||
    typeof groups.blob !== "string" ||
    typeof groups.code !== "string" ||
    path === undefined ||
    typeof body !== "string" ||
    typeof commentId !== "number" ||
    typeof id !== "string" ||
    typeof isResolved !== "boolean" ||
    typeof login !== "string" ||
    !BOT_LOGINS.has(login)
  ) {
    return undefined;
  }

  return {
    blob: groups.blob,
    changedAt: [edited, created].find(
      (at): at is string => typeof at === "string"
    ),
    code: groups.code,
    commentBody: body,
    commentId,
    editor: typeof editor === "string" ? editor : undefined,
    id,
    isResolved,
    lastBody: typeof lastBody === "string" ? lastBody : undefined,
    path,
    threadPath: typeof threadPath === "string" ? threadPath : undefined,
  };
}

/** Decode a marker's path, or nothing when it isn't valid percent-encoding. */
function decodeMarkerPath(encoded: string): string | undefined {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return undefined;
  }
}
