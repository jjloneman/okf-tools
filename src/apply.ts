/*
 * The steps both run modes share once records are chosen: work out the
 * edits, then write and commit them.
 *
 * - Split in two, so the interactive mode can show the plan and ask before
 *   anything is written.
 */

import type { RunContext } from "./run-context.ts";
import type { UncommittedSignOffs } from "./uncommitted-sign-offs.ts";

import { checkCommittable, commitFiles, toPathKey } from "./git.ts";
import { describeError } from "./output.ts";
import {
  buildCommitMessage,
  type Candidate,
  currentTimestamp,
  prepareEdits,
  type RecordEdit,
} from "./records.ts";
import { writeRecords } from "./repo-write.ts";
import { isRecordUnchanged } from "./repo.ts";

/** What applying a plan did. */
export type ApplyOutcome =
  | {
      /**
       * Nothing was written: a record changed on disk or became unreadable
       * since it was read, git would refuse the commit, or a write failed
       * and the others were restored; the message names any record the
       * restore couldn't put back.
       *
       * @example "notWritten"
       */
      kind: "notWritten";

      /**
       * What to tell the person.
       *
       * @example `"docs/decisions/a.md changed on disk since it was read; nothing written."`
       */
      message: string;
    }
  | {
      /**
       * The commit's short hash.
       *
       * @example "1a2b3c4"
       */
      hash: string;

      /**
       * The files were written and committed.
       *
       * @example "committed"
       */
      kind: "committed";
    }
  | {
      /**
       * The commit failed after the files were written.
       *
       * @example "commitFailed"
       */
      kind: "commitFailed";

      /**
       * What to tell the person.
       *
       * @example
       * ```ts
       * "The files are edited on disk but the commit failed:\nhook says no"
       * ```
       */
      message: string;
    }
  | {
      /**
       * The files were written, and left uncommitted on purpose.
       *
       * @example "written"
       */
      kind: "written";
    };

/**
 * What a `--dry-run` found: the refusal a real run would stop on before
 * writing, or what it would write and commit.
 */
export type DryRunOutcome =
  | {
      /**
       * The files a commit would name; empty when the run wouldn't commit.
       *
       * @example ["kb/a.md"]
       */
      commitPaths: readonly string[];

      /**
       * The edits a real run would write.
       *
       * @example `[{ filePath: "kb/a.md", originalText: "…", text: "…" }]`
       */
      edits: readonly RecordEdit[];

      /**
       * Every check a real run makes before writing passed.
       *
       * @example "dryRun"
       */
      kind: "dryRun";
    }
  | NotWritten;

/** What a run is about to do, before anything is written. */
export type VerificationPlan = {
  /**
   * The chosen records to edit, as they were read; the edits are rebuilt from
   * them at write time, with that moment's timestamp.
   *
   * @example `[]`
   */
  candidates: readonly Candidate[];

  /**
   * The config file's edit that saves the signer's display name, written
   * with the records, all or nothing, and committed with them; none when
   * the run saves no name.
   *
   * @example `{ filePath: "okf.config.json", originalText: "{}", text: "…" }`
   */
  configEdit?: RecordEdit | undefined;

  /**
   * The edited records that have other uncommitted changes, which a commit
   * will include; empty when the run doesn't commit.
   *
   * @example `["docs/decisions/package-promise.md"]`
   */
  dirtyPaths: string[];

  /**
   * The chosen records' paths from the repo root, the edited and the
   * uncommitted alike: what the commit names.
   *
   * @example `["docs/decisions/package-promise.md"]`
   */
  filePaths: string[];

  /**
   * The commit message.
   *
   * @example `"docs(decisions): 📝 verify 1 decision record\n\n- A (a.md)"`
   */
  message: string;

  /**
   * The chosen records already verified on disk but not committed, which the
   * commit takes as they are, with no edit.
   *
   * @example `[]`
   */
  uncommitted: readonly Candidate[];
};

