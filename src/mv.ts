/*
 * `okf mv`: moves a record within its bundle, rewrites every link to it in
 * the bundles and its own links when it changes folders, syncs the indexes
 * that list it, all or nothing, committing nothing; under `--dry-run` it
 * prints the edits as diffs and writes nothing.
 *
 * - Under `--stub` it leaves a deprecated record at the old path, naming the
 *   new one, as OKF v0.3 §5.4 suggests.
 *
 * - It re-stamps nothing: each edit it makes to a record is a link repair,
 *   which OKF v0.3 §5.2 says keeps `generated.at`, and `T006` passes.
 */

import { lstatSync, readFileSync } from "node:fs";
import path from "node:path";

import type { MvOptions } from "./options/mv.ts";
import type { Outcome } from "./outcome.ts";
import type { BundleContext } from "./run-context.ts";

import { makeSameFileProbe } from "./exact-paths.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import { readWorkingPaths } from "./git-paths.ts";
import { findHeldIndexes } from "./index-command.ts";
import { applyEdits } from "./migrate-edits.ts";
import { applyMove } from "./mv-apply.ts";
import { findMoveIndexes, planMoveIndexes } from "./mv-index.ts";
import { planMoveEdits, type PlanMoveParams } from "./mv-plan.ts";
import { type Move, resolveMove } from "./mv-resolve.ts";
import { foldSameFiles } from "./mv-spelling.ts";
import { planStub, toStubRecord } from "./mv-stub.ts";
import { describeError, toTerminalLine } from "./output.ts";
import { currentTimestamp, type RecordEdit } from "./records.ts";
import { findOwningBundle, matchExcluded } from "./repo-paths.ts";
import { readRecordText } from "./repo.ts";
import { DRY_RUN_NOTE, printPreviews } from "./text-diff.ts";

/** What a move comes to before anything is written. */
type MovePlan = {
  /**
   * Each file to write, the moved record at its new path, with its text
   * before and after.
   *
   * @example `[{ filePath: "docs/decisions/b.md", … }]`
   */
  edits: RecordEdit[];

  /**
   * Each link to the record from outside the bundles, as `<file>:<line>`.
   *
   * @example ["README.md:12"]
   */
  outside: string[];

  /**
   * The stub to leave at the old path, or `undefined` without `--stub`.
   *
   * @example `"---\ntype: Decision\nstatus: deprecated\n…"`
   */
  stubText: string | undefined;
};

/**
 * Run `okf mv`: move one record, rewriting the links to it, or write nothing
 * when anything refuses.
 *
 * - Exits `1` when the record or the destination isn't one `okf mv`
 *   takes, a file refuses its rewrite, or the move or a write fails.
 */
export function runMv(params: {
  /**
   * The repo, config, and bundles `okf` resolved.
   *
   * @example `{ bundleDirs: ["docs/decisions"], … }`
   */
  context: BundleContext;

  /**
   * The flags and paths the command was given.
   *
   * @example `{ from: "docs/decisions/a.md", … }`
   */
  options: MvOptions;
}): ExitCode {
  const { context, options } = params;
  const { output } = context;

  const prepared = prepareMove({ context, options });

  if (!prepared.isOk) {
    // A reason can quote a record's own text, such as a YAML error.
    output.error(toTerminalLine(prepared.reason));
    output.error("Nothing was written.");

    return EXIT_CODES.failure;
  }

  const { edits, from, outside, stubText, to } = prepared.value;
  const say = (verbs: {
    /** What happens to the stub. @example "left" */
    leave: string;

    /** What happens to the record. @example "Moved" */
    move: string;
  }): void => {
    output.info(
      stubText === undefined
        ? `${verbs.move} ${from} to ${to}.`
        : `${verbs.move} ${from} to ${to}, and ${verbs.leave} a stub at ${from}.`
    );

    for (const place of outside) {
      output.info(
        stubText === undefined
          ? `${toTerminalLine(place)} links to ${from} from outside the bundles; change it by hand.`
          : `${toTerminalLine(place)} links to ${from}, which the stub keeps working; point it at ${to} when you can.`
      );
    }
  };

  if (options.isDryRun) {
    printPreviews({
      files: [
        ...(stubText === undefined
          ? []
          : [
              { filePath: from, isNew: true, originalText: "", text: stubText },
            ]),
        ...edits,
      ],
      say: output.info,
    });

    say({ leave: "leave", move: "Would move" });
    output.info(DRY_RUN_NOTE);

    return EXIT_CODES.ok;
  }

  const applied = applyMove({
    edits,
    from,
    repoRoot: context.repoRoot,
    stubText,
    to,
  });

  if (!applied.isOk) {
    output.error(applied.reason);

    return EXIT_CODES.failure;
  }

  say({ leave: "left", move: "Moved" });

  for (const { filePath } of edits) {
    output.info(`Rewrote ${filePath}.`);
  }

  return EXIT_CODES.ok;
}

