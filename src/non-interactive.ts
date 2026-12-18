import type { CliOptions } from "./options/verify.ts";
import type { Outcome } from "./outcome.ts";
import type { RunContext } from "./run-context.ts";

import {
  type ApplyOutcome,
  applyVerification,
  describeDirtyPaths,
  type DryRunOutcome,
  planVerification,
  previewVerification,
} from "./apply.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import { listDirtyPaths } from "./git-paths.ts";
import { toPathKey } from "./git.ts";
import { type Output, toTerminalLine } from "./output.ts";
import { type Candidate, describeState, needsSignOff } from "./records.ts";
import { orderRecordPaths, resolveRecordPaths } from "./repo-paths.ts";
import { listBundleChanges, loadCandidate, loadCandidatesAt } from "./repo.ts";
import {
  markSourceChanges,
  NO_SOURCE_CHANGES,
  readSourceChangesOrSay,
  type SourceChanges,
} from "./source-changes.ts";
import { DRY_RUN_NOTE, printPreviews } from "./text-diff.ts";
import {
  findUncommittedSignOffs,
  type UncommittedSignOffs,
} from "./uncommitted-sign-offs.ts";

/** The records a run would consider, or why they can't be loaded. */
type LoadResult =
  | {
      /**
       * The records.
       *
       * @example `[]`
       */
      candidates: Candidate[];

      /**
       * Whether they loaded; `true` here.
       *
       * @example true
       */
      isOk: true;

      /**
       * Which records' cited files changed since they were last seen.
       *
       * @example `{ changes: new Map(), citingPaths: [], historyFailures: [] }`
       */
      sources: SourceChanges;

      /**
       * What `git status` reported while loading, when it was asked, each
       * path as its `toPathKey`.
       *
       * @example `new Set(["docs/decisions/a.md"])`
       */
      statusPaths?: ReadonlySet<string>;
    }
  | {
      /**
       * Whether they loaded; `false` here.
       *
       * @example false
       */
      isOk: false;

      /**
       * Why not.
       *
       * @example "No record at docs/decisions/missing.md."
       */
      reason: string;
    };

/**
 * Print what writing and committing a `--yes` run's edits did, and return
 * its exit code.
 */
export function reportOutcome(params: {
  /** The records edited, each printed with the verb. @example ["kb/a.md"] */
  filePaths: readonly string[];

  /**
   * What the run did, or under `--dry-run` would do, about git's index,
   * printed unless nothing was written.
   *
   * @example ["staged kb/a.md, so git's index no longer holds the sign-off"]
   */
  indexLines?: readonly string[] | undefined;

  /**
   * What writing and committing did, or under `--dry-run` would do.
   *
   * @example `{ kind: "written" }`
   */
  outcome: ApplyOutcome | DryRunOutcome;

  /** Where the lines go. @example `createOutput("okf")` */
  output: Output;

  /** What was done to each record. @example "verified" */
  verb: "revoked" | "verified";

  /**
   * What to say when the files were written but not committed, or under
   * `--dry-run` would be, if not that `--no-commit` left them so.
   *
   * @example "Nothing to commit: HEAD doesn't hold these sign-offs."
   */
  writtenNote?: string | undefined;
}): ExitCode {
  const {
    filePaths,
    indexLines = [],
    outcome,
    output,
    verb,
    writtenNote,
  } = params;

  const printEdited = (): void => {
    filePaths.forEach((filePath) => {
      output.info(`${verb} ${filePath}`);
    });
  };

  const printIndexLines = (): void => {
    indexLines.forEach((line) => {
      output.info(line);
    });
  };

  switch (outcome.kind) {
    case "commitFailed": {
      printEdited();
      printIndexLines();
      output.error(outcome.message);

      output.info(
        "Once the commit can go through, run the same command again to commit it."
      );

      return EXIT_CODES.failure;
    }

    case "committed": {
      printEdited();
      output.info(`committed ${outcome.hash}`);
      printIndexLines();

      return EXIT_CODES.ok;
    }

    case "dryRun": {
      printPreviews({ files: outcome.edits, say: output.info });

      filePaths.forEach((filePath) => {
        output.info(
          `would ${verb === "verified" ? "verify" : "revoke"} ${filePath}`
        );
      });

      if (outcome.commitPaths.length > 0) {
        output.info(`would commit ${outcome.commitPaths.join(", ")}`);
      } else if (writtenNote !== undefined) {
        output.info(writtenNote);
      }

      printIndexLines();
      output.info(DRY_RUN_NOTE);

      return EXIT_CODES.ok;
    }

    case "notWritten": {
      output.error(outcome.message);

      return EXIT_CODES.failure;
    }

    case "written": {
      printEdited();
      output.info(writtenNote ?? "Left uncommitted (--no-commit).");
      printIndexLines();

      return EXIT_CODES.ok;
    }
  }
}

