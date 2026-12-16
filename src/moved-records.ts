/*
 * Which records that a changed record names moved on the branch with a
 * change, such as their links repaired, which git pairs as no exact rename,
 * for `branch-moves.ts`.
 *
 * - A move is found three ways: a stub at the old path names the new one,
 *   `record-arrivals.ts` pairs the two by a sign-off or a stub, or the old
 *   path is gone and the record at the new one says the same, which finds a
 *   record no one signed off, as `okf mv` leaves it.
 *
 * - An old path that is merely gone is no proof, so a path repointed from a
 *   deleted record at an unrelated one still counts as a change.
 */

import path from "node:path";

import type { ExactChanges, ExactRename } from "./git-renames.ts";
import type { Outcome } from "./outcome.ts";

import { type CheckedFile, readCheckedFile } from "./check-file.ts";
import { listChangedKeys } from "./content-keys.ts";
import { listNamedPaths, readContent } from "./content-values.ts";
import { FRONTMATTER_KEYS } from "./frontmatter/shared.ts";
import { readTextsAt } from "./git-blobs.ts";
import { toPathKey } from "./git.ts";
import { readStubTarget } from "./mv-stub.ts";
import { readRecordOrigins } from "./record-arrivals.ts";
import { findOwningBundle, isRecordFileName } from "./repo-paths.ts";
import { isRootRelativeIndex } from "./spec-checks.ts";
import { normalizeBody } from "./trivial-edit.ts";
import { readBody } from "./trust-events.ts";

/** A record to read the moves of, with its base copy. */
export type ComparedRecord = {
  /**
   * Its base copy, where it was, whose `doesExist` says what the base commit
   * held.
   *
   * @example `readBaseFile(file)`
   */
  base: CheckedFile;

  /** The record. @example `readCheckedFile({ … })` */
  file: CheckedFile;

  /**
   * Whether its base copy's bundle read a bare path from its root too.
   *
   * @example false
   */
  isBaseRootRelative: boolean;

  /** Whether its bundle reads a bare path from its root too. @example false */
  isRootRelative: boolean;
};

