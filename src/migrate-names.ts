/*
 * `okf migrate-names`: moves each signer's name out of their actor, from
 * `by: "<scheme>:<id> (<name>)"` to `by: "<scheme>:<id>"` beside
 * `x-okf-display-name`, in every record of every bundle, and into
 * `displayNames` in the okf config.
 *
 * - A dry run by default: it prints each change as a diff and writes
 *   nothing; `--write` writes the config and the records in one go, all or
 *   nothing, and commits nothing.
 *
 * - `okf check` and `okf diff` read the old form as its plain actor where
 *   they pair a sign-off across two copies, so the move signs off and
 *   re-stamps nothing (see `named-actor.ts`).
 */

import type { BundleContext } from "./run-context.ts";

import { readHeldConfig } from "./config-command.ts";
import { writeHeldSettings } from "./config-write.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import { NO_SIGNER } from "./index-command.ts";
import { type FileChange, planMove } from "./migrate-names-plan.ts";
import { scanRecord } from "./migrate-names-records.ts";
import { toTerminalLine } from "./output.ts";
import { writeRecords } from "./repo-write.ts";
import { loadCandidates } from "./repo.ts";
import { formatDiff } from "./text-diff.ts";

/** What the output says after any change, about what the move can't see. */
const OPEN_WORK =
  "Run it when no open pull request changes a record and no record is ticked on the dashboard: a branch that edits a record and merges after the move sets that record back to draft, and a tick signs a record only as it was ticked.";

/**
 * What the output says when `signers` changes, since a sign-off from GitHub
 * reads it from the default branch.
 */
const SIGNERS_NOTE =
  "A sign-off from GitHub reads signers from the default branch, so it uses the old actors until this change merges.";

/**
 * Run `okf migrate-names` over every bundle: print the move as diffs, or
 * write it under `--write`.
 *
 * - Exits `1` when the config or a record can't be read, or anything is
 *   left for the signer; otherwise `0`, a dry run that plans changes
 *   included.
 */
export function runMigrateNames(params: {
  /**
   * Where the command runs: the repo root, its bundles, and the output.
   *
   * @example `{ bundleDirs: ["docs/decisions"], cwd, repoRoot, … }`
   */
  context: BundleContext;

  /** Whether to apply the changes, from `--write`. @example false */
  shouldWrite: boolean;
}): ExitCode {
  const { context, shouldWrite } = params;
  const { bundleDirs, excludeGlobs, output, repoRoot } = context;
  const held = readHeldConfig(repoRoot);

  if (!held.isOk) {
    output.error(held.reason);

    return EXIT_CODES.failure;
  }

  const loaded = loadCandidates({
    bundleDirs,
    excludeGlobs,
    isReadOnly: true,
    repoRoot,
    verifiedBy: NO_SIGNER,
  });

  if (!loaded.isOk) {
    output.error(loaded.reason);

    return EXIT_CODES.failure;
  }

  const { candidates, skipped } = loaded.value;

  if (skipped.length > 0) {
    for (const { reason } of skipped) {
      // A reason names its file, and may quote the file's own text.
      output.error(toTerminalLine(`Blocked: ${reason}`));
    }

    output.error(
      "No names were moved, since a record that can't be read could hold one."
    );

    return EXIT_CODES.failure;
  }

  const { block, source, text } = held.value;
  const plan = planMove({
    block,
    configSource: source,
    scans: candidates.map((candidate) => scanRecord(candidate)),
  });
  const configText = writeHeldSettings({
    changes: plan.configChanges,
    current: block,
    source,
    text,
  });
  const changes: FileChange[] = [
    ...(configText === undefined
      ? []
      : [{ filePath: source, originalText: text, text: configText }]),
    ...plan.files,
  ];
  const exitCode = plan.left.length === 0 ? EXIT_CODES.ok : EXIT_CODES.failure;

  for (const line of plan.left) {
    output.error(toTerminalLine(`Left: ${line}`));
  }

  if (changes.length === 0) {
    output.info(
      "Nothing to move: no verified event or setting writes a name after its actor."
    );

    return exitCode;
  }

  const configPart = configText === undefined ? "" : ` and ${source}`;

  // A change can be to the config alone, such as verifiedBy, with no record.
  const moved =
    plan.files.length === 0
      ? `the names in ${source}`
      : `${plan.movedCount} name${plan.movedCount === 1 ? "" : "s"} in ${plan.files.length} record${plan.files.length === 1 ? "" : "s"}, changing those records${configPart}`;

  if (!shouldWrite) {
    for (const change of changes) {
      // A line can quote anything a file holds, escape sequences included.
      output.data(
        formatDiff({
          after: change.text,
          before: change.originalText,
          filePath: change.filePath,
        })
          .split("\n")
          .map((line) => toTerminalLine(line))
          .join("\n")
      );
    }

    output.info(
      `Would move ${moved}; run okf migrate-names --write to apply it.`
    );
  } else {
    const written = writeRecords({ edits: changes, repoRoot });

    if (!written.isOk) {
      output.error(written.reason);

      return EXIT_CODES.failure;
    }

    output.info(`Moved ${moved}; nothing is committed.`);
  }

  output.info(OPEN_WORK);

  if (plan.shouldNoteSigners) {
    output.info(SIGNERS_NOTE);
  }

  return exitCode;
}
