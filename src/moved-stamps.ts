/*
 * The re-stamps and sign-offs of a record that another side of a merge wrote
 * at a path the record was moved from, for `restamp-commits.ts`.
 *
 * - A record's own history is followed through the commit that moved it, so
 *   when one branch moves the record and another stamps it where it was, that
 *   stamp is merged in without the commit that wrote it.
 *
 * - Only a stamp `HEAD` holds and no commit in the record's own history wrote
 *   is looked for, so nothing more is read for any other record, and a stamp
 *   the merge didn't keep is never counted.
 *
 * - `okf diff` doesn't read these, since it shows what changed along the
 *   record's own history.
 */

import type { Outcome } from "./outcome.ts";
import type { LineageCommit } from "./record-lineage.ts";

import { readTextsAt } from "./git-blobs.ts";
import { listUnreachedCommits, listUnseenFileCommits } from "./git-history.ts";
import { describeGitFailure, runGit } from "./git.ts";
import {
  listParentPaths,
  readRestamps,
  type Restamp,
} from "./record-restamps.ts";
import { readStamp, type RecordStamp } from "./source-rules.ts";

/** The parts of `HEAD`'s stamp no commit in a record's own history wrote. */
type MissingStamp = {
  /** Its `generated`, when none wrote it. @example undefined */
  generated: string | undefined;

  /** Each sign-off none wrote. @example `['["human:a","2026-…"]']` */
  signOffs: readonly string[];
};

/**
 * Add, to a record's re-stamps and sign-offs, each that another side of a
 * merge wrote at a path the record was moved from, and that `HEAD` holds.
 *
 * - For a record with one to look for, each move adds one `git log` and one
 *   `git cat-file --batch`, each stamp found one `git rev-list`, and all of
 *   them one more to sort them.
 *
 * @returns them all, newest first, or why git couldn't say.
 */
