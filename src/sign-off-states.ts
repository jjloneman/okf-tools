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

import type { CheckFinding } from "./check-report.ts";
import type { ChangedFiles } from "./github-files.ts";
import type { DraftLine, LeftBy } from "./sign-off-lines.ts";

/** Where a record stands, as the comment lists it. */
export type RecordState = (
  | {
      /**
       * The files it cites that changed only in commits the head doesn't
       * hold, such as on the base branch alone, sorted.
       *
       * @example ["src/a.ts"]
       */
      cited: readonly string[];

      /**
       * It's signed off, but a file it cites changed where the head can't
       * see it, so it can be signed off again only once the base branch is
       * merged in.
       *
       * @example "behind"
       */
      state: "behind";
    }
  | {
      /**
       * The record's blob at the head, which its line names.
       *
       * @example "3b18e512dba79e4c8300dd08aeb37f8e728b8dad"
       */
      blob: string;

      /**
       * The files it cites that `T007` says changed since it was written,
       * sorted; absent or empty when none did.
       *
       * @example ["src/a.ts"]
       */
      cited?: readonly string[];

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
       * The record's blob at the head, which its line names.
       *
       * @example "3b18e512dba79e4c8300dd08aeb37f8e728b8dad"
       */
      blob: string;

      /**
       * The files it cites that changed since its sign-off, sorted.
       *
       * @example ["src/a.ts"]
       */
      cited: readonly string[];

      /**
       * When its latest current sign-off was made.
       *
       * @example "2026-10-02T15:00:00Z"
       */
      signedOffAt: string;

      /** Who made that sign-off. @example "human:jjloneman" */
      signedOffBy: string;

      /**
       * The display name that sign-off holds, when it holds one.
       *
       * @example "Wolfgang Amadeus Mozart"
       */
      signedOffByDisplayName?: string;

      /**
       * It's signed off, but a file it cites changed since, so a comment can
       * sign it off again.
       *
       * @example "renew"
       */
      state: "renew";
    }
  | {
      /**
       * Where else it stands: it can't be signed off from the
       * conversation, it's no longer a draft, it no longer needs signing off
       * again, or it's no longer in the pull request.
       *
       * @example "elsewhere"
       */
      state: "elsewhere" | "removed" | "renewed" | "settled";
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

/** A record's findings, by kind. */
type RecordFindings = {
  /**
   * Its `T007` findings, one per changed cited file.
   *
   * @example `[{ code: "T007", sourceChange: { commit: "1a2b…" }, … }]`
   */
  changes: readonly CheckFinding[];

  /** Its `T001`, while it's a draft. @example `{ code: "T001", … }` */
  draft: CheckFinding | undefined;
};

/** A record's latest current sign-off, as its `T007`s name it. */
type SignedOff = {
  /** When it was made. @example "2026-10-02T15:00:00Z" */
  at: string;

  /** Who made it. @example "human:jjloneman" */
  by: string;

  /** The display name it holds, if any. @example "Ada Lovelace" */
  displayName?: string;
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
  /**
   * The findings `okf check` reported for the comment: each draft's `T001`
   * and each `T007` for a committed change.
   *
   * @example `[{ code: "T001", … }]`
   */
  drafts: readonly CheckFinding[];

  /**
   * The files the pull request changes, with their blobs.
   *
   * @example `{ blobs: new Map([["docs/a.md", "3b18e51…"]]), removed: … }`
   */
  files: ChangedFiles;

  /**
   * Each record's blob at the head that the pull request doesn't change,
   * read for a signed-off record a cited file changed for; absent means
   * none was read.
   *
   * @example `new Map([["docs/b.md", "5c2d…"]])`
   */
  headBlobs?: ReadonlyMap<string, string>;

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
  const { files, isBlocked = false } = params;
  const headBlobs = params.headBlobs ?? new Map<string, string>();
  const lines = params.lines ?? new Map<string, DraftLine>();
  const reported = groupFindings(params.drafts);

  // A record with only `T007`s and no sign-off, such as a draft under
  // `okf.drafts: allow`, which reports no `T001`, isn't listed for them.
  const paths = new Set([
    ...[...reported]
      .filter(
        ([, { changes, draft }]) =>
          draft !== undefined || readSignedOff(changes) !== undefined
      )
      .map(([path]) => path),
    ...lines.keys(),
  ]);

  return [...paths].sort().map((path): RecordState => {
    const { changes, draft } = reported.get(path) ?? NO_FINDINGS;
    const blob = files.blobs.get(path);
    const line = lines.get(path);
    const signedOff = readSignedOff(changes);

    if (draft === undefined && signedOff !== undefined) {
      return listRenewal({
        blob: blob ?? headBlobs.get(path),
        changes,
        path,
        signedOff,
      });
    }

    if (files.removed.has(path)) {
      return { path, state: "removed" };
    }

    // A renewal's record stays signed off, wherever it is.
    if (draft === undefined && line?.isRenewal === true) {
      return { path, state: "renewed" };
    }

    if (draft === undefined) {
      return { path, state: blob === undefined ? "removed" : "settled" };
    }

    if (blob === undefined) {
      return { path, state: "elsewhere" };
    }

    const cited = listCited(changes);

    return line?.left !== undefined && !isBlocked && line.blob === blob
      ? { left: line.left, path, state: "draft" }
      : {
          blob,
          ...(cited.length === 0 ? {} : { cited }),
          isNew: files.added.has(path),
          path,
          state: "sign-off",
        };
  });
}

/** A record with no findings. */
const NO_FINDINGS: RecordFindings = { changes: [], draft: undefined };

/**
 * Group the findings by record, so a draft's `T001` and each of its `T007`s
 * stay apart and none replaces another.
 */
function groupFindings(
  findings: readonly CheckFinding[]
): Map<string, RecordFindings> {
  const grouped = new Map<string, RecordFindings>();

  for (const finding of findings) {
    const { changes, draft } = grouped.get(finding.path) ?? NO_FINDINGS;

    grouped.set(
      finding.path,
      finding.code === "T001"
        ? { changes, draft: finding }
        : { changes: [...changes, finding], draft }
    );
  }

  return grouped;
}

/** The cited files a record's `T007`s name, sorted, each once. */
function listCited(changes: readonly CheckFinding[]): string[] {
  return [
    ...new Set(
      changes.flatMap(({ sources = [] }) => sources.map(({ path }) => path))
    ),
  ].sort();
}

/**
 * Say where a signed-off record a cited file changed for stands: behind
 * when a change is in a commit the head doesn't hold, ready to sign off
 * again at its blob, or, with no blob read, signed off in a terminal.
 */
function listRenewal(params: {
  /** Its blob at the head, if read. @example "3b18e512…" */
  blob: string | undefined;

  /** Its `T007` findings. @example `[{ code: "T007", … }]` */
  changes: readonly CheckFinding[];

  /** The record. @example "docs/decisions/a.md" */
  path: string;

  /**
   * Its latest current sign-off.
   *
   * @example `{ at: "2026-10-02T15:00:00Z", by: "human:jjloneman" }`
   */
  signedOff: SignedOff;
}): RecordState {
  const { blob, changes, path, signedOff } = params;
  const behind = changes.filter(
    ({ sourceChange }) => sourceChange?.isInHead === false
  );

  if (behind.length > 0) {
    return { cited: listCited(behind), path, state: "behind" };
  }

  return blob === undefined
    ? { path, state: "elsewhere" }
    : {
        blob,
        cited: listCited(changes),
        path,
        signedOffAt: signedOff.at,
        signedOffBy: signedOff.by,
        ...(signedOff.displayName === undefined
          ? {}
          : { signedOffByDisplayName: signedOff.displayName }),
        state: "renew",
      };
}

/**
 * Read the sign-off a record's `T007`s came after, which each of them names
 * alike, or nothing for a record with none.
 */
function readSignedOff(
  changes: readonly CheckFinding[]
): SignedOff | undefined {
  const [signedOff] = changes.flatMap(({ sourceChange }) =>
    sourceChange?.signedOffAt === undefined ||
    sourceChange.signedOffBy === undefined
      ? []
      : [
          {
            at: sourceChange.signedOffAt,
            by: sourceChange.signedOffBy,
            ...(sourceChange.signedOffByDisplayName === undefined
              ? {}
              : { displayName: sourceChange.signedOffByDisplayName }),
          },
        ]
  );

  return signedOff;
}
