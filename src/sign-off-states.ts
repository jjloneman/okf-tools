/*
 * Where each record stands, as the sign-off comment lists it, read from the
 * drafts the run reported and the comment's own hidden lines.
 *
 * - A reported draft the pull request changes is ready to sign off at its
 *   blob, unless the comment's line for it says `left` at that blob, as
 *   `/okf leave-draft` writes it; a repo that blocks drafts never counts a
 *   `left` line.
 *
 * - The comment's lines are its memory of what it listed, so a record that
 *   was a draft and no longer is keeps its row, as settled or removed.
 */
import type { CheckFinding } from "./check-engine.ts";
import type { ChangedFiles } from "./github-files.ts";
import type { DraftLine, LeftBy } from "./sign-off-lines.ts";

/** Where a record stands, as the comment lists it. */
export type RecordState = (
  | {
      /**
       * The record's blob at the head, which its line names.
       *
       * @example "3b18e512dba79e4c8300dd08aeb37f8e728b8dad"
       */
      blob: string;

      /**
       * Whether the pull request adds the record, so its base doesn't hold
       * it at its path, which the row words as new rather than edited.
       *
       * @example true
       */
      isNew: boolean;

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
       * line.
       *
       * @example `{ commentId: 2_400_000_002, login: "jjloneman" }`
       */
      left: LeftBy;

      /** It was left as a draft at its blob. @example "draft" */
      state: "draft";
    }
) & {
  /** The record, from the repo root. @example "docs/decisions/a.md" */
  path: string;
};

/**
 * List where each record stands, one row per record, sorted by path: each
 * reported draft, and each record the comment's lines name.
 *
 * - A reported draft the pull request changes needs a sign-off, or was left
 *   as a draft when its line says so at its blob; one it doesn't change
 *   can't be signed off from the conversation.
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
}): RecordState[] {
  const { drafts, files, isBlocked = false } = params;
  const lines = params.lines ?? new Map<string, DraftLine>();
  const reported = new Map(drafts.map((finding) => [finding.path, finding]));
  const paths = new Set([...reported.keys(), ...lines.keys()]);

  return [...paths].sort().map((path): RecordState => {
    const finding = reported.get(path);
    const blob = files.blobs.get(path);

    if (finding === undefined) {
      return {
        path,
        state:
          blob === undefined || files.removed.has(path) ? "removed" : "settled",
      };
    }

    if (blob === undefined) {
      return { path, state: "elsewhere" };
    }

    const line = lines.get(path);

    return line?.left !== undefined && !isBlocked && line.blob === blob
      ? { left: line.left, path, state: "draft" }
      : {
          blob,
          isNew: files.added.has(path),
          path,
          state: "sign-off",
        };
  });
}