/** Whether a path is a file of its own: there, and not a symlink. */
function isPlainFile(absolutePath: string): boolean {
  try {
    return lstatSync(absolutePath).isFile();
  } catch {
    return false;
  }
}

/**
 * Find each link to the record from a file outside the bundles, or one
 * `okf.exclude` leaves out, as `<file>:<line>`.
 */
function listOutsideLinks(
  params: {
    /**
     * The bundle folder of each excluded path, when it has one.
     *
     * @example `(filePath) => "docs/decisions"`
     */
    bundleOf: (filePath: string) => string | undefined;

    /**
     * The Markdown files to search, from the repo root.
     *
     * @example ["README.md"]
     */
    filePaths: readonly string[];

    /** The repo's root, as an absolute path. @example "/repo" */
    repoRoot: string;
  } & Pick<Move, "from" | "to"> &
    Pick<PlanMoveParams, "isRecordFile">
): string[] {
  const { bundleOf, filePaths, from, isRecordFile, repoRoot, to } = params;

  return filePaths.flatMap((filePath) => {
    const planned = planMoveEdits({
      bundleDir: bundleOf(filePath),
      filePath,
      from,
      isRecordFile,
      shouldKeepRecordLine: false,
      text: readFileSync(path.join(repoRoot, filePath), "utf8"),
      to,
    });

    // Only a path field that names the record refuses, so a file that
    // refuses links to it, at a line the refusal doesn't give.
    return planned.isOk
      ? [...new Set(planned.edits.map(({ line }) => `${filePath}:${line}`))]
      : [filePath];
  });
}

/**
 * Plan the move: each file's rewritten text and each index synced, writing
 * nothing.
 */
