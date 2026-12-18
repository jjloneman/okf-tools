/*
 * `okf touch`: re-stamps records' `generated` from the clock after an edit,
 * all or nothing, taking out any reason an earlier re-stamp wrote, and
 * commits nothing; under `--dry-run` it prints the edits as diffs and
 * writes nothing.
 */

import { DateTime } from "luxon";

import type { Timestamp } from "./frontmatter/types.ts";
import type { TouchOptions } from "./options/touch.ts";
import type { RecordEdit } from "./records.ts";
import type { BundleContext } from "./run-context.ts";

import { describeBadActor, isActor } from "./actor.ts";
import { toEditTimestamp } from "./edit-stamp.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import { touchRecord } from "./frontmatter/touch.ts";
import { NO_SIGNER } from "./index-command.ts";
import { toTerminalLine } from "./output.ts";
import { resolveRecordPaths } from "./repo-paths.ts";
import { writeRecords } from "./repo-write.ts";
import { loadCandidate } from "./repo.ts";
import { DRY_RUN_NOTE, printPreviews } from "./text-diff.ts";

/** A record's re-stamp, and the time it writes. */
type StampedEdit = {
  /** The time written as `generated.at`. @example "2026-12-15T06:00:00Z" */
  at: Timestamp;
} & RecordEdit;

/**
 * Run `okf touch`: re-stamp each named record, or write none when any
 * refuses.
 *
 * - Exits `1` when `--by` isn't an actor, a path isn't a record in the
 *   bundles, a record refuses, or a write fails.
 */
export function runTouch(params: {
  /**
   * The repo, config, and bundles `okf` resolved.
   *
   * @example `{ bundleDirs: ["docs/decisions"], … }`
   */
  context: BundleContext;

  /**
   * The flags and record paths the command was given.
   *
   * @example `{ by: "claude-code/claude-opus-5-5", … }`
   */
  options: TouchOptions;
}): ExitCode {
  const { context, options } = params;
  const { bundleDirs, cwd, excludeGlobs, output, repoRoot } = context;
  const { by, isDryRun, recordPaths, shouldDraft } = options;

  if (!isActor(by)) {
    output.error(describeBadActor(by));

    return EXIT_CODES.failure;
  }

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

  const now = DateTime.utc();
  const edits: StampedEdit[] = [];
  const failures: string[] = [];

  for (const filePath of resolved.value) {
    const loaded = loadCandidate({
      filePath,
      isReadOnly: true,
      repoRoot,
      verifiedBy: NO_SIGNER,
    });

    if (loaded.kind !== "record") {
      failures.push(loaded.reason);
      continue;
    }

    const { summary, text } = loaded.candidate;
    const { verifications = [] } = summary;
    const at = toEditTimestamp({ now, verifications });
    const touched = touchRecord({
      at,
      by,
      reason: undefined,
      shouldDraft,
      style: context.style,
      text,
    });

    if (touched.isOk) {
      edits.push({ at, filePath, originalText: text, text: touched.text });
    } else {
      failures.push(`${filePath}: ${touched.reason}`);
    }
  }

  if (failures.length > 0) {
    // A reason can quote a record's own text, such as a YAML error.
    for (const failure of failures) {
      output.error(toTerminalLine(failure));
    }

    output.error("Nothing was written.");

    return EXIT_CODES.failure;
  }

  if (isDryRun) {
    printPreviews({ files: edits, say: output.info });

    for (const { at, filePath } of edits) {
      output.info(`Would re-stamp ${filePath} at ${at}.`);
    }

    output.info(DRY_RUN_NOTE);

    return EXIT_CODES.ok;
  }

  const written = writeRecords({ edits, repoRoot });

  if (!written.isOk) {
    output.error(written.reason);

    return EXIT_CODES.failure;
  }

  for (const { at, filePath } of edits) {
    output.info(`Re-stamped ${filePath} at ${at}.`);
  }

  return EXIT_CODES.ok;
}