/** The outcome of a run that stopped before writing anything. */
type NotWritten = Extract<ApplyOutcome, Record<"kind", "notWritten">>;

/** What applying a verification plan reads from the run. */
type VerificationContext = Pick<
  RunContext,
  | "displayName"
  | "repoRoot"
  | "shouldCommit"
  | "staleIn"
  | "style"
  | "verifiedBy"
>;

/**
 * Write the plan's edits, then commit them unless the run says not to.
 *
 * - Every record is read again first: if one changed on disk since the plan
 *   was made (an edit saved while the prompt was open), or can't be read any
 *   more, nothing is written.
 *
 * - A committing run asks git first whether it would commit these files, so
 *   a refusal git is known to make leaves them as they were.
 *
 * - The edits are rebuilt with the current time, so `verified.at` is when the
 *   person confirmed, not when the checklist opened.
 */
export function applyVerification(params: {
  /**
   * The run's settings: where the repo is, whether to commit, how long a
   * sign-off lasts, and who signs.
   *
   * @example `{ repoRoot: "/repo", shouldCommit: true, … }`
   */
  context: VerificationContext;

  /**
   * The plan to apply, as `planVerification` made it.
   *
   * @example `{ candidates: [], … }`
   */
  plan: VerificationPlan;
}): ApplyOutcome {
  const { context, plan } = params;
  const { repoRoot, shouldCommit } = context;
  const { configEdit } = plan;
  const ready = prepareVerification(params);

  if (ready.kind === "notWritten") {
    return ready;
  }

  const outcome = commitEdits({
    edits: ready.edits,
    filePaths: listCommitPaths(plan),
    message: plan.message,
    repoRoot,
    shouldCommit,
  });

  // A re-run doesn't ask again, so it wouldn't commit the saved name.
  return outcome.kind === "commitFailed" && configEdit !== undefined
    ? {
        ...outcome,
        message: `${outcome.message}\n${configEdit.filePath} keeps your display name uncommitted, and okf verify won't commit it again: commit it with the records.`,
      }
    : outcome;
}

/**
 * Write the edits, then commit the files unless the run says not to.
 *
 * - A committing run asks git first whether it would commit these files, so
 *   a refusal git is known to make leaves them as they were.
 *
 * - The commit names `filePaths`, which may hold files edited earlier, such
 *   as a sign-off left on disk by a rejected commit, beside the edited ones.
 */
export function commitEdits(params: {
  /** The records' new text. @example `[{ filePath: "kb/a.md", … }]` */
  edits: readonly RecordEdit[];

  /** The files the commit names. @example ["kb/a.md"] */
  filePaths: readonly string[];

  /** The commit message. @example "docs(kb): 📝 verify 1 okf record" */
  message: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** Whether to commit after writing. @example true */
  shouldCommit: boolean;
}): ApplyOutcome {
  const { edits, filePaths, message, repoRoot, shouldCommit } = params;
  const refusal = findCommitRefusal(params);

  if (refusal !== undefined) {
    return refusal;
  }

  const written = writeRecords({ edits, repoRoot });

  if (!written.isOk) {
    return { kind: "notWritten", message: written.reason };
  }

  if (!shouldCommit) {
    return { kind: "written" };
  }

  const commit = commitFiles({ filePaths, message, repoRoot });

  return commit.isOk
    ? { hash: commit.hash, kind: "committed" }
    : {
        kind: "commitFailed",
        message: `The files are edited on disk but the commit failed:\n${commit.reason}`,
      };
}

/**
 * Word the warning about chosen records that have other uncommitted changes.
 */
export function describeDirtyPaths(dirtyPaths: readonly string[]): string {
  return `These also have other uncommitted changes, which the commit will include:\n${dirtyPaths.join("\n")}`;
}

/**
 * Check that each record still reads as it did when it was loaded, so a
 * write never overwrites an edit made since.
 *
 * @returns why nothing may be written, or `undefined` when none changed.
 */
