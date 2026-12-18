import {
  cancel,
  confirm,
  intro,
  isCancel,
  log,
  multiselect,
  MULTISELECT_INSTRUCTIONS,
  note,
  outro,
  select,
  updateSettings,
} from "@clack/prompts";
import path from "node:path";
import { styleText } from "node:util";

import type { RunContext } from "./run-context.ts";

import {
  type ApplyOutcome,
  applyVerification,
  describeDirtyPaths,
  listCommitPaths,
  planVerification,
} from "./apply.ts";
import { chooseDisplayName } from "./display-name-ask.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import { createGhRunner } from "./gh.ts";
import { toPathKey } from "./git.ts";
import { toTerminalLine } from "./output.ts";
import { type Candidate, describeState, needsSignOff } from "./records.ts";
import { listBundleChanges, loadCandidates } from "./repo.ts";
import { describeSignOffDiff, readSignOffDiff } from "./sign-off-diff.ts";
import { markSourceChanges, readSourceChangesOrSay } from "./source-changes.ts";

/**
 * Ctrl-D's byte, which clack doesn't treat as a cancel.
 *
 * - readline closes its interface on it, so a prompt left listening would
 *   never settle, and Node would exit `13` on the unsettled top-level await.
 */
const END_OF_TRANSMISSION = "\u0004";

/**
 * The color each kind of line in a hunk is shown in, by its first characters.
 */
const HUNK_LINE_COLORS = [
  { color: "cyan", prefix: "@@" },
  { color: "green", prefix: "+" },
  { color: "red", prefix: "-" },
] as const;

/** The checklist's legend entry for clack's toggle-all key. */
const TOGGLE_ALL_INSTRUCTION = `${styleText("dim", "A:")} toggle all`;

/**
 * Verify records through prompts: choose, review, confirm, edit, commit.
 *
 * @returns the exit code; a cancel ends the run with nothing changed and `0`.
 */
export async function runInteractive(context: RunContext): Promise<ExitCode> {
  const {
    bundleDirs,
    displayName,
    excludeGlobs,
    repoRoot,
    shouldCommit,
    verifiedBy,
  } = context;

  updateSettings({ aliases: { [END_OF_TRANSMISSION]: "cancel" } });
  intro(`Verify records in ${bundleDirs.join(", ")}`);

  const changes = listBundleChanges({ bundleDirs, repoRoot });

  if (!changes.isOk) {
    cancel(changes.reason);

    return EXIT_CODES.failure;
  }

  const { hasBranchDiff, paths, statusPaths } = changes.value;

  if (!hasBranchDiff) {
    log.warn(
      "Can't diff against the base branch; showing uncommitted changes only."
    );
  }

  const loaded = loadCandidates({
    bundleDirs,
    displayName,
    excludeGlobs,
    repoRoot,
    verifiedBy,
  });

  if (!loaded.isOk) {
    cancel(loaded.reason);

    return EXIT_CODES.failure;
  }

  const { skipped } = loaded.value;
  const hasSkipped = skipped.length > 0;

  for (const { reason } of skipped) {
    log.warn(`Skipping ${reason}`);
  }

  const sources = readSourceChangesOrSay({
    context,
    say: log.warn,
  });
  const all = markSourceChanges({
    candidates: loaded.value.candidates,
    changes: sources.changes,
  });

  if (all.length === 0) {
    cancel(describeAllSkipped(skipped.length));

    return EXIT_CODES.failure;
  }

  // git's spelling of a name can differ from the disk's in Unicode form.
  const changedKeys = new Set([...paths].map(toPathKey));
  const citingKeys = new Set(sources.citingPaths.map(toPathKey));
  const isChanged = ({
    filePath,
  }: {
    /** The record's path from the repo root. @example "docs/a.md" */
    filePath: string;
  }): boolean => changedKeys.has(toPathKey(filePath));

  /*
   * A signed-off record that cites a path the branch changed counts as
   * changed too, so its sign-off can be renewed.
   *
   * - A draft the branch didn't touch stays out, as before, so the branch
   *   never offers it a first sign-off.
   */
  const changed = all.filter(
    (candidate) =>
      isChanged(candidate) ||
      (candidate.state === "verified" &&
        citingKeys.has(toPathKey(candidate.filePath)))
  );
  const shown = await chooseScope({
    all,
    changed,
    hasSkippedChanges: skipped.some(isChanged),
  });

  if (shown === undefined) {
    return cancelRun();
  }

  if (!shown.some(needsSignOff)) {
    outro(
      hasSkipped
        ? "Every listed record is already verified; fix the skipped ones above."
        : "Every listed record is already verified."
    );

    return EXIT_CODES.ok;
  }

  const selected = await chooseRecords(shown);

  if (selected === undefined) {
    return cancelRun();
  }

  showSignOffDiffs({ repoRoot, selected, verifiedBy });

  const choice = await chooseDisplayName({
    context,
    gh: createGhRunner(repoRoot),
  });

  if (choice === undefined) {
    return cancelRun();
  }

  const planned = planVerification({ context, selected, statusPaths });
  const { configEdit, messageLine } = choice;
  const plan = {
    ...planned,
    configEdit,
    message:
      messageLine === undefined
        ? planned.message
        : `${planned.message}\n${messageLine}`,
  };
  const { dirtyPaths, filePaths, message } = plan;
  const commitPaths = listCommitPaths(plan);

  note(
    shouldCommit
      ? `${commitPaths.join("\n")}\n\n${message}`
      : commitPaths.join("\n"),
    shouldCommit ? "Files and commit message" : "Files"
  );

  if (dirtyPaths.length > 0) {
    log.warn(describeDirtyPaths(dirtyPaths));
  }

  const isConfirmed = await confirm({
    message: shouldCommit
      ? "Verify and commit?"
      : "Verify, without committing?",
  });

  if (isCancel(isConfirmed) || !isConfirmed) {
    return cancelRun();
  }

  return reportOutcome({
    count: filePaths.length,
    outcome: applyVerification({
      context: { ...context, displayName: choice.name },
      plan,
    }),
  });
}

