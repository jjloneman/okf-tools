/*
 * `okf status`'s run: load the records read-only, read which cited files
 * changed under them, then print the report `status.ts` builds.
 */

import type { StatusOptions } from "./options/status.ts";
import type { Outcome } from "./outcome.ts";
import type { RunContext } from "./run-context.ts";

import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import { toTerminalLine } from "./output.ts";
import { orderRecordPaths, resolveRecordPaths } from "./repo-paths.ts";
import { loadCandidate, loadCandidates, type LoadedRecords } from "./repo.ts";
import { readRenewals } from "./status-renewal.ts";
import { buildStatusReport, formatStatusText } from "./status.ts";

/**
 * Run `okf status`: load the records, read which cited files changed under
 * them, then print the report.
 *
 * - A named path that isn't a record in the bundles fails the run, as a
 *   usage error; anything it finds in the records doesn't.
 *
 * - Why a record couldn't be judged for `renew` goes to stderr in either
 *   format, and in the JSON too.
 */
export function runStatus(params: {
  /**
   * The repo, bundles, and actor the run works with.
   *
   * @example `{ bundleDirs: ["docs/decisions"], … }`
   */
  context: RunContext;

  /** The parsed `okf status` flags. @example `{ format: "text", … }` */
  options: StatusOptions;
}): ExitCode {
  const { context, options } = params;
  const { displayName, output, verifiedBy } = context;
  const loaded = loadStatusRecords({
    context,
    recordPaths: options.recordPaths,
  });

  if (!loaded.isOk) {
    output.error(loaded.reason);

    return EXIT_CODES.failure;
  }

  const { candidates } = loaded.value;
  const [only, ...others] = candidates;
  const renewals = readRenewals({
    candidates,
    context,

    // One named record needs only its own cited files' history read.
    onlyPath:
      options.recordPaths.length > 0 &&
      only !== undefined &&
      others.length === 0
        ? only.filePath
        : undefined,
  });

  for (const failure of renewals.failures) {
    output.error(toTerminalLine(failure));
  }

  const report = buildStatusReport({
    displayName,
    filters: options.filters,
    loaded: loaded.value,
    renewals,
    verifiedBy,
  });

  if (options.format === "json") {
    output.data(JSON.stringify(report, undefined, 2));
  } else {
    output.info(
      formatStatusText({ hasFilters: options.filters.length > 0, report })
    );
  }

  return EXIT_CODES.ok;
}

/**
 * Load the records to report: every record in the bundles, or only the ones
 * named, each read only, so a layout the edits refuse is still reported.
 *
 * - Named records are listed in the bundles' order, as a scan lists them,
 *   not the order they were named in.
 *
 * - A named file with no frontmatter block is reported as skipped, since it
 *   was asked for.
 */
function loadStatusRecords(params: {
  /**
   * The repo, bundles, and actor the run works with.
   *
   * @example `{ bundleDirs: ["docs/decisions"], … }`
   */
  context: RunContext;

  /**
   * The record paths named, or none to scan the bundles.
   *
   * @example ["docs/a.md"]
   */
  recordPaths: readonly string[];
}): Outcome<LoadedRecords> {
  const { context, recordPaths } = params;
  const { bundleDirs, cwd, excludeGlobs, repoRoot, verifiedBy } = context;

  if (recordPaths.length === 0) {
    return loadCandidates({
      bundleDirs,
      excludeGlobs,
      isReadOnly: true,
      repoRoot,
      verifiedBy,
    });
  }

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

  const loaded: LoadedRecords = { candidates: [], skipped: [] };
  const filePaths = orderRecordPaths({ bundleDirs, filePaths: resolved.value });

  for (const filePath of filePaths) {
    const record = loadCandidate({
      filePath,
      isReadOnly: true,
      repoRoot,
      verifiedBy,
    });

    if (record.kind === "record") {
      loaded.candidates.push(record.candidate);
    } else {
      loaded.skipped.push({ filePath, reason: record.reason });
    }
  }

  return { isOk: true, value: loaded };
}