export function addMovedStamps(params: {
  /** `HEAD`'s stamp. @example `{ generated: "…", signOffs }` */
  atHead: RecordStamp | undefined;

  /** Every commit in the record's own history. @example `[commit]` */
  own: readonly LineageCommit[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /**
   * The re-stamps and sign-offs in its own history, newest first.
   *
   * @example `[{ commit, parentTexts: [], stamp }]`
   */
  restamps: readonly Restamp[];
}): Outcome<readonly Restamp[]> {
  const { atHead, own, repoRoot, restamps } = params;
  const missing = findMissingStamp({ atHead, restamps });
  const found = new Map<string, Restamp>();

  if (missing === undefined) {
    return { isOk: true, value: restamps };
  }

  for (const move of own.filter(
    ({ parentPath, path }) => parentPath !== path
  )) {
    const stamps = listStampsBeside({ missing, move, own, repoRoot });

    if (!stamps.isOk) {
      return stamps;
    }

    for (const stamp of stamps.value) {
      found.set(stamp.commit.hash, stamp);
    }
  }

  return found.size === 0
    ? { isOk: true, value: restamps }
    : sortByTime({ repoRoot, restamps: [...restamps, ...found.values()] });
}

/** Say whether a re-stamp wrote a missing part of `HEAD`'s stamp. */
function didWrite(params: {
  /** What to look for. @example `{ generated: undefined, signOffs: ["…"] }` */
  missing: MissingStamp;

  /** The re-stamp. @example `{ commit, parentTexts: [], stamp }` */
  restamp: Restamp;
}): boolean {
  const { missing, restamp } = params;
  const { parentTexts, stamp } = restamp;
  const before = parentTexts
    .map(readStamp)
    .filter((each) => each !== undefined);

  return (
    (stamp.generated === missing.generated &&
      before.every(({ generated }) => generated !== stamp.generated)) ||
    missing.signOffs.some(
      (signOff) =>
        stamp.signOffs.has(signOff) &&
        before.every(({ signOffs }) => !signOffs.has(signOff))
    )
  );
}

/**
 * Find the parts of `HEAD`'s stamp no commit in a record's own history
 * wrote, or `undefined` when there are none.
 */
function findMissingStamp(params: {
  /** `HEAD`'s stamp. @example `{ generated: "…", signOffs }` */
  atHead: RecordStamp | undefined;

  /** The re-stamps in its own history. @example `[{ commit, … }]` */
  restamps: readonly Restamp[];
}): MissingStamp | undefined {
  const { atHead, restamps } = params;

  if (atHead === undefined) {
    return undefined;
  }

  const stamps = restamps.map(({ stamp }) => stamp);
  const signOffs = [...atHead.signOffs].filter(
    (signOff) => !stamps.some((stamp) => stamp.signOffs.has(signOff))
  );
  const generated = stamps.some((stamp) => stamp.generated === atHead.generated)
    ? undefined
    : atHead.generated;

  return generated === undefined && signOffs.length === 0
    ? undefined
    : { generated, signOffs };
}

/**
 * List the re-stamps and sign-offs written at the path a commit moved a
 * record from, on a side that neither holds that commit nor is in its
 * history, that wrote a missing part of `HEAD`'s stamp.
 *
 * - A later file at the old path, such as a stub, comes after the move, so
 *   its stamps are never the record's.
 */
function listStampsBeside(params: {
  /** What to look for. @example `{ generated: undefined, signOffs: ["…"] }` */
  missing: MissingStamp;

  /** The commit that moved the record. @example `{ hash: "1a2b…", … }` */
  move: LineageCommit;

  /** Every commit in the record's own history. @example `[commit]` */
  own: readonly LineageCommit[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): Outcome<readonly Restamp[]> {
  const { missing, move, own, repoRoot } = params;
  const oldPath = move.parentPath;
  const listed = listUnseenFileCommits({
    filePath: oldPath,
    from: [move.hash],
    repoRoot,
  });

  if (!listed.isOk || listed.value.length === 0) {
    return listed.isOk ? { isOk: true, value: [] } : listed;
  }

  const paths = own.map(({ path }) => path);
  const commits = listed.value.map((commit) => ({
    ...commit,
    isOriginUnclear: false,
    parentPath: oldPath,
    path: oldPath,
  }));
  const texts = readTextsAt({
    names: [
      ...new Set(
        commits.flatMap((commit) => [
          `${commit.hash}:${oldPath}`,
          ...commit.parents.flatMap((parent) =>
            listParentPaths({ commit, paths }).map(
              (parentPath) => `${parent}:${parentPath}`
            )
          ),
        ])
      ),
    ],
    repoRoot,
  });

  if (!texts.isOk) {
    return texts;
  }

  const restamps = readRestamps({
    commits,
    paths,
    repoRoot,
    texts: texts.value,
  });

  if (!restamps.isOk) {
    return restamps;
  }

  const beside: Restamp[] = [];

  for (const restamp of restamps.value) {
    if (!didWrite({ missing, restamp })) {
      continue;
    }

    const unreached = listUnreachedCommits({
      commits: [move.hash],
      from: [restamp.commit.hash],
      repoRoot,
    });

    if (!unreached.isOk) {
      return unreached;
    }

    if (unreached.value.size > 0) {
      beside.push(restamp);
    }
  }

  return { isOk: true, value: beside };
}

/** Sort re-stamps by commit time, newest first, in one `git rev-list`. */
function sortByTime(params: {
  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /** The re-stamps, each commit once. @example `[{ commit, … }]` */
  restamps: readonly Restamp[];
}): Outcome<readonly Restamp[]> {
  const { repoRoot, restamps } = params;

  try {
    const order = runGit({
      args: [
        "rev-list",
        "--no-walk=sorted",
        ...restamps.map(({ commit }) => commit.hash),
      ],
      repoRoot,
    })
      .trim()
      .split("\n");

    return {
      isOk: true,
      value: [...restamps].sort(
        (a, b) => order.indexOf(a.commit.hash) - order.indexOf(b.commit.hash)
      ),
    };
  } catch (error) {
    return { isOk: false, reason: describeGitFailure(error) };
  }
}
