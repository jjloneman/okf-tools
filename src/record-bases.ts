/*
 * The base record each changed record's sign-off came from, for `T006`,
 * which judges its content against what that sign-off covered.
 *
 * - A record's own base copy, at its path, settles it when its body is the
 *   same, trivial edits aside, and so is every frontmatter key that counts,
 *   as `content-keys.ts` compares them, so most records read no more git.
 *
 * - Otherwise the base is searched for every record holding one of its
 *   current sign-offs, wherever it was, so a record moved, cut down or
 *   swapped, or moved with its bundle's folder, is judged against the record
 *   its sign-off came from, with no guess at where git moved it.
 *
 * - One still at its path, with the same body, counted keys and one of its
 *   sign-offs, doesn't count, since it didn't move: one `okf verify` signs
 *   many records off at one time, and a time can be a date alone, so sharing
 *   a sign-off doesn't make two records one.
 *
 * - The search is one `git grep` for the sign-offs' times, and one
 *   `git cat-file --batch` for the files it finds, for every record at once.
 */

import path from "node:path";

import type { CheckSkipped } from "./check-report.ts";
import type { Outcome } from "./outcome.ts";

import { type CheckedFile, readCheckedFile } from "./check-file.ts";
import { listChangedKeys } from "./content-keys.ts";
import { listFilesHolding, readTextsAt } from "./git-blobs.ts";
import { hasLeft } from "./record-origin.ts";
import { findOwningBundle } from "./repo-paths.ts";
import { readRecordText } from "./repo.ts";
import { isConcept, readParsed } from "./spec-readers.ts";
import { normalizeBody } from "./trivial-edit.ts";
import {
  holdsEvent,
  isSameBody,
  readBaseFile,
  readBody,
  readCurrentEvents,
  readHeldEvents,
  type TrustEvent,
} from "./trust-events.ts";

/** A file as the base held it. */
type BaseCopy = {
  /** Its path on the base. @example "kb/a.md" */
  path: string;

  /**
   * Its whole text.
   *
   * @example `"---\ntype: Decision\n---\n\nA.\n"`
   */
  text: string;
};

/** A record as the base held it, read once for `pickSignedBase`. */
type BaseRecord = {
  /**
   * Its body, as `normalizeBody` leaves it.
   *
   * @example "The first sentence."
   */
  body: string;

  /**
   * Its `verified` events, or none when its frontmatter doesn't parse.
   *
   * @example `[{ at: "2026-10-02T13:30:00Z", by: "human:a", … }]`
   */
  events: readonly TrustEvent[];
} & BaseCopy;

/**
 * Give each compared record the base copy its sign-off came from, as
 * `pickSignedBase` picks it from its own and those that left their paths.
 *
 * - A record whose own base copy settles it, or that has no current
 *   sign-off, keeps its own.
 *
 * - When git can't search the base or read what it found, such as a file
 *   whose path has a line break, which `git cat-file --batch` can't name,
 *   each record that needed it is skipped, as one whose base copy git can't
 *   read is.
 *
 * @returns the records, each with its base copy, and those skipped.
 */