export function findDiskChange(params: {
  /**
   * The records, each with its text as it was loaded.
   *
   * @example `[{ filePath: "kb/a.md", text: "---\n…" }]`
   */
  records: readonly Pick<Candidate, "filePath" | "text">[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): NotWritten | undefined {
  const { records, repoRoot } = params;
  const changedPaths: string[] = [];

  for (const { filePath, text } of records) {
    let isUnchanged: boolean;

    try {
      isUnchanged = isRecordUnchanged({ filePath, repoRoot, text });
    } catch (error) {
      return {
        kind: "notWritten",
        message: `${filePath} can't be read any more: ${describeError(error)}\nNo files changed.`,
      };
    }

    if (!isUnchanged) {
      changedPaths.push(filePath);
    }
  }

  return changedPaths.length > 0
    ? {
        kind: "notWritten",
        message: `${changedPaths.join(", ")} changed on disk since it was read; nothing written.`,
      }
    : undefined;
}

/** List the files a plan's commit names: its records, then any config. */
export function listCommitPaths(
  plan: Pick<VerificationPlan, "configEdit" | "filePaths">
): string[] {
  const { configEdit, filePaths } = plan;

  return configEdit === undefined
    ? [...filePaths]
    : [...filePaths, configEdit.filePath];
}

/**
 * Work out what verifying the chosen records will do, without writing.
 *
 * - Listing already left out any record the edits refuse, and
 *   `applyVerification` checks again before writing.
 *
 * - `statusPaths` is what `git status` reported for the records, files new
 *   to `HEAD` left out, each as its `toPathKey`, read by the caller, so
 *   planning never calls git and can't fail.
 *
 * - A record in `uncommitted.paths` is committed as it is, not edited, and is
 *   warned about only when it changed by more than the sign-off.
 */
export function planVerification(params: {
  /**
   * The run's settings: the bundle directories and whether to commit.
   *
   * @example `{ bundleDirs: ["/repo/docs"], shouldCommit: true }`
   */
  context: Pick<RunContext, "bundleDirs" | "shouldCommit">;

  /** The records the person chose to verify. @example `[]` */
  selected: readonly Candidate[];

  /**
   * What `git status` reported for the records, each as its `toPathKey`.
   *
   * @example `new Set(["docs/decisions/a.md"])`
   */
  statusPaths: ReadonlySet<string>;

  /**
   * The records already signed off but not committed, when there are any.
   *
   * @example `{ paths: new Set(), signOffOnlyPaths: new Set() }`
   */
  uncommitted?: UncommittedSignOffs;
}): VerificationPlan {
  const {
    context,
    selected,
    statusPaths,
    uncommitted = { paths: new Set(), signOffOnlyPaths: new Set() },
  } = params;
  const { bundleDirs, shouldCommit } = context;

  const isUncommitted = ({ filePath }: Candidate): boolean =>
    uncommitted.paths.has(filePath);

  const candidates = selected.filter((candidate) => !isUncommitted(candidate));
  const dirtyPaths = selected
    .map(({ filePath }) => filePath)
    .filter(
      (filePath) =>
        statusPaths.has(toPathKey(filePath)) &&
        !uncommitted.signOffOnlyPaths.has(filePath)
    );

  return {
    candidates,
    dirtyPaths: shouldCommit ? dirtyPaths : [],
    filePaths: selected.map(({ filePath }) => filePath),
    message: buildCommitMessage({ bundleDirs, selected }),
    uncommitted: selected.filter(isUncommitted),
  };
}

/**
 * Make every check `commitEdits` makes before writing, and write nothing,
 * for `--dry-run`.
 *
 * - It fails where a real run would fail before writing; a hook that rejects
 *   the commit, or a write that fails, can't be foreseen.
 */
export function previewCommit(params: {
  /** The records' new text. @example `[{ filePath: "kb/a.md", … }]` */
  edits: readonly RecordEdit[];

  /** The files the commit would name. @example ["kb/a.md"] */
  filePaths: readonly string[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** Whether the run would commit. @example true */
  shouldCommit: boolean;
}): DryRunOutcome {
  const { edits, filePaths, shouldCommit } = params;

  return (
    findCommitRefusal(params) ?? {
      commitPaths: shouldCommit ? filePaths : [],
      edits,
      kind: "dryRun",
    }
  );
}

/**
 * Make every check `applyVerification` makes before writing, and write
 * nothing, for `--dry-run`.
 */
export function previewVerification(params: {
  /**
   * The run's settings: where the repo is, whether to commit, how long a
   * sign-off lasts, and who signs.
   *
   * @example `{ repoRoot: "/repo", shouldCommit: true, … }`
   */
  context: VerificationContext;

  /**
   * The plan to preview, as `planVerification` made it.
   *
   * @example `{ candidates: [], … }`
   */
  plan: VerificationPlan;
}): DryRunOutcome {
  const { context, plan } = params;
  const ready = prepareVerification(params);

  return ready.kind === "notWritten"
    ? ready
    : previewCommit({
        edits: ready.edits,
        filePaths: listCommitPaths(plan),
        repoRoot: context.repoRoot,
        shouldCommit: context.shouldCommit,
      });
}

/**
 * Ask git whether it would commit the files, when the run commits, so a
 * refusal git is known to make leaves them as they were.
 *
 * @returns the refusal, or `undefined` when there's none.
 */
function findCommitRefusal(params: {
  /** The files the commit names. @example ["kb/a.md"] */
  filePaths: readonly string[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** Whether the run commits. @example true */
  shouldCommit: boolean;
}): NotWritten | undefined {
  const { filePaths, repoRoot, shouldCommit } = params;

  if (!shouldCommit) {
    return undefined;
  }

  const committable = checkCommittable({ filePaths, repoRoot });

  return committable.isOk
    ? undefined
    : {
        kind: "notWritten",
        message: `${committable.reason}\nNo files changed.`,
      };
}

/**
 * Check a plan's records still read as they did, then build its edits with
 * the current time.
 *
 * - Listing checked these same texts for the sign-off, so this guards
 *   against the two checks ever disagreeing, and refuses a `stale_after`
 *   that `--stale-in` can't overwrite, which listing doesn't check: all or
 *   nothing.
 */
function prepareVerification(params: {
  /**
   * The run's settings: where the repo is, how long a sign-off lasts, and
   * who signs.
   *
   * @example `{ repoRoot: "/repo", shouldCommit: true, … }`
   */
  context: VerificationContext;

  /**
   * The plan, as `planVerification` made it.
   *
   * @example `{ candidates: [], … }`
   */
  plan: VerificationPlan;
}):
  | {
      /**
       * The edits to write.
       *
       * @example `[{ filePath: "kb/a.md", originalText: "…", text: "…" }]`
       */
      edits: RecordEdit[];

      /**
       * The records are ready to write.
       *
       * @example "ready"
       */
      kind: "ready";
    }
  | NotWritten {
  const { context, plan } = params;
  const { displayName, repoRoot, staleIn, style, verifiedBy } = context;
  const { candidates, configEdit, uncommitted } = plan;
  const configs =
    configEdit === undefined
      ? []
      : [{ filePath: configEdit.filePath, text: configEdit.originalText }];
  const diskChange = findDiskChange({
    records: [...candidates, ...uncommitted, ...configs],
    repoRoot,
  });

  if (diskChange !== undefined) {
    return diskChange;
  }

  const { edits, failures } = prepareEdits({
    at: currentTimestamp(),
    candidates,
    displayName,
    staleIn,
    style,
    verifiedBy,
  });

  return failures.length > 0
    ? {
        kind: "notWritten",
        message: `No files changed.\n${failures.join("\n")}`,
      }
    : {
        edits: configEdit === undefined ? edits : [...edits, configEdit],
        kind: "ready",
      };
}