/** Report that nothing changed. */
function cancelRun(): ExitCode {
  cancel("Nothing changed.");

  return EXIT_CODES.ok;
}

/**
 * Ask which of the shown records to verify; an already-verified one is listed
 * but can't be picked.
 *
 * @returns the chosen records, or `undefined` when the person cancels.
 */
async function chooseRecords(
  shown: readonly Candidate[]
): Promise<readonly Candidate[] | undefined> {
  /*
   * clack has no option for the legend's text, so list the toggle-all key in
   * the shared array it reads at render time, then take it back out.
   *
   * - Inserted before `Enter: confirm`, which stays last.
   */
  MULTISELECT_INSTRUCTIONS.splice(-1, 0, TOGGLE_ALL_INSTRUCTION);

  try {
    const chosen = await multiselect({
      message: "Which records do you verify?",
      options: shown.map((candidate) => ({
        disabled: !needsSignOff(candidate),
        hint: describeState(candidate),
        label: `${candidate.summary.title ?? "(untitled)"} — ${path.posix.basename(candidate.filePath)}`,
        value: candidate,
      })),
      required: true,
    });

    return isCancel(chosen) ? undefined : chosen;
  } finally {
    MULTISELECT_INSTRUCTIONS.splice(
      MULTISELECT_INSTRUCTIONS.indexOf(TOGGLE_ALL_INSTRUCTION),
      1
    );
  }
}

/**
 * Decide which records to list: the changed ones, or every one.
 *
 * - Asks only when both lists are non-empty and differ; with nothing changed,
 *   every record is shown.
 *
 * @returns the records to list, or `undefined` when the person cancels.
 */