export function readSignedBases(params: {
  /** The base commit, as a full hash. @example "5e6f7a8b…" */
  baseCommit: string;

  /** The bundles' folders. @example `["docs/decisions"]` */
  bundleDirs: readonly string[];

  /**
   * The paths of the records read with a base copy, those the branch
   * changed.
   *
   * @example `new Set(["kb/a.md"])`
   */
  comparedPaths: ReadonlySet<string>;

  /**
   * Whether a path from the repo root names a file or folder that exists.
   *
   * @example `(filePath) => existsSync(path.join(repoRoot, filePath))`
   */
  doesExist: CheckedFile["doesExist"];

  /** Every record read. @example `[readCheckedFile({ … })]` */
  files: readonly CheckedFile[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): {
  /** The records, each with its base copy. @example `[readCheckedFile(…)]` */
  files: CheckedFile[];

  /** The records skipped, with why. @example `[]` */
  skipped: CheckSkipped[];
} {
  const { baseCommit, bundleDirs, comparedPaths, doesExist, files, repoRoot } =
    params;
  const unsettled = new Map(
    files
      .filter(({ filePath }) => comparedPaths.has(filePath))
      .map((file) => [file.filePath, listUnsettledSignOffs(file)] as const)
      .filter(([, events]) => events.length > 0)
  );

  if (unsettled.size === 0) {
    return { files: [...files], skipped: [] };
  }

  const texts = readDeparted({
    baseCommit,
    files,
    repoRoot,
    times: [...new Set([...unsettled.values()].flat().map(({ at }) => at))],
  });

  if (!texts.isOk) {
    return {
      files: files.filter(({ filePath }) => !unsettled.has(filePath)),
      skipped: [...unsettled.keys()].map((filePath) => ({
        path: filePath,
        reason: texts.reason,
      })),
    };
  }

  // Read once here, not for each record, since a moved folder's records are
  // each other's candidates.
  const candidates = texts.value.map((copy) =>
    readBaseRecord({ copy, doesExist })
  );

  return {
    files: files.map((file) => {
      const events = unsettled.get(file.filePath);

      return events === undefined
        ? file
        : {
            ...file,
            ...pickSignedBase({
              bundleDirs,
              candidates,
              events,
              file,
            }),
          };
    }),
    skipped: [],
  };
}

/**
 * Find the bundle a base copy was in: the one that owns its path, or, for a
 * record moved with its bundle's folder, which no bundle names now, the
 * folder it was in by the same path below it.
 */
function findBaseBundle(params: {
  /** The base copy's path. @example "old/kb/sub/a.md" */
  basePath: string;

  /** The bundles' folders. @example `["new/kb"]` */
  bundleDirs: readonly string[];

  /** The record. @example `readCheckedFile({ … })` */
  file: CheckedFile;
}): string {
  const { basePath, bundleDirs, file } = params;
  const below = `/${path.posix.relative(file.bundleDir, file.filePath)}`;

  return (
    findOwningBundle({ bundleDirs, filePath: basePath }) ??
    (basePath.endsWith(below)
      ? basePath.slice(0, -below.length)
      : file.bundleDir)
  );
}

/**
 * Whether a base record's content left its path: no file is there now, or
 * one that `hasLeft` says no longer holds it, or whose counted keys differ,
 * as two records with the same body that swapped paths.
 *
 * - A file that can't be read counts as gone, so a sign-off it held is still
 *   judged, rather than passed unseen.
 */
function hasDeparted(params: {
  /** The record there now, if it was read. @example `readCheckedFile(…)` */
  file: CheckedFile | undefined;

  /** Its path on the base. @example "kb/a.md" */
  filePath: string;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /** Its text on the base. @example `"---\ntype: Decision\n---\n\nA.\n"` */
  text: string;
}): boolean {
  const { file, filePath, repoRoot, text } = params;

  if (file !== undefined) {
    const { bundleDir, doesExist } = file;
    const base = readCheckedFile({ bundleDir, doesExist, filePath, text });

    return (
      hasLeft({ after: file.text, before: text }) || !isSameKeys({ base, file })
    );
  }

  try {
    return hasLeft({
      after: readRecordText({ filePath, repoRoot }),
      before: text,
    });
  } catch {
    return true;
  }
}

/** Say whether every counted key of a record is the same in a base copy. */
function isSameKeys(params: {
  /** The base copy. @example `readBaseFile(file)` */
  base: CheckedFile;

  /** The record. @example `readCheckedFile({ … })` */
  file: CheckedFile;
}): boolean {
  const { base, file } = params;

  return listChangedKeys({ after: file, before: base })?.length === 0;
}

/**
 * List a record's current sign-offs that its base copy can't settle for
 * `T006`, to look for on the base branch.
 *
 * - None for a file that isn't a concept, or whose body and counted keys
 *   are its base copy's, since `T006` can't fire on it then.
 */
function listUnsettledSignOffs(file: CheckedFile): TrustEvent[] {
  const parsed = readParsed(file);
  const base = readBaseFile(file);

  if (
    file.kind !== "markdown" ||
    parsed === undefined ||
    !isConcept(parsed) ||
    (base !== undefined &&
      isSameBody({ base: base.text, text: file.text }) &&
      isSameKeys({ base, file }))
  ) {
    return [];
  }

  return readCurrentEvents(parsed);
}

/**
 * Pick the base copy `T006` judges a record against, from its own and the
 * base records whose content left their paths on the branch.
 *
 * - Only those holding one of its unsettled sign-offs count, and among them,
 *   one whose body is the record's, trivial edits aside, wins, since the
 *   sign-off covered that body wherever it was, and first one whose counted
 *   keys are too, since one run may sign off two records with the same body;
 *   otherwise the first.
 *
 * - With none, its own base copy stays, which `T006` finds holds nothing.
 *
 * @returns the base text and its path, or no text for a record the base
 *   never held.
 */
function pickSignedBase(params: {
  /** The bundles' folders. @example `["docs/decisions"]` */
  bundleDirs: readonly string[];

  /**
   * The base records that left their paths, in the order to prefer them.
   *
   * @example `[{ body: "A.", events: [], path: "kb/a.md", text }]`
   */
  candidates: readonly BaseRecord[];

  /**
   * Its sign-offs, as `listUnsettledSignOffs` lists them.
   *
   * @example `[{ at: "2026-10-02T13:30:00Z", by: "human:a", … }]`
   */
  events: readonly TrustEvent[];

  /** The record, with its own base copy. @example `readCheckedFile({ … })` */
  file: CheckedFile;
}): Pick<CheckedFile, "baseBundleDir" | "basePath" | "baseText"> {
  const { bundleDirs, candidates, events, file } = params;
  const { baseBundleDir, basePath, baseText, doesExist } = file;
  const body = normalizeBody(readBody(file.text));
  const holders = [
    ...(baseText === undefined
      ? []
      : [
          readBaseRecord({
            copy: { path: basePath, text: baseText },
            doesExist,
          }),
        ]),
    ...candidates,
  ].filter((base) =>
    base.events.some((event) => holdsEvent({ event, events }))
  );
  const alike = holders.filter((base) => base.body === body);
  const toBundle = (copy: BaseCopy): string =>
    findBaseBundle({ basePath: copy.path, bundleDirs, file });
  const picked =
    alike.find((copy) =>
      isSameKeys({
        base: readCheckedFile({
          bundleDir: toBundle(copy),
          doesExist,
          filePath: copy.path,
          text: copy.text,
        }),
        file,
      })
    ) ??
    alike[0] ??
    holders[0];

  return picked === undefined
    ? { baseBundleDir, basePath, baseText }
    : {
        baseBundleDir: toBundle(picked),
        basePath: picked.path,
        baseText: picked.text,
      };
}

/** Read what `pickSignedBase` compares of a record the base held. */
function readBaseRecord(params: {
  /** The base's copy. @example `{ path: "kb/a.md", text }` */
  copy: BaseCopy;

  /**
   * Whether a path from the repo root names a file or folder that exists.
   *
   * @example `(filePath) => existsSync(path.join(repoRoot, filePath))`
   */
  doesExist: CheckedFile["doesExist"];
}): BaseRecord {
  const { copy, doesExist } = params;
  const { path: filePath, text } = copy;

  return {
    ...copy,
    body: normalizeBody(readBody(text)),

    // Which bundle it was in changes none of the events it holds.
    events: readHeldEvents(
      readCheckedFile({
        bundleDir: path.posix.dirname(filePath),
        doesExist,
        filePath,
        text,
      })
    ),
  };
}

/**
 * Read every Markdown file the base holds that names one of some times, and
 * whose content left its path, in the order git lists them.
 */
function readDeparted(params: {
  /** The base commit, as a full hash. @example "5e6f7a8b…" */
  baseCommit: string;

  /** Every record read. @example `[readCheckedFile({ … })]` */
  files: readonly CheckedFile[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /** The sign-offs' times. @example `["2026-10-02T13:30:00Z"]` */
  times: readonly string[];
}): Outcome<BaseCopy[]> {
  const { baseCommit, files, repoRoot, times } = params;
  const read = new Map(files.map((file) => [file.filePath, file]));
  const paths = listFilesHolding({
    commit: baseCommit,
    repoRoot,
    texts: times,
  });

  if (!paths.isOk) {
    return paths;
  }

  const prefix = `${baseCommit}:`;
  const names = paths.value.map((filePath) => `${prefix}${filePath}`);
  const texts = readTextsAt({ names, repoRoot });

  if (!texts.isOk) {
    return {
      isOk: false,
      reason: `Couldn't read the records holding a sign-off at ${baseCommit}: ${texts.reason}`,
    };
  }

  // git found each file at the commit, so none reads as missing.
  return {
    isOk: true,
    value: [...texts.value].flatMap(([name, text]) => {
      const filePath = name.slice(prefix.length);

      return text !== undefined &&
        hasDeparted({ file: read.get(filePath), filePath, repoRoot, text })
        ? [{ path: filePath, text }]
        : [];
    }),
  };
}
