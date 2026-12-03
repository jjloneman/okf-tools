/*
 * The reading half of `okf check`: every Markdown file in the bundles that
 * git would track, each changed one also as the branch's merge base holds
 * it, and the history of each path a record's `sources` cite.
 *
 * - The histories are the slow part, so a run that reports on one file,
 *   such as `okf hook`'s, reads only that file's.
 */
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";

import type {
  CheckedBundle,
  CheckedFile,
  CheckSkipped,
  FileChange,
  UnseenCommits,
} from "./check-engine.ts";
import type { CitingFile } from "./check-history.ts";
import type { Outcome } from "./outcome.ts";
import type { BundleContext } from "./run-context.ts";

import { readCheckedFile } from "./check-engine.ts";
import { readSourceHistory } from "./check-history.ts";
import { readTextAt } from "./git-blobs.ts";
import { listBranchCommits } from "./git-history.ts";
import { readWorkingPaths } from "./git-paths.ts";
import { readMergeBase, toPathKey } from "./git.ts";
import { describeError } from "./output.ts";
import { findOwningBundle, matchExcluded } from "./repo-paths.ts";
import { listBundleChanges, readRecordText } from "./repo.ts";
import { readSourcePaths } from "./source-rules.ts";

/** What `readBundles` read, for the rules to judge. */
export type ReadBundles = {
  /**
   * Every bundle, with the Markdown files it holds.
   *
   * @example `[{ bundleDir: "docs", files: [] }]`
   */
  bundles: CheckedBundle[];

  /**
   * The files changed since the base, each as its `toPathKey`.
   *
   * @example `new Set(["docs/a.md"])`
   */
  changedKeys: ReadonlySet<string>;

  /**
   * The records citing a changed file, each as its `toPathKey`; under
   * `onlyPath`, only that file, when it cites one.
   *
   * @example `new Set(["docs/b.md"])`
   */
  citingKeys: ReadonlySet<string>;

  /** Whether there is a base branch to diff against. @example true */
  hasBase: boolean;

  /**
   * The reasons a path's history couldn't be read.
   *
   * @example `["Couldn't read the history of docs/a.md: …"]`
   */
  historyFailures: string[];

  /** The files that couldn't be read, with why. @example `[]` */
  skipped: CheckSkipped[];
};

/**
 * Read every Markdown file in the bundles git would track, grouped by the
 * deepest bundle that holds each, the files that couldn't be read, the files
 * changed since the base branch, and the records citing a file the branch
 * changed.
 *
 * - A changed file is also read as the branch's merge base holds it, or
 *   `HEAD` when there's no base to diff against.
 *
 * - Under `onlyPath`, only that file's cited paths have their history read,
 *   and only it is read as the base holds it, so the source rules, the
 *   records citing a changed file, and the base's text hold for it alone.
 */
