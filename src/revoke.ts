/*
 * `okf verify --revoke`: takes the signer's own sign-off out of the records
 * named, with no prompts, then commits just those files.
 *
 * - All or nothing: a record the edit refuses writes nothing at all.
 *
 * - A record with no sign-off of the signer's is reported and left alone,
 *   unless `HEAD`'s copy holds one, as after a rejected commit: a committing
 *   run then commits it as it is.
 *
 * - Under `--dry-run` it makes every check before writing, then prints the
 *   edits as diffs and writes nothing.
 */
import type { ExitCode } from "./exit-codes.ts";
import type { Candidate, RecordEdit } from "./records.ts";
import type { RunContext } from "./run-context.ts";

import {
  commitEdits,
  describeDirtyPaths,
  findDiskChange,
  previewCommit,
} from "./apply.ts";
import { EXIT_CODES } from "./exit-codes.ts";
import { revokeRecord } from "./frontmatter/revoke.ts";
import {
  findOwnEntry,
  parseFrontmatter,
  splitFrontmatter,
} from "./frontmatter/shared.ts";
import { readTextsAt } from "./git-blobs.ts";
import { listDirtyPaths } from "./git-paths.ts";
import { reportOutcome } from "./non-interactive.ts";
import { buildCommitMessage } from "./records.ts";
import { resolveRecordPaths } from "./repo-paths.ts";
import { loadCandidate } from "./repo.ts";

/** What revoking each named record would do, before anything is written. */
type RevokePlan = {
  /**
   * The records whose sign-off is taken out, with their new text.
   *
   * @example `[{ filePath: "kb/a.md", originalText: "…", text: "…" }]`
   */
  edits: RecordEdit[];

  /**
   * One line per record the edit refuses.
   *
   * @example `["kb/a.md: frontmatter isn't valid YAML"]`
   */
  failures: string[];

  /**
   * One line per record skipped, or committed as it is on disk.
   *
   * @example `["skipped kb/a.md: no sign-off by human:jjloneman"]`
   */
  notes: string[];

  /**
   * The records the commit takes with changes besides the revocation.
   *
   * @example ["kb/a.md"]
   */
  otherChanges: string[];

  /**
   * Every record the commit names: the edited ones `HEAD` holds a sign-off
   * of, then those revoked on disk but not committed.
   *
   * @example `[{ filePath: "kb/a.md", summary: { … }, text: "…" }]`
   */
  selected: Candidate[];
};

/** What a committing run that has nothing to commit says. */
const NOTHING_TO_COMMIT =
  "Nothing to commit: HEAD doesn't hold these sign-offs.";

/**
 * Take the signer's own sign-off out of each named record, and set a
 * `stable` record back to `draft`, then commit just those files unless
 * `--no-commit` says not to.
 *
 * - A revocation of a sign-off `HEAD` doesn't hold, since it was never
 *   committed, is written but left out of the commit.
 */
export function runRevoke(params: {
  /**
   * The run's repo, signer, and flags.
   *
   * @example `{ bundleDirs: ["docs/decisions"], … }`
   */
  context: RunContext;

  /** Whether `--dry-run` asked to write nothing. @example true */
  isDryRun: boolean;

  /** The records named on the command line, as typed. @example ["kb/a.md"] */
  recordPaths: readonly string[];
}): ExitCode {
  const { context, isDryRun, recordPaths } = params;
  const { bundleDirs, cwd, excludeGlobs, output, repoRoot, shouldCommit } =
    context;
  const resolved = resolveRecordPaths({
    bundleDirs,
    cwd,
    excludeGlobs,
    recordPaths,
    repoRoot,
  });

  if (!resolved.isOk) {
    output.error(resolved.reason);

    return EXIT_CODES.failure;
  }

  const candidates: Candidate[] = [];

  for (const filePath of resolved.value) {
    const record = loadCandidate({
      filePath,
      isReadOnly: true,
      repoRoot,
      verifiedBy: context.verifiedBy,
    });

    if (record.kind !== "record") {
      output.error(record.reason);

      return EXIT_CODES.failure;
    }

    candidates.push(record.candidate);
  }

  // Only a committing run needs `HEAD`, and only for a record git sees as
  // changed, since any other reads the same there as on disk.
  const dirty = shouldCommit
    ? listDirtyPaths({
        filePaths: candidates.map(({ filePath }) => filePath),
        repoRoot,
        shouldSkipNew: false,
      })
    : { isOk: true as const, value: [] };

  if (!dirty.isOk) {
    output.error(dirty.reason);

    return EXIT_CODES.failure;
  }

  // A branch with no commits reads every file as missing, not as a failure.
  const heads = readTextsAt({
    names: dirty.value.map((filePath) => `HEAD:${filePath}`),
    repoRoot,
  });

  if (!heads.isOk) {
    output.error(heads.reason);

    return EXIT_CODES.failure;
  }

  const plan = planRevocations({
    candidates,
    headTexts: new Map(
      dirty.value.map((filePath) => [
        filePath,
        heads.value.get(`HEAD:${filePath}`),
      ])
    ),
    isDryRun,
    verifiedBy: context.verifiedBy,
  });

  if (plan.failures.length > 0) {
    output.error(`No files changed.\n${plan.failures.join("\n")}`);

    return EXIT_CODES.failure;
  }

  plan.notes.forEach((note) => {
    output.info(note);
  });

  if (plan.edits.length === 0 && plan.selected.length === 0) {
    output.info("Nothing to revoke.");

    return EXIT_CODES.nothingToVerify;
  }

  if (plan.otherChanges.length > 0) {
    output.info(describeDirtyPaths(plan.otherChanges));
  }

  const editedPaths = plan.edits.map(({ filePath }) => filePath);
  const writtenPaths = new Set([
    ...editedPaths,
    ...plan.selected.map(({ filePath }) => filePath),
  ]);
  const commit = {
    edits: plan.edits,
    filePaths: plan.selected.map(({ filePath }) => filePath),
    repoRoot,
    shouldCommit: shouldCommit && plan.selected.length > 0,
  };
  const outcome =
    findDiskChange({
      records: candidates.filter(({ filePath }) => writtenPaths.has(filePath)),
      repoRoot,
    }) ??
    (isDryRun
      ? previewCommit(commit)
      : commitEdits({
          ...commit,
          message: buildCommitMessage({
            bundleDirs,
            isRevoke: true,
            selected: plan.selected,
          }),
        }));

  return reportOutcome({
    filePaths: editedPaths,
    outcome,
    output,
    verb: "revoked",
    writtenNote: shouldCommit ? NOTHING_TO_COMMIT : undefined,
  });
}

