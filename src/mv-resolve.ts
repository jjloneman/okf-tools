/*
 * Resolves what `okf mv` was asked to move and where, in the same bundle,
 * refusing a move it doesn't make, before anything is planned.
 */

import path from "node:path";

import type { MvOptions } from "./options/mv.ts";
import type { Outcome } from "./outcome.ts";
import type { Candidate } from "./records.ts";
import type { BundleContext } from "./run-context.ts";

import { makeSameFileProbe } from "./exact-paths.ts";
import { toPathKey } from "./git.ts";
import { NO_SIGNER } from "./index-command.ts";
import { compareVersions, readDeclaredVersion } from "./migrate-index.ts";
import { spellNewPath } from "./mv-spelling.ts";
import {
  findOwningBundle,
  isDirectory,
  resolveRecordPaths,
  toRepoPath,
} from "./repo-paths.ts";
import { resolveNewRecordPath } from "./repo-write.ts";
import { loadCandidate, readRecordText } from "./repo.ts";

/** A move, resolved: the record's path before and after, and its bundle. */
export type Move = {
  /** The bundle the record stays in. @example "docs/decisions" */
  bundleDir: string;

  /** The record's path before the move. @example "docs/decisions/a.md" */
  from: string;

  /** The record's fields. @example `{ title: "A", type: "Decision", … }` */
  summary: Candidate["summary"];

  /** Its path after the move. @example "docs/decisions/sub/a.md" */
  to: string;
};

/** The first OKF version that reads a bare path only from its own folder. */
const RELATIVE_PATHS_VERSION = "0.3";

/**
 * Resolve the record and where it goes, refusing a move `okf mv` doesn't
 * make.
 */
export function resolveMove(params: {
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
    ? {
        isOk: true,
        value: { bundleDir, from, summary: loaded.candidate.summary, to },
      }
    : { isOk: false, reason: problem };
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
