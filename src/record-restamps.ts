/*
 * Which of some commits re-stamped or signed off a record, by its frontmatter
 * at each commit and its parents, for `restamp-commits.ts` and
 * `moved-stamps.ts`.
 */

import type { StampCommit } from "./check-file.ts";
import type { Outcome } from "./outcome.ts";
import type { LineageCommit } from "./record-lineage.ts";

import { describeGitFailure, runGit } from "./git.ts";
import { readStamp, type RecordStamp } from "./source-rules.ts";

/** A commit that re-stamped or signed off a record, with what it followed. */
export type Restamp = {
  /** The commit. @example `{ hash: "1a2b3c4d…", path: "kb/a.md", … }` */
  commit: StampCommit;

  /**
   * The record's text in each parent, by `readParentTexts`.
   *
   * @example `["---\ngenerated: …\n---\n"]`
   */
  parentTexts: readonly (string | undefined)[];

  /** The commit's stamp. @example `{ generated: "…", signOffs }` */
  stamp: RecordStamp;
};

/**
 * Say whether a version of a record re-stamped or signed it off: its
 * `generated` and `verified` can be read, and it holds a `generated`, or a
 * sign-off, that no version it follows held, each of which can be read too.
 *
 * - A sign-off is a `by` and `at` pair, so a renewed one counts, and one
 *   only taken out, as `okf verify --revoke` does, doesn't, since no one
 *   read the record against its sources to take it out.
 *
 * - One that only some of the versions it follows held can't be told, since
 *   another may have held it at a path that isn't known; `readParentTexts`
 *   leaves out a side that never had it.
 */
export function isRestamp(params: {
  /**
   * The text of each version it follows, a commit's parents or the working
   * tree's `HEAD`, or `undefined` for one that didn't hold the record.
   *
   * @example `["---\ngenerated: …\n---\n"]`
   */
  parentTexts: readonly (string | undefined)[];

  /** Its stamp, by `readStamp`. @example `{ generated: "…", signOffs }` */
  stamp: RecordStamp | undefined;
}): boolean {
  const { parentTexts, stamp } = params;
  const held = parentTexts.filter((text) => text !== undefined);
  const before = held.map(readStamp).filter((each) => each !== undefined);

  return (
    stamp !== undefined &&
    before.length === held.length &&
    (held.length === 0 || held.length === parentTexts.length) &&
    (before.every(({ generated }) => generated !== stamp.generated) ||
      [...stamp.signOffs].some((signOff) =>
        before.every(({ signOffs }) => !signOffs.has(signOff))
      ))
  );
}

/**
 * List the paths to look for a record at in a commit's parents: where the
 * commit moved it from, or its own path, and, for a merge, every other path
 * the record had, since a side may have moved it.
 */
export function listParentPaths(params: {
  /** The commit. @example `{ hash: "1a2b…", parentPath: "kb/a.md", … }` */
  commit: LineageCommit;

  /** Every path the record is known by. @example `["kb/a.md"]` */
  paths: readonly string[];
}): string[] {
  const { commit, paths } = params;

  return commit.parents.length < 2
    ? [commit.parentPath]
    : [...new Set([commit.parentPath, ...paths])];
}

/**
 * Read which of some commits re-stamped or signed off a record, in the order
 * given, or why git couldn't say.
 */
export function readRestamps(params: {
  /** The commits to judge. @example `[commit]` */
  commits: readonly LineageCommit[];

  /** Every path the record is known by. @example `["kb/a.md"]` */
  paths: readonly string[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /**
   * The text of each file read, by `<commit>:<path>`.
   *
   * @example `new Map([["1a2b…:kb/a.md", "---\n…"]])`
   */
  texts: ReadonlyMap<string, string | undefined>;
}): Outcome<readonly Restamp[]> {
  const { commits, paths, repoRoot, texts } = params;
  const restamps: Restamp[] = [];

  for (const commit of commits) {
    const { hash, path, shortHash } = commit;
    const stamp = readStamp(texts.get(`${hash}:${path}`));
    const parentTexts = readParentTexts({
      commit,
      paths,
      repoRoot,
      stamp,
      texts,
    });

    if (!parentTexts.isOk) {
      return parentTexts;
    }

    if (
      stamp !== undefined &&
      isRestamp({ parentTexts: parentTexts.value, stamp })
    ) {
      restamps.push({
        commit: { hash, path, shortHash },
        parentTexts: parentTexts.value,
        stamp,
      });
    }
  }

  return { isOk: true, value: restamps };
}

/**
 * Say whether a commit's history ever changed one of some paths, in one
 * `git rev-list` that stops at the first it finds.
 *
 * - The whole history is read, since git would otherwise leave out a side
 *   that added a file and deleted it again.
 */
function didEverHold(params: {
  /** The commit, as a full hash. @example "1a2b3c4d…" */
  parent: string;

  /** The paths, from the repo root. @example `["kb/a.md"]` */
  paths: readonly string[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): boolean {
  const { parent, paths, repoRoot } = params;
  const output = runGit({
    args: [
      "rev-list",
      "--full-history",
      "--max-count=1",
      parent,
      "--",
      ...paths,
    ],
    repoRoot,
  });

  return output !== "";
}

/**
 * Read a record's text in each parent of a commit, or `undefined` for one
 * that doesn't hold it at a path it's known by.
 *
 * - A merge that brought the record to a side that never had it follows only
 *   the sides that did, so a stamp it wrote counts. Git is asked only when
 *   the merge's stamp is new to those, which a plain merge's never is.
 *
 * @returns the texts, or why git couldn't read a side's history.
 */
function readParentTexts(params: {
  /** The commit. @example `{ hash: "1a2b…", parents: ["5e6f…"], … }` */
  commit: LineageCommit;

  /** Every path the record is known by. @example `["kb/a.md"]` */
  paths: readonly string[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /** The commit's stamp. @example `{ generated: "…", signOffs }` */
  stamp: RecordStamp | undefined;

  /**
   * The text of each file read, by `<commit>:<path>`.
   *
   * @example `new Map([["1a2b…:kb/a.md", "---\n…"]])`
   */
  texts: ReadonlyMap<string, string | undefined>;
}): Outcome<readonly (string | undefined)[]> {
  const { commit, repoRoot, stamp, texts } = params;
  const paths = listParentPaths({ commit, paths: params.paths });
  const sides = commit.parents.map((parent) => ({
    parent,
    text: paths
      .map((filePath) => texts.get(`${parent}:${filePath}`))
      .find((text) => text !== undefined),
  }));
  const value = sides.map(({ text }) => text);
  const held = value.filter((text) => text !== undefined);

  if (
    held.length === 0 ||
    held.length === value.length ||
    !isRestamp({ parentTexts: held, stamp })
  ) {
    return { isOk: true, value };
  }

  try {
    return {
      isOk: true,
      value: sides
        .filter(
          ({ parent, text }) =>
            text !== undefined || didEverHold({ parent, paths, repoRoot })
        )
        .map(({ text }) => text),
    };
  } catch (error) {
    return { isOk: false, reason: describeGitFailure(error) };
  }
}