/**
 * Verify records with no prompts: every changed record still needing a
 * sign-off (`--changed`), or the records named on the command line.
 *
 * - A named record that's already verified is skipped, not an error, unless
 *   its sign-off isn't committed yet, as after a rejected commit: a
 *   committing run then commits it as it is.
 *
 * - A record whose sign-off is current, but older than a change to a file
 *   it cites, is signed off again, with a line naming each change, and
 *   `--changed` adds those citing a path the branch changed.
 */
export function runNonInteractive(params: {
  /**
   * The run's repo, signer, and flags.
   *
   * @example `{ bundleDirs: ["docs/decisions"], … }`
   */
  context: RunContext;

  /**
   * Which records to verify: the changed ones, or those named.
   *
   * @example `{ isChanged: true, recordPaths: [] }`
   */
  options: Pick<CliOptions, "isChanged" | "isDryRun" | "recordPaths">;
}): ExitCode {
  const { context, options } = params;
  const { output } = context;
  const loaded = options.isChanged
    ? loadChanged(context)
    : loadNamed({ context, recordPaths: options.recordPaths });

  if (!loaded.isOk) {
    output.error(loaded.reason);

    return EXIT_CODES.failure;
  }

  const candidates = markSourceChanges({
    candidates: loaded.candidates,
    changes: loaded.sources.changes,
  });
  const found = context.shouldCommit
    ? findUncommittedSignOffs({ candidates, context })
    : undefined;

  if (found?.isOk === false) {
    output.error(found.reason);

    return EXIT_CODES.failure;
  }

  const uncommitted = found?.value ?? {
    paths: new Set<string>(),
    signOffOnlyPaths: new Set<string>(),
  };
  const uncommittedPaths = uncommitted.paths;

  const isChosen = (candidate: Candidate): boolean =>
    needsSignOff(candidate) || uncommittedPaths.has(candidate.filePath);

  candidates.forEach((candidate) => {
    const { filePath, sourceChanges = [] } = candidate;

    if (uncommittedPaths.has(filePath)) {
      output.info(
        `${options.isDryRun ? "would commit" : "committing"} ${filePath}: already verified, not yet committed`
      );
    } else if (isChosen(candidate)) {
      for (const change of sourceChanges) {
        output.info(toTerminalLine(`${filePath}: ${change}`));
      }
    } else {
      output.info(`skipped ${filePath}: ${describeState(candidate)}`);
    }
  });

  const selected = candidates.filter(isChosen);

  if (selected.length === 0) {
    output.info("Nothing to verify.");

    return EXIT_CODES.nothingToVerify;
  }

  return applySelection({
    context,
    isDryRun: options.isDryRun,
    selected,
    statusPaths: loaded.statusPaths,
    uncommitted,
  });
}

/**
 * Edit, then commit unless told not to, reporting each step, or under
 * `--dry-run` make every check before writing and print the edits.
 */
function applySelection(params: {
  /**
   * The run's repo, signer, and flags.
   *
   * @example `{ bundleDirs: ["docs/decisions"], … }`
   */
  context: RunContext;

  /** Whether `--dry-run` asked to write nothing. @example true */
  isDryRun: boolean;

  /** The records chosen to sign off. @example [] */
  selected: readonly Candidate[];

  /**
   * What `git status` reported for the records, when loading asked.
   *
   * @example new Set(["kb/a.md"])
   */
  statusPaths: ReadonlySet<string> | undefined;

  /**
   * The sign-offs already made but not yet committed.
   *
   * @example `{ paths: new Set(), signOffOnlyPaths: new Set() }`
   */
  uncommitted: UncommittedSignOffs;
}): ExitCode {
  const { context, isDryRun, selected, uncommitted } = params;
  const { output } = context;
  const statusPaths = readChosenStatus(params);

  if (!statusPaths.isOk) {
    output.error(statusPaths.reason);

    return EXIT_CODES.failure;
  }

  const plan = planVerification({
    context,
    selected,
    statusPaths: statusPaths.value,
    uncommitted,
  });

  if (plan.dirtyPaths.length > 0) {
    output.info(describeDirtyPaths(plan.dirtyPaths));
  }

  const outcome = isDryRun
    ? previewVerification({ context, plan })
    : applyVerification({ context, plan });

  return reportOutcome({
    filePaths: plan.candidates.map(({ filePath }) => filePath),
    outcome,
    output,
    verb: "verified",
  });
}