export function readBundles(params: {
  /** The repo and bundles to read. @example `buildBundleContext(…)` */
  context: BundleContext;

  /**
   * The one file, from the repo root, whose cited paths' history and base
   * text are read, or `undefined` for every file's.
   *
   * @example "docs/decisions/a.md"
   */
  onlyPath: string | undefined;

  /**
   * Whether to read which commits the branch added, which the draft rule
   * and `--changed`'s citing records need; without it, only uncommitted
   * changes count as the branch's.
   *
   * @example true
   */
  shouldReadBranch: boolean;
}): Outcome<ReadBundles> {
  const { context, onlyPath, shouldReadBranch } = params;
  const { bundleDirs, excludeGlobs, repoRoot } = context;
  const isExcluded = matchExcluded(excludeGlobs);
  const doesExist = (filePath: string): boolean =>
    existsSync(path.join(repoRoot, filePath));
  const files: CheckedFile[] = [];
  const history = new Map<string, readonly FileChange[]>();
  const readChanges = (filePath: string): readonly FileChange[] =>
    history.get(filePath) ?? [];
  const unseen = new Map<string, UnseenCommits>();
  const readUnseenCommits = (filePath: string): undefined | UnseenCommits =>
    unseen.get(filePath);
  const skipped: CheckSkipped[] = [];
  const onlyKey = onlyPath === undefined ? undefined : toPathKey(onlyPath);

  const listed = readWorkingPaths(repoRoot);

  if (!listed.isOk) {
    return listed;
  }

  const changes = listBundleChanges({ bundleDirs, repoRoot });

  if (!changes.isOk) {
    return changes;
  }

  const base = readMergeBase(repoRoot);
  const baseCommit = base?.commit;
  const changedKeys = new Set([...changes.value.paths].map(toPathKey));

  // Read on every check, not only under `--changed`, since the draft rule
  // names the cited sources the branch changed; `okf hook` runs no draft
  // rule, so it skips the walk.
  const branchCommits = new Set(
    shouldReadBranch && base?.isBranchBase === true
      ? listBranchCommits({ base: base.commit, repoRoot })
      : []
  );
  const isOnBranch = ({ commit }: FileChange): boolean =>
    commit === undefined || branchCommits.has(commit.hash);

  for (const filePath of [...listed.value].sort()) {
    const bundleDir = findOwningBundle({ bundleDirs, filePath });

    if (
      bundleDir === undefined ||
      !filePath.endsWith(".md") ||
      path.posix
        .relative(bundleDir, filePath)
        .split("/")
        .some((part) => part.startsWith(".")) ||
      isExcluded(filePath) ||
      !doesExist(filePath) ||
      !isInsideOnDisk({ bundleDir, filePath, repoRoot })
    ) {
      continue;
    }

    const key = toPathKey(filePath);
    const baseText: Outcome<string | undefined> =
      baseCommit === undefined ||
      !changedKeys.has(key) ||
      (onlyKey !== undefined && key !== onlyKey)
        ? { isOk: true, value: undefined }
        : readTextAt({ filePath, ref: baseCommit, repoRoot });

    if (!baseText.isOk) {
      skipped.push({ path: filePath, reason: baseText.reason });

      continue;
    }

    try {
      files.push(
        readCheckedFile({
          baseText: baseText.value,
          bundleDir,
          doesExist,
          filePath,
          isOnBranch,
          readChanges,
          readUnseenCommits,
          text: readRecordText({ filePath, repoRoot }),
        })
      );
    } catch (error) {
      skipped.push({
        path: filePath,
        reason: `${filePath} can't be read: ${describeError(error)}`,
      });
    }
  }

  const cited = files
    .filter(
      ({ filePath }) => onlyKey === undefined || toPathKey(filePath) === onlyKey
    )
    .map((file) => ({ file, paths: readSourcePaths(file) }));
  const historyFailures = readSourceHistory({
    cited,
    hasHead: base !== undefined,
    history,
    repoRoot,
    unseen,
  });

  return {
    isOk: true,
    value: {
      bundles: bundleDirs.map((bundleDir) => ({
        bundleDir,
        files: files.filter((file) => file.bundleDir === bundleDir),
      })),
      changedKeys,
      citingKeys: listCitingKeys(cited),
      hasBase: base?.isBranchBase === true,
      historyFailures,
      skipped,
    },
  };
}

/**
 * Whether a file a path names lies inside its bundle once symlinks are
 * followed, since OKF never follows one out of the bundle (§3.2).
 */
function isInsideOnDisk(params: {
  /** The bundle's folder from the repo root. @example "docs/decisions" */
  bundleDir: string;
  /** The file's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): boolean {
  const { bundleDir, filePath, repoRoot } = params;
  const root = realpathSync(path.join(repoRoot, bundleDir));
  const target = realpathSync(path.join(repoRoot, filePath));
  const relative = path.relative(root, target);

  return relative !== ".." && !relative.startsWith(`..${path.sep}`);
}

/**
 * List the records whose `sources` cite a path changed on the branch, by a
 * commit the base doesn't have or by uncommitted changes, each as its
 * `toPathKey`.
 */
function listCitingKeys(cited: readonly CitingFile[]): Set<string> {
  return new Set(
    cited
      .filter(({ file, paths }) =>
        paths.some((sourcePath) =>
          file.readChanges(sourcePath).some(file.isOnBranch)
        )
      )
      .map(({ file }) => toPathKey(file.filePath))
  );
}
