/*
 * Where each record that a commit, or the working tree, brought to a path
 * came from, when git paired no rename with no change, for
 * `record-lineage.ts`.
 *
 * - A commit brings a record to a path its parent held no file at, a stub,
 *   as a record moved back to its old path replaces one, or another record,
 *   as two swapped in one commit replace each other.
 *
 * - Only the Markdown files the same commit deleted or changed are read, so
 *   a commit that touched no other costs nothing, and the rest share two
 *   `git cat-file --batch` calls: the records on both sides of their commits,
 *   then, for those that arrived, the other files.
 *
 * - A file git paired whole with another path went there, so it's no one
 *   else's origin.
 */

import type { ExactChanges } from "./git-renames.ts";
import type { Outcome } from "./outcome.ts";

import { readTextsAt } from "./git-blobs.ts";
import { readStubTarget } from "./mv-stub.ts";
import {
  canBeOrigin,
  type DepartedRecord,
  findRecordOrigin,
  isNewThere,
  listSignOffTimes,
  readDepartedRecord,
  type RecordOrigin,
} from "./record-origin.ts";
import { isRecordFileName } from "./repo-paths.ts";
import { readRecordText } from "./repo.ts";

/** A change that may have brought a record to its path. */
export type Arrival = {
  /**
   * The commit that made it, as a full hash, or `undefined` for the working
   * tree.
   *
   * @example "1a2b3c4d…"
   */
  after: string | undefined;

  /**
   * The commit before it, as a full hash: its one parent, or `HEAD` for the
   * working tree.
   *
   * @example "9a8b7c6d…"
   */
  before: string;

  /**
   * What changed between the two.
   *
   * @example `{ renames: [], touched: new Set(["kb/a.md", "kb/b.md"]) }`
   */
  changes: ExactChanges;

  /** The record's path after it, from the repo root. @example "kb/b.md" */
  filePath: string;
};

/** A file on one side of a change. */
type Side = {
  /**
   * The commit to read it at, or `undefined` for the working tree.
   *
   * @example "1a2b3c4d…"
   */
  at: string | undefined;

  /** Its path from the repo root. @example "kb/a.md" */
  path: string;
};

/**
 * Find where the record at each arrival's path came from, by
 * `findRecordOrigin`.
 *
 * - One that was a record there already is left out, since it came from
 *   nowhere else, and so is one whose path has a line break, which
 *   `git cat-file --batch` can't name.
 *
 * @returns each arrival with its origin, or why git couldn't read the files.
 */
export function readRecordOrigins(params: {
  /** The changes to judge. @example `[{ after: "1a2b…", … }]` */
  arrivals: readonly Arrival[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): Outcome<
  {
    /** The change, as given. @example `{ after: "1a2b…", … }` */
    arrival: Arrival;

    /** Where the record came from. @example `{ kind: "none" }` */
    origin: RecordOrigin;
  }[]
> {
  const { arrivals, repoRoot } = params;
  const judged = arrivals
    .filter(({ filePath }) => !filePath.includes("\n"))
    .map((arrival) => ({ arrival, others: listOthers(arrival) }))
    .filter(({ others }) => others.length > 0);
  const records = readSides({
    repoRoot,
    sides: judged.flatMap(({ arrival: { after, before, filePath } }) => [
      { at: before, path: filePath },
      { at: after, path: filePath },
    ]),
  });

  if (!records.isOk) {
    return records;
  }

  const arrived = judged.flatMap(({ arrival, others }) => {
    const { after, before, filePath } = arrival;
    const text = records.value({ at: after, path: filePath });
    const held = records.value({ at: before, path: filePath });

    return text !== undefined &&
      readStubTarget(text) === undefined &&
      isNewThere({ before: held, text })
      ? [{ arrival, others, text }]
      : [];
  });
  const files = readSides({
    repoRoot,
    sides: arrived.flatMap(({ arrival: { after, before }, others }) =>
      others.flatMap((path) => [
        { at: before, path },
        { at: after, path },
      ])
    ),
  });

  if (!files.isOk) {
    return files;
  }

  // A commit that moves many records has each judged against all the others,
  // so each file is parsed once for them all.
  const departures = new Map<string, DepartedRecord | undefined>();
  const stubs = new Map<string, boolean>();

  return {
    isOk: true,
    value: arrived.map(({ arrival, others, text }) => {
      const { after, before, filePath } = arrival;
      const times = listSignOffTimes(text);
      const departed = others.flatMap((path) => {
        const key = toSideName({ at: after, path });
        const file = {
          after: files.value({ at: after, path }),
          before: files.value({ at: before, path }),
          path,
        };

        const isStub =
          stubs.get(key) ??
          (file.after !== undefined &&
            readStubTarget(file.after) !== undefined);

        stubs.set(key, isStub);

        if (!canBeOrigin({ before: file.before, isStub, times })) {
          return [];
        }

        const record = departures.has(key)
          ? departures.get(key)
          : readDepartedRecord(file);

        departures.set(key, record);

        return record === undefined ? [] : [record];
      });

      return {
        arrival,
        origin: findRecordOrigin({ departed, filePath, text }),
      };
    }),
  };
}

/**
 * List the other files a change touched that may have held the record: each
 * named like one, with no line break, that git didn't pair whole with
 * another path.
 */
function listOthers(arrival: Arrival): string[] {
  const { changes, filePath } = arrival;
  const gone = new Set(changes.renames.map(({ from }) => from));

  return [...changes.touched].filter(
    (path) =>
      path !== filePath &&
      isRecordFileName(path) &&
      !path.includes("\n") &&
      !gone.has(path)
  );
}

/**
 * Read a file as the working tree holds it, or `undefined` when it holds
 * none that can be read.
 */
function readOnDisk(params: {
  /** The file's path from the repo root. @example "kb/a.md" */
  filePath: string;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): string | undefined {
  try {
    return readRecordText(params);
  } catch {
    return undefined;
  }
}

/**
 * Read files on the sides of some changes, those at a commit in one
 * `git cat-file --batch`.
 *
 * @returns what gives each file's text, `undefined` for one that side
 *   doesn't hold, or wasn't asked for.
 */
function readSides(params: {
  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /** The files to read. @example `[{ at: "1a2b…", path: "kb/a.md" }]` */
  sides: readonly Side[];
}): Outcome<(side: Side) => string | undefined> {
  const { repoRoot, sides } = params;
  const names = new Set(
    sides.filter(({ at }) => at !== undefined).map(toSideName)
  );
  const committed =
    names.size === 0
      ? { isOk: true as const, value: new Map<string, string | undefined>() }
      : readTextsAt({ names: [...names], repoRoot });

  if (!committed.isOk) {
    return committed;
  }

  const texts = new Map([
    ...committed.value,
    ...sides
      .filter(({ at }) => at === undefined)
      .map(
        (side) =>
          [
            toSideName(side),
            readOnDisk({ filePath: side.path, repoRoot }),
          ] as const
      ),
  ]);

  return { isOk: true, value: (side) => texts.get(toSideName(side)) };
}

/**
 * Name a file on one side of a change as `git cat-file --batch` takes it, or
 * with no commit for one in the working tree.
 */
function toSideName(side: Side): string {
  const { at, path } = side;

  return `${at ?? ""}:${path}`;
}