function planMove(params: {
  /**
   * The repo, config, and bundles `okf` resolved.
   *
   * @example `{ bundleDirs: ["docs/decisions"], … }`
   */
  context: BundleContext;

  /** The move, resolved. @example `{ from: "docs/decisions/a.md", … }` */
  move: Move;

  /** Whether to leave a stub at the old path. @example true */
  shouldStub: boolean;
}): Outcome<MovePlan> {
  const { context, move, shouldStub } = params;
  const { bundleDirs, excludeGlobs, repoRoot } = context;
  const { bundleDir, from, summary, to } = move;
  const stub = shouldStub
    ? planStub({
        at: currentTimestamp(),
        bundleDir,
        from,
        repoRoot,
        style: context.style,
        summary,
        to,
      })
    : undefined;

  if (stub?.isOk === false) {
    return stub;
  }

  const listed = readWorkingPaths(repoRoot);

  if (!listed.isOk) {
    return listed;
  }

  const isExcluded = matchExcluded(excludeGlobs);

  /*
   * A path git lists may be gone from disk, or a symlink, whose target git
   * doesn't commit; neither is read.
   *
   * - A file git lists in another Unicode form than the disk's is planned
   *   once, the record by the spelling it was resolved to, which git may
   *   not list at all, so it's folded in too.
   */
  const markdown = foldSameFiles({
    filePaths: [
      ...new Set([
        ...listed.value.filter(
          (filePath) =>
            filePath.endsWith(".md") &&
            isPlainFile(path.join(repoRoot, filePath))
        ),
        from,
      ]),
    ],
    preferred: from,
    repoRoot,
  });
  const bundleOf = (filePath: string): string | undefined =>
    findOwningBundle({ bundleDirs, filePath });
  const { findIndex } = findHeldIndexes({ context, listed: listed.value });
  const indexes = findMoveIndexes({ findIndex, from, to });
  const isRecordFile = makeSameFileProbe({ filePath: from, repoRoot });

  // The record is planned even when git ignores it, so its links follow it,
  // and a symlinked index too, so the sync refuses it as `okf index` does.
  const inside = [
    ...new Set([
      ...markdown.filter(
        (filePath) => bundleOf(filePath) !== undefined && !isExcluded(filePath)
      ),
      from,
      ...[indexes.before, indexes.after].filter(
        (indexPath) => indexPath !== undefined
      ),
    ]),
  ];
  const files = new Map<string, Omit<RecordEdit, "filePath">>();

  for (const filePath of inside) {
    const read = readFileText({ filePath, repoRoot });

    if (!read.isOk) {
      return read;
    }

    const text = read.value;
    const planned = planMoveEdits({
      bundleDir: bundleOf(filePath),
      filePath,
      from,
      isRecordFile,
      shouldKeepRecordLine:
        filePath === indexes.before && indexes.before !== indexes.after,
      text,
      to,
    });

    if (!planned.isOk) {
      return planned;
    }

    files.set(filePath, {
      originalText: text,
      text: applyEdits({ edits: planned.edits, text }),
    });
  }

  const synced = planMoveIndexes({
    context,
    findIndex,
    from,
    indexes,
    isRecordFile,
    stub:
      stub === undefined
        ? undefined
        : toStubRecord({ from, title: summary.title }),
    texts: new Map([...files].map(([filePath, { text }]) => [filePath, text])),
    to,
  });

  if (!synced.isOk) {
    return synced;
  }

  const edits: RecordEdit[] = [];

  for (const [filePath, file] of files) {
    const original = file.originalText;
    const text = synced.value.get(filePath) ?? file.text;
    const target = filePath === from ? to : filePath;

    if (text !== original) {
      edits.push({ filePath: target, originalText: original, text });
    }
  }

  const outside = listOutsideLinks({
    bundleOf,
    filePaths: markdown.filter((filePath) => !inside.includes(filePath)),
    from,
    isRecordFile,
    repoRoot,
    to,
  });

  return {
    isOk: true,
    value: {
      edits,
      outside,
      stubText: stub?.text,
    },
  };
}

/** Resolve the move and plan it, or say why it can't be made. */
function prepareMove(params: {
  /**
   * The repo, config, and bundles `okf` resolved.
   *
   * @example `{ bundleDirs: ["docs/decisions"], … }`
   */
  context: BundleContext;

  /**
   * The flags and paths the command was given.
   *
   * @example `{ from: "a.md", … }`
   */
  options: MvOptions;
}): Outcome<Move & MovePlan> {
  const { context, options } = params;
  const move = resolveMove({ context, options });

  if (!move.isOk) {
    return move;
  }

  const plan = planMove({
    context,
    move: move.value,
    shouldStub: options.shouldStub,
  });

  return plan.isOk
    ? { isOk: true, value: { ...move.value, ...plan.value } }
    : plan;
}

/** Read a file's text, or say why it can't be read, naming the file. */
function readFileText(params: {
  /** The file's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<string> {
  const { filePath, repoRoot } = params;

  try {
    return { isOk: true, value: readRecordText({ filePath, repoRoot }) };
  } catch (error) {
    return {
      isOk: false,
      reason: `${filePath} can't be read: ${describeError(error)}`,
    };
  }
}
