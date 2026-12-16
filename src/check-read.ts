/*
 * The reading half of `okf check`: every Markdown file in the bundles that
 * git would track, each changed one also as the branch's merge base holds
 * it, and the history of each path a record's `sources` cite.
 *
 * - The histories are the slow part, so a run that reports on one file,
 *   such as `okf hook`'s, reads only that file's.
 */

import type { CheckedBundle } from "./check-engine.ts";
import type { CheckSkipped } from "./check-report.ts";
import type { ContentMoves } from "./content-keys.ts";
import type { Outcome } from "./outcome.ts";
import type { BundleContext } from "./run-context.ts";

import { readBranchMoves } from "./branch-moves.ts";
import {
  type CheckedFile,
  type FileChange,
  readCheckedFile,
  type UnseenCommits,
} from "./check-file.ts";
import { type CitingFile, readSourceHistory } from "./check-history.ts";
import { makeExactProbe } from "./exact-paths.ts";
import { readTextAt } from "./git-blobs.ts";
import { listBranchCommits } from "./git-history.ts";
import { readWorkingPaths } from "./git-paths.ts";
import { readMergeBase, toPathKey } from "./git.ts";
import {
  buildIndexLister,
  type IndexLister,
  listHeldIndexes,
} from "./index-nearest.ts";
import { describeError } from "./output.ts";
import { readSignedBases } from "./record-bases.ts";
import { findOwningBundle, isHeldFile, matchExcluded } from "./repo-paths.ts";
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

  /**
   * Find the index that lists a path, by the rule `okf index` uses.
   *
   * @example `(filePath) => "docs/index.md"`
   */
  findIndex: IndexLister;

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
 *   `HEAD` when there's no base to diff against. When its own copy doesn't
 *   settle whether its sign-off covers its content, `readSignedBases` looks
 *   for the base record the sign-off came from, and skips it when git can't.
 *
 * - Where the files such a record names went on the branch is read by
 *   `readBranchMoves`, unless uncommitted changes don't count, since only
 *   the source rules are run then.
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
   * Whether a cited path's uncommitted changes count for the source rules;
   * without them, each is judged as `HEAD` holds it, though one it changes
   * still counts as changed on the branch.
   *
   * @example true
   */
  shouldCountUncommitted: boolean;

  /**
   * Whether to read which commits the branch added, which the draft rule
   * and `--changed`'s citing records need; without it, only uncommitted
   * changes count as the branch's.
   *
   * @example true
   */
  shouldReadBranch: boolean;
}): Outcome<ReadBundles> {
  const { context, onlyPath, shouldCountUncommitted, shouldReadBranch } =
    params;
  const { bundleDirs, excludeGlobs, repoRoot } = context;
  const isExcluded = matchExcluded(excludeGlobs);
  const doesExist = makeExactProbe(repoRoot);
  const read: CheckedFile[] = [];
  const comparedPaths = new Set<string>();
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

  /*
   * Read on every check, not only under `--changed`, since the draft rule
   * names the cited sources the branch changed; `okf hook` runs no draft
   * rule, so it skips the walk.
   */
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
      !isHeldFile({ bundleDir, filePath, isExcluded, repoRoot })
    ) {
      continue;
    }

    const key = toPathKey(filePath);
    const comparedAt =
      changedKeys.has(key) && (onlyKey === undefined || key === onlyKey)
        ? baseCommit
        : undefined;
    const baseText: Outcome<string | undefined> =
      comparedAt === undefined
        ? { isOk: true, value: undefined }
        : readTextAt({ filePath, ref: comparedAt, repoRoot });

    if (!baseText.isOk) {
      skipped.push({ path: filePath, reason: baseText.reason });

      continue;
    }

    if (comparedAt !== undefined) {
      comparedPaths.add(filePath);
    }

    try {
      read.push(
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

  const signed =
    baseCommit === undefined
      ? { files: read, skipped: [] }
      : readSignedBases({
          baseCommit,
          bundleDirs,
          comparedPaths,
          doesExist,
          files: read,
          repoRoot,
        });
  const branch =
    baseCommit === undefined || !shouldCountUncommitted
      ? { failures: [], moves: new Map<string, ContentMoves>() }
      : readBranchMoves({ baseCommit, files: signed.files, repoRoot });
  const files = signed.files.map((file) => {
    const moves = branch.moves.get(file.filePath);

    return moves === undefined ? file : { ...file, moves };
  });

  skipped.push(...signed.skipped);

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
    shouldCountUncommitted,
    unseen,
  });

  // Read first, since an uncommitted change is the branch's either way.
  const citingKeys = listCitingKeys(cited);

  if (!shouldCountUncommitted) {
    for (const [filePath, changes] of history) {
      history.set(
        filePath,
        changes.filter(({ commit }) => commit !== undefined)
      );
    }
  }

  return {
    isOk: true,
    value: {
      bundles: bundleDirs.map((bundleDir) => ({
        bundleDir,
        files: files.filter((file) => file.bundleDir === bundleDir),
      })),
      changedKeys,
      citingKeys,

      // From what git lists, as `okf index` finds them, so an index that
      // couldn't be read still lists its records.
      findIndex: buildIndexLister({
        bundleDirs,
        excludeGlobs,
        indexPaths: listHeldIndexes({
          bundleDirs,
          excludeGlobs,
          listed: listed.value,
          repoRoot,
        }),
      }),
      hasBase: base?.isBranchBase === true,
      historyFailures: [...branch.failures, ...historyFailures],
      skipped,
    },
  };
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
