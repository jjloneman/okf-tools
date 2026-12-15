/*
 * `okf mv`: moves a record within its bundle, rewrites every link to it in
 * the bundles and its own links when it changes folders, syncs the indexes
 * that list it, all or nothing, committing nothing; under `--dry-run` it
 * prints the edits as diffs and writes nothing.
 *
 * - It re-stamps nothing: each edit it makes to a record is a link repair,
 *   which OKF v0.3 §5.2 says keeps `generated.at`, and `T006` passes.
 */

import { lstatSync, readFileSync, renameSync } from "node:fs";
import path from "node:path";

import type { MvOptions } from "./options/mv.ts";
import type { Outcome } from "./outcome.ts";
import type { RecordEdit } from "./records.ts";
import type { BundleContext } from "./run-context.ts";

import { makeSameFileProbe } from "./exact-paths.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import { listIndexPaths, readWorkingPaths } from "./git-paths.ts";
import { describeGitFailure, runGit, toPathKey } from "./git.ts";
import { findHeldIndexes, NO_SIGNER } from "./index-command.ts";
import { applyEdits } from "./migrate-edits.ts";
import { compareVersions, readDeclaredVersion } from "./migrate-index.ts";
import { findMoveIndexes, planMoveIndexes } from "./mv-index.ts";
import { planMoveEdits, type PlanMoveParams } from "./mv-plan.ts";
import { foldSameFiles, spellNewPath } from "./mv-spelling.ts";
import { describeError, toTerminalLine } from "./output.ts";
import {
  findOwningBundle,
  isDirectory,
  matchExcluded,
  resolveRecordPaths,
  toRepoPath,
} from "./repo-paths.ts";
import { resolveNewRecordPath, writeRecords } from "./repo-write.ts";
import { loadCandidate, readRecordText } from "./repo.ts";
import { DRY_RUN_NOTE, printPreviews } from "./text-diff.ts";

/** A move, resolved: the record's path before and after, and its bundle. */
type Move = {
  /** The bundle the record stays in. @example "docs/decisions" */
  bundleDir: string;

  /** The record's path before the move. @example "docs/decisions/a.md" */
  from: string;

  /** Its path after the move. @example "docs/decisions/sub/a.md" */
  to: string;
};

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
};

/** The first OKF version that reads a bare path only from its own folder. */
const RELATIVE_PATHS_VERSION = "0.3";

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

  const { edits, from, outside, to } = prepared.value;
  const say = (verb: string): void => {
    output.info(`${verb} ${from} to ${to}.`);

    for (const place of outside) {
      output.info(
        `${toTerminalLine(place)} links to ${from} from outside the bundles; change it by hand.`
      );
    }
  };

  if (options.isDryRun) {
    printPreviews({ files: edits, say: output.info });
    say("Would move");
    output.info(DRY_RUN_NOTE);

    return EXIT_CODES.ok;
  }

  const applied = applyMove({ edits, from, repoRoot: context.repoRoot, to });

  if (!applied.isOk) {
    output.error(applied.reason);

    return EXIT_CODES.failure;
  }

  say("Moved");

  for (const { filePath } of edits) {
    output.info(`Rewrote ${filePath}.`);
  }

  return EXIT_CODES.ok;
}

/**
 * Move the record, with `git mv` when git tracks it, then write every file,
 * moving the record back when a write fails.
 */
function applyMove(
  params: {
    /**
     * Each file to write.
     *
     * @example `[{ filePath: "docs/decisions/b.md", … }]`
     */
    edits: readonly RecordEdit[];

    /** The repo's root, as an absolute path. @example "/repo" */
    repoRoot: string;
  } & Pick<Move, "from" | "to">
): Outcome<undefined> {
  const { edits, from, repoRoot, to } = params;
  const isTracked = listIndexPaths(repoRoot).includes(from);
  const moveFile = (source: string, target: string): Outcome<undefined> => {
    try {
      if (isTracked) {
        runGit({ args: ["mv", "--", source, target], repoRoot });
      } else {
        renameSync(path.join(repoRoot, source), path.join(repoRoot, target));
      }

      return { isOk: true, value: undefined };
    } catch (error) {
      return {
        isOk: false,
        reason: `Couldn't move ${source} to ${target}: ${isTracked ? describeGitFailure(error) : describeError(error)}`,
      };
    }
  };

  const moved = moveFile(from, to);

  if (!moved.isOk) {
    return { isOk: false, reason: `${moved.reason}\nNothing was written.` };
  }

  const written = writeRecords({ edits, repoRoot });

  if (written.isOk) {
    return written;
  }

  const back = moveFile(to, from);

  return {
    isOk: false,
    reason: back.isOk
      ? `${written.reason}\nThe record is back at ${from}.`
      : `${written.reason}\n${back.reason}; it's left at ${to}.`,
  };
}