/**
 * Work out each record's revocation, noting each record left alone, and each
 * one already revoked that a committing run will commit as it is.
 *
 * - `headTexts` holds `HEAD`'s copy of each record git sees as changed, read
 *   only by a committing run, so a record not in it is never compared.
 */
function planRevocations(params: {
  /**
   * The named records, as loaded.
   *
   * @example `[{ filePath: "kb/a.md", summary: { … }, text: "…" }]`
   */
  candidates: readonly Candidate[];

  /**
   * `HEAD`'s copy of each changed record, or `undefined` when it has none.
   *
   * @example `new Map([["kb/a.md", "---\n…"]])`
   */
  headTexts: ReadonlyMap<string, string | undefined>;

  /** Whether `--dry-run` asked to write nothing. @example true */
  isDryRun: boolean;

  /** Whose sign-off comes out. @example "human:jjloneman" */
  verifiedBy: string;
}): RevokePlan {
  const { candidates, headTexts, isDryRun, verifiedBy } = params;
  const plan: RevokePlan = {
    edits: [],
    failures: [],
    notes: [],
    otherChanges: [],
    selected: [],
  };
  const uncommitted: Candidate[] = [];

  candidates.forEach((candidate) => {
    const { filePath, text } = candidate;
    const result = revokeRecord({ text, verifiedBy });
    const head = readHeadSignOff({
      headText: headTexts.get(filePath),
      verifiedBy,
    });

    if (result.isOk) {
      plan.edits.push({ filePath, originalText: text, text: result.text });

      // Only a changed record is in `headTexts`, so one that isn't is
      // committed as `HEAD` holds it.
      if (headTexts.has(filePath) && !head.hasOwnSignOff) {
        plan.notes.push(
          `${filePath}: HEAD doesn't hold this sign-off, so the commit leaves it out`
        );

        return;
      }

      plan.selected.push(candidate);

      if (head.hasOwnSignOff && head.revokedText !== result.text) {
        plan.otherChanges.push(filePath);
      }

      return;
    }

    if (result.kind !== "noSignOff") {
      plan.failures.push(`${filePath}: ${result.reason}`);

      return;
    }

    if (!head.hasOwnSignOff) {
      plan.notes.push(`skipped ${filePath}: ${result.reason}`);

      return;
    }

    plan.notes.push(
      `${isDryRun ? "would commit" : "committing"} ${filePath}: sign-off already revoked, not yet committed`
    );
    uncommitted.push(candidate);

    if (head.revokedText !== text) {
      plan.otherChanges.push(filePath);
    }
  });

  plan.selected.push(...uncommitted);

  return plan;
}

/**
 * Read whether `HEAD`'s copy of a record holds the signer's sign-off, by
 * meaning, not bytes, and what it reads as with that sign-off taken out.
 *
 * - A copy whose layout the edit refuses can still hold one, so a sign-off
 *   taken out by hand is committed on the re-run.
 */
function readHeadSignOff(params: {
  /** `HEAD`'s copy, if it has one. @example `"---\nverified: …\n---\n"` */
  headText: string | undefined;

  /** Whose sign-off comes out. @example "human:jjloneman" */
  verifiedBy: string;
}): {
  /** Whether `HEAD`'s copy holds the signer's sign-off. @example true */
  hasOwnSignOff: boolean;

  /**
   * `HEAD`'s copy with the sign-off taken out, when the edit can make it.
   *
   * @example `"---\nstatus: draft\n---\n"`
   */
  revokedText: string | undefined;
} {
  const { verifiedBy } = params;

  // A record `HEAD` doesn't hold reads as text with no frontmatter.
  const headText = params.headText ?? "";
  const block = splitFrontmatter(headText);
  const revoked = revokeRecord({ text: headText, verifiedBy });

  return {
    hasOwnSignOff:
      block !== undefined &&
      findOwnEntry({ doc: parseFrontmatter(block.text), verifiedBy }) !==
        undefined,
    revokedText: revoked.isOk ? revoked.text : undefined,
  };
}