async function chooseScope(params: {
  /** Every record that can be chosen. @example `[]` */
  all: readonly Candidate[];

  /**
   * The records in `all` that changed, which the person may list on their own.
   *
   * @example `[]`
   */
  changed: readonly Candidate[];

  /**
   * Whether a record changed on this branch was skipped as unreadable, which
   * is why none is listed as changed.
   *
   * @example false
   */
  hasSkippedChanges: boolean;
}): Promise<readonly Candidate[] | undefined> {
  const { all, changed, hasSkippedChanges } = params;

  if (changed.length === 0) {
    log.info(
      hasSkippedChanges
        ? "Each changed record was skipped; showing every record."
        : "No records changed on this branch; showing every record."
    );

    return all;
  }

  if (changed.length === all.length) {
    return changed;
  }

  const scope = await select({
    message: "Which records?",
    options: [
      { label: `Changed on this branch (${changed.length})`, value: "changed" },
      { label: `Every record (${all.length})`, value: "all" },
    ],
  });

  if (isCancel(scope)) {
    return undefined;
  }

  return scope === "all" ? all : changed;
}

/**
 * Say why there's nothing to list, given how many records were skipped.
 *
 * - With none skipped, the bundles hold no records at all.
 */
function describeAllSkipped(skippedCount: number): string {
  if (skippedCount === 0) {
    return "No records found.";
  }

  return skippedCount === 1
    ? "The only record was skipped; fix it and run again."
    : `All ${skippedCount} records were skipped; fix them and run again.`;
}

/** Close the prompts with what applying the plan did. */
function reportOutcome(params: {
  /** How many records were edited. @example 2 */
  count: number;

  /**
   * What applying the plan did.
   *
   * @example `{ kind: "committed", hash: "1a2b3c4" }`
   */
  outcome: ApplyOutcome;
}): ExitCode {
  const { count, outcome } = params;

  switch (outcome.kind) {
    case "commitFailed": {
      cancel(outcome.message);

      return EXIT_CODES.failure;
    }

    case "committed": {
      outro(`Verified ${count}, committed ${outcome.hash}.`);

      return EXIT_CODES.ok;
    }

    case "notWritten": {
      cancel(outcome.message);

      return EXIT_CODES.failure;
    }

    case "written": {
      outro(`Verified ${count}; left uncommitted.`);

      return EXIT_CODES.ok;
    }
  }
}

/**
 * Show what changed in each chosen record since the signer's last sign-off,
 * or the whole record when no commit shows that, after what changed in the
 * files it cites.
 *
 * - A diff git can't produce is a warning, not a failure, since the person
 *   can still read the record before confirming.
 */
function showSignOffDiffs(params: {
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** The records the person chose, whose changes are shown. @example `[]` */
  selected: readonly Candidate[];

  /** Who signs, as `<kind>:<name>`. @example "human:jjloneman" */
  verifiedBy: string;
}): void {
  const { repoRoot, selected, verifiedBy } = params;

  for (const { filePath, sourceChanges = [], text } of selected) {
    const diff = readSignOffDiff({ filePath, repoRoot, text, verifiedBy });

    // A record signed off again for a cited file's change has no diff of
    // its own, so what changed under it is shown first.
    for (const change of sourceChanges) {
      log.warn(toTerminalLine(`${filePath}: ${change}`));
    }

    if (!diff.isOk) {
      log.warn(`Can't show what changed: ${diff.reason}`);

      continue;
    }

    const { body, heading } = describeSignOffDiff({
      diff: diff.value,
      filePath,
      verifiedBy,
    });

    log.step(heading);

    if (body !== "") {
      log.message(
        diff.value.kind === "diff" ? styleDiff(body) : body.trimEnd()
      );
    }
  }
}

/**
 * Color a diff's lines by kind, as git does in a terminal.
 *
 * - The header, before the first hunk, is bold, so a removed `---` fence in a
 *   hunk is still read as a removed line.
 */
function styleDiff(text: string): string {
  let isInHunk = false;

  return text
    .trimEnd()
    .split("\n")
    .map((line) => {
      isInHunk ||= line.startsWith("@@");

      if (!isInHunk) {
        return styleText("bold", line);
      }

      const match = HUNK_LINE_COLORS.find(({ prefix }) =>
        line.startsWith(prefix)
      );

      return match === undefined ? line : styleText(match.color, line);
    })
    .join("\n");
}