/** Where to look for the records some others name. */
export type RecordMovesParams = {
  /** The base commit, as a full hash. @example "5e6f7a8b…" */
  baseCommit: string;

  /** What the branch changed. @example `{ renames: [], touched }` */
  changes: ExactChanges;

  /** Every file read. @example `[readCheckedFile({ … })]` */
  files: readonly CheckedFile[];

  /** The records. @example `[{ base, file, … }]` */
  records: readonly ComparedRecord[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
};

/** Say whether a file's bundle reads a bare path from its root too. */
export function isRootRelativeBundle(params: {
  /** The file. @example `readCheckedFile({ … })` */
  file: CheckedFile;

  /** Every file read. @example `[readCheckedFile({ … })]` */
  files: readonly CheckedFile[];
}): boolean {
  const { file, files } = params;
  const indexPath = toIndexPath(file.bundleDir);

  return isRootRelativeIndex(
    files.find(({ filePath }) => filePath === indexPath)
  );
}

/**
 * Read where each record that some records name now, and their base copies
 * didn't, moved from with a change.
 */
export function readRecordMoves(
  params: RecordMovesParams
): Outcome<ExactRename[]> {
  const { baseCommit, changes, files, repoRoot } = params;
  const { arrived, left } = readRepointed(params.records);
  const leftKeys = new Set(left.map(toPathKey));
  const stubs = files
    .filter(
      (file) =>
        leftKeys.has(toPathKey(file.filePath)) &&
        readStubTarget(file.text) !== undefined
    )
    .flatMap((file) =>
      readStubMoves({
        file,
        isRootRelative: isRootRelativeBundle({ file, files }),
      })
    );
  const origins = readRecordOrigins({
    arrivals: arrived.map((filePath) => ({
      after: undefined,
      before: baseCommit,
      changes,
      filePath,
    })),
    repoRoot,
  });

  if (!origins.isOk) {
    return origins;
  }

  const same = readSameRecords({ arrived, baseCommit, files, left, repoRoot });

  return same.isOk
    ? {
        isOk: true,
        value: [
          ...stubs,
          ...origins.value.flatMap(({ arrival, origin }) =>
            origin.kind === "found"
              ? [{ from: origin.path, to: arrival.filePath }]
              : []
          ),
          ...same.value,
        ],
      }
    : same;
}

/** Give the path of a bundle's root index. */
export function toIndexPath(bundleDir: string): string {
  return path.posix.join(bundleDir, "index.md");
}

/**
 * List the records some records name now and their base copies didn't, and
 * those their base copies named and they don't.
 */
function readRepointed(records: readonly ComparedRecord[]): {
  /** Those named only now. @example `["kb/sub/a.md"]` */
  arrived: string[];

  /** Those named only before. @example `["kb/a.md"]` */
  left: string[];
} {
  const arrived = new Set<string>();
  const left = new Set<string>();

  for (const { base, file, isBaseRootRelative, isRootRelative } of records) {
    const before = listNamedPaths({
      file: base,
      isRootRelative: isBaseRootRelative,
    }).filter(isRecordFileName);
    const after = listNamedPaths({ file, isRootRelative }).filter(
      isRecordFileName
    );

    for (const filePath of after.filter((each) => !before.includes(each))) {
      arrived.add(filePath);
    }

    for (const filePath of before.filter((each) => !after.includes(each))) {
      left.add(filePath);
    }
  }

  return { arrived: [...arrived], left: [...left] };
}

/**
 * Pair each path that is gone with a record that says the same as the one it
 * held: the same body and counted keys, links and paths repaired aside.
 *
 * - Bodies are read once each and matched by what they say, so a folder of
 *   records moved together isn't compared pair by pair.
 */
function readSameRecords(params: {
  /** The paths named only now. @example `["kb/sub/a.md"]` */
  arrived: readonly string[];

  /** The base commit, as a full hash. @example "5e6f7a8b…" */
  baseCommit: string;

  /** Every file read. @example `[readCheckedFile({ … })]` */
  files: readonly CheckedFile[];

  /** The paths named only before. @example `["kb/a.md"]` */
  left: readonly string[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): Outcome<ExactRename[]> {
  const { arrived, baseCommit, files, left, repoRoot } = params;
  const bundleDirs = [...new Set(files.map(({ bundleDir }) => bundleDir))];
  const records = files.filter(({ filePath }) => arrived.includes(filePath));
  const gone = left.filter((from) =>
    records.some(({ doesExist }) => !doesExist(from))
  );

  if (gone.length === 0) {
    return { isOk: true, value: [] };
  }

  const prefix = `${baseCommit}:`;
  const texts = readTextsAt({
    names: gone.map((from) => `${prefix}${from}`),
    repoRoot,
  });

  if (!texts.isOk) {
    return {
      isOk: false,
      reason: `Couldn't read the records deleted since ${baseCommit}: ${texts.reason}`,
    };
  }

  const held = [...texts.value].flatMap(([name, text]) =>
    text === undefined
      ? []
      : [
          {
            body: normalizeBody(readBody(text)),
            from: name.slice(prefix.length),
            text,
          },
        ]
  );

  return {
    isOk: true,
    value: records.flatMap((after) => {
      const body = normalizeBody(readBody(after.text));

      return held
        .filter((record) => record.body === body)
        .filter(({ from, text }) => {
          const before = readCheckedFile({
            bundleDir:
              findOwningBundle({ bundleDirs, filePath: from }) ??
              after.bundleDir,
            doesExist: after.doesExist,
            filePath: from,
            text,
          });

          return listChangedKeys({ after, before })?.length === 0;
        })
        .map(({ from }) => ({ from, to: after.filePath }));
    }),
  };
}

/**
 * Read where a stub says its record went: the file its `superseded_by` names,
 * and no other path in it, such as a source's.
 */
function readStubMoves(params: {
  /** The stub. @example `readCheckedFile({ … })` */
  file: CheckedFile;

  /** Whether its bundle reads a bare path from its root too. @example false */
  isRootRelative: boolean;
}): ExactRename[] {
  const target = readContent(params)?.get(FRONTMATTER_KEYS.supersededBy);

  return target?.kind === "path"
    ? target.readings.map((to) => ({ from: params.file.filePath, to }))
    : [];
}
