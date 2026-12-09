/*
 * `okf new`: writes a new draft record's frontmatter, stamped from the clock,
 * and syncs the index that lists it.
 *
 * - Everything is worked out before anything is written, so a record it
 *   can't list is never left behind.
 *
 * - Under `--dry-run` it prints the record and its index's edit as diffs,
 *   and writes nothing.
 */
import type { ExitCode } from "./exit-codes.ts";
import type { NewOptions } from "./options/new.ts";
import type { Output } from "./output.ts";
import type { RecordEdit } from "./records.ts";
import type { BundleContext } from "./run-context.ts";

import { describeBadActor, isActor } from "./config.ts";
import { EXIT_CODES } from "./exit-codes.ts";
import { scaffoldRecord } from "./frontmatter/scaffold.ts";
import { planIndexWithRecord } from "./index-command.ts";
import { toTerminalLine } from "./output.ts";
import { currentTimestamp } from "./records.ts";
import {
  createRecordFile,
  removeRecordFile,
  resolveNewRecordPath,
  writeRecords,
} from "./repo-write.ts";
import { DRY_RUN_NOTE, printPreviews } from "./text-diff.ts";

/**
 * Run `okf new`: write the record, then its index's new text.
 *
 * - Exits `1`, writing nothing, when `--by` isn't an actor, the path can't
 *   take a new record, or its index can't be synced; a failed index write
 *   removes the record again.
 */
export function runNew(params: {
  /**
   * Where the command runs: the repo root, its bundles, and the output.
   *
   * @example `{ bundleDirs: ["docs/decisions"], cwd, repoRoot, … }`
   */
  context: BundleContext;

  /**
   * The parsed `okf new` arguments.
   *
   * @example `{ by: "claude-code/claude-opus-5-5", recordPath: "a.md", … }`
   */
  options: NewOptions;
}): ExitCode {
  const { context, options } = params;
  const { bundleDirs, cwd, excludeGlobs, output, repoRoot } = context;
  const { by, description, isDryRun, recordPath, tags, title, type } = options;

  if (!isActor(by)) {
    output.error(describeBadActor(by));

    return EXIT_CODES.failure;
  }

  const resolved = resolveNewRecordPath({
    bundleDirs,
    cwd,
    excludeGlobs,
    recordPath,
    repoRoot,
  });

  if (!resolved.isOk) {
    output.error(resolved.reason);

    return EXIT_CODES.failure;
  }

  const filePath = resolved.value;
  const index = planIndexWithRecord({
    context,
    record: { description, path: filePath, tags, title },
  });

  if (!index.isOk) {
    // A reason can quote a record's own text, such as a YAML error.
    output.error(toTerminalLine(`${index.reason} Nothing was written.`));

    return EXIT_CODES.failure;
  }

  const text = scaffoldRecord({
    at: currentTimestamp(),
    by,
    description,
    tags,
    title,
    type,
  });
  const edit = index.value;

  if (isDryRun) {
    previewNew({ edit, filePath, output, text });

    return EXIT_CODES.ok;
  }

  const created = createRecordFile({ filePath, repoRoot, text });

  if (!created.isOk) {
    output.error(created.reason);

    return EXIT_CODES.failure;
  }

  if (edit === undefined) {
    output.info(
      `Wrote ${filePath} as a draft. No index.md its bundle holds, in its folder or above, lists it.`
    );

    return EXIT_CODES.ok;
  }

  if (edit.text === edit.originalText) {
    output.info(
      `Wrote ${filePath} as a draft. ${edit.filePath} already lists it.`
    );

    return EXIT_CODES.ok;
  }

  const written = writeRecords({ edits: [edit], repoRoot });

  if (!written.isOk) {
    const unremoved = removeRecordFile({ filePath, repoRoot });

    output.error(
      unremoved === undefined
        ? `${written.reason}\n${filePath} was removed again.`
        : `${written.reason}\n${filePath} is left behind, since removing it failed: ${unremoved}`
    );

    return EXIT_CODES.failure;
  }

  output.info(
    `Wrote ${filePath} as a draft, and listed it in ${edit.filePath}.`
  );

  return EXIT_CODES.ok;
}

/**
 * Print what `okf new` would write: the record as a new file, then its
 * index's edit when there is one, worded as a real run would say it.
 */
function previewNew(params: {
  /**
   * The index's planned edit, or `undefined` when no index lists the record.
   *
   * @example `{ filePath: "docs/decisions/index.md", originalText, text }`
   */
  edit: RecordEdit | undefined;

  /** The record's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /** Where the lines go. @example `createOutput("okf")` */
  output: Output;

  /** The record's text. @example `"---\ntype: Decision\n---\n"` */
  text: string;
}): void {
  const { edit, filePath, output, text } = params;
  const isListed = edit !== undefined && edit.text !== edit.originalText;

  printPreviews({
    files: [
      { filePath, isNew: true, originalText: "", text },
      ...(isListed ? [edit] : []),
    ],
    say: output.info,
  });

  if (edit === undefined) {
    output.info(
      `Would write ${filePath} as a draft. No index.md its bundle holds, in its folder or above, lists it.`
    );
  } else if (isListed) {
    output.info(
      `Would write ${filePath} as a draft, and list it in ${edit.filePath}.`
    );
  } else {
    output.info(
      `Would write ${filePath} as a draft. ${edit.filePath} already lists it.`
    );
  }

  output.info(DRY_RUN_NOTE);
}