/**
 * Load every changed record in the bundles, and every signed-off record
 * with changes that cites a path the branch changed.
 */
function loadChanged(context: RunContext): LoadResult {
  const {
    bundleDirs,
    displayName,
    excludeGlobs,
    output,
    repoRoot,
    verifiedBy,
  } = context;
  const changes = listBundleChanges({ bundleDirs, repoRoot });

  if (!changes.isOk) {
    return changes;
  }

  const { hasBranchDiff, paths, statusPaths } = changes.value;

  if (!hasBranchDiff) {
    output.info(
      "Can't diff against the base branch; using uncommitted changes only."
    );
  }

  const sources = readSourceChangesOrSay({
    context,
    say: output.error,
  });

  // The order `loadCandidates` lists them in for the interactive checklist.
  const filePaths = orderRecordPaths({
    bundleDirs,
    filePaths: [...paths, ...sources.citingPaths],
  });

  const { candidates, skipped } = loadCandidatesAt({
    bundleDirs,
    displayName,
    excludeGlobs,
    filePaths,
    repoRoot,
    verifiedBy,
  });

  // A changed record left out unseen would read as signed off, so it fails.
  if (skipped.length > 0) {
    return {
      isOk: false,
      reason: skipped.map(({ reason }) => reason).join("\n"),
    };
  }

  const branchKeys = new Set([...paths].map(toPathKey));

  // A record the branch didn't change joins only to renew a sign-off.
  const kept = candidates.filter(
    ({ filePath, state }) =>
      branchKeys.has(toPathKey(filePath)) || state === "verified"
  );

  return { candidates: kept, isOk: true, sources, statusPaths };
}

/**
 * Load the records named on the command line.
 *
 * - Which of their cited files changed is read only when one is already
 *   signed off, since a record that needs a sign-off gets one anyway, so a
 *   run with none never reads the bundles' history.
 */
function loadNamed(params: {
  /**
   * The run's repo, signer, and flags.
   *
   * @example `{ bundleDirs: ["docs/decisions"], … }`
   */
  context: RunContext;

  /** The records named on the command line, as typed. @example ["kb/a.md"] */
  recordPaths: readonly string[];
}): LoadResult {
  const { context, recordPaths } = params;
  const { bundleDirs, cwd, displayName, excludeGlobs, repoRoot, verifiedBy } =
    context;

  const resolved = resolveRecordPaths({
    bundleDirs,
    cwd,
    excludeGlobs,
    recordPaths,
    repoRoot,
  });

  if (!resolved.isOk) {
    return resolved;
  }

  const candidates: Candidate[] = [];

  for (const filePath of resolved.value) {
    const record = loadCandidate({
      displayName,
      filePath,
      repoRoot,
      verifiedBy,
    });

    if (record.kind !== "record") {
      return { isOk: false, reason: record.reason };
    }

    candidates.push(record.candidate);
  }

  const sources = candidates.some(({ state }) => state === "verified")
    ? readSourceChangesOrSay({
        context,
        say: context.output.error,
      })
    : NO_SOURCE_CHANGES;

  return { candidates, isOk: true, sources };
}

/**
 * Read what `git status` reports for the chosen records, for the warning
 * about other uncommitted changes.
 *
 * - Asks git only when the run commits and loading didn't already ask, so a
 *   run that never commits never needs `git status`.
 */
function readChosenStatus(params: {
  /**
   * The run's repo, signer, and flags.
   *
   * @example `{ bundleDirs: ["docs/decisions"], … }`
   */
  context: RunContext;

  /** The records chosen to sign off. @example [] */
  selected: readonly Candidate[];

  /**
   * What `git status` reported for the records, when loading asked.
   *
   * @example new Set(["kb/a.md"])
   */
  statusPaths: ReadonlySet<string> | undefined;
}): Outcome<ReadonlySet<string>> {
  const { context, selected, statusPaths } = params;
  const { repoRoot, shouldCommit } = context;

  if (statusPaths !== undefined || !shouldCommit) {
    return { isOk: true, value: statusPaths ?? new Set() };
  }

  const dirty = listDirtyPaths({
    filePaths: selected.map(({ filePath }) => filePath),
    repoRoot,
    shouldSkipNew: true,
  });

  return dirty.isOk
    ? { isOk: true, value: new Set(dirty.value.map(toPathKey)) }
    : dirty;
}