/**
 * Find the bundle's declared OKF version problem: `okf mv` reads a bare path
 * only from its own file's folder, as v0.3 does, so an older bundle is
 * refused.
 */
function findVersionProblem(params: {
  /** The bundle folder, from the repo root. @example "docs/decisions" */
  bundleDir: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string | undefined {
  const { bundleDir, repoRoot } = params;
  const indexPath = path.posix.join(bundleDir, "index.md");
  let declared: string | undefined;

  try {
    const read = readDeclaredVersion(
      readRecordText({ filePath: indexPath, repoRoot })
    );

    declared = read.isOk ? read.value : undefined;
  } catch {
    declared = undefined;
  }

  const order =
    declared === undefined
      ? undefined
      : compareVersions({ left: declared, right: RELATIVE_PATHS_VERSION });

  return order !== undefined && order >= 0
    ? undefined
    : `${bundleDir} isn't declared okf_version ${RELATIVE_PATHS_VERSION} or later, so a bare link in it may name a file from the bundle root; run okf migrate first.`;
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
}): Outcome<MovePlan> {
  const { context, move } = params;
  const { bundleDirs, excludeGlobs, repoRoot } = context;
  const { from, to } = move;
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

  const plan = planMove({ context, move: move.value });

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

/**
 * Resolve the record and where it goes, refusing a move `okf mv` doesn't
 * make.
 */
function resolveMove(params: {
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
}): Outcome<Move> {
  const { context, options } = params;
  const { bundleDirs, cwd, excludeGlobs, repoRoot } = context;
  const resolved = resolveRecordPaths({
    bundleDirs,
    cwd,
    excludeGlobs,
    recordPaths: [options.from],
    repoRoot,
  });

  if (!resolved.isOk) {
    return resolved;
  }

  // One path in gives one path out.
  const [from = ""] = resolved.value;
  const loaded = loadCandidate({
    filePath: from,
    isReadOnly: true,
    repoRoot,
    verifiedBy: NO_SIGNER,
  });

  if (loaded.kind !== "record") {
    return { isOk: false, reason: loaded.reason };
  }

  // A folder keeps the record's file name, as `mv` does. Where git lists
  // names composed, the new path is spelled so, and each link to it too.
  const typedPath = isDirectory(path.resolve(cwd, options.to))
    ? path.join(options.to, path.posix.basename(from))
    : options.to;
  const recordPath = spellNewPath({ cwd, repoRoot, typedPath });
  const typedTo = toRepoPath({
    absolutePath: path.resolve(cwd, recordPath),
    repoRoot,
  });

  // The record itself, in either Unicode form where the disk finds both as
  // its file, is already there; another case is a rename only in case.
  if (
    typedTo !== undefined &&
    toPathKey(typedTo) === toPathKey(from) &&
    makeSameFileProbe({ filePath: from, repoRoot })(typedTo)
  ) {
    return { isOk: false, reason: `${from} is already there.` };
  }

  if (
    typedTo !== undefined &&
    toPathKey(typedTo) !== toPathKey(from) &&
    toPathKey(typedTo).toLowerCase() === toPathKey(from).toLowerCase()
  ) {
    return {
      isOk: false,
      reason: `${options.to} differs from ${from} only in case; rename it with git mv by hand.`,
    };
  }

  const target = resolveNewRecordPath({
    bundleDirs,
    cwd,
    excludeGlobs,
    recordPath,
    repoRoot,
  });

  if (!target.isOk) {
    return target;
  }

  const to = target.value;
  const bundleDir = bundleDirs.find(
    (candidate) =>
      findOwningBundle({ bundleDirs, filePath: from }) === candidate &&
      findOwningBundle({ bundleDirs, filePath: to }) === candidate
  );

  if (bundleDir === undefined) {
    return {
      isOk: false,
      reason: `${options.to} isn't in the bundle ${from} is in; okf mv moves a record only within its bundle.`,
    };
  }

  const problem = findVersionProblem({ bundleDir, repoRoot });

  return problem === undefined
    ? { isOk: true, value: { bundleDir, from, to } }
    : { isOk: false, reason: problem };
}
