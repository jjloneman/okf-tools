/*
 * The base record each changed record's sign-off came from, for `T006`,
 * which judges a body against what that sign-off covered.
 *
 * - A record's own base copy, at its path, settles it when its body is the
 *   same, trivial edits aside, so most records read no more git.
 *
 * - Otherwise the base is searched for every record holding one of its
 *   current sign-offs, wherever it was, so a record moved, cut down or
 *   swapped, or moved with its bundle's folder, is judged against the record
 *   its sign-off came from, with no guess at where git moved it.
 *
 * - One still at its path, with the same body and one of its sign-offs,
 *   doesn't count, since it didn't move: one `okf verify` signs many records
 *   off at one time, and a time can be a date alone, so sharing a sign-off
 *   doesn't make two records one.
 *
 * - The search is one `git grep` for the sign-offs' times, and one
 *   `git cat-file --batch` for the files it finds, for every record at once.
 */

import type { CheckedFile } from "./check-file.ts";
import type { CheckSkipped } from "./check-report.ts";
import type { Outcome } from "./outcome.ts";

import { listFilesHolding, readTextsAt } from "./git-blobs.ts";
import { readRecordText } from "./repo.ts";
import { isConcept, readParsed } from "./spec-readers.ts";
import { normalizeBody } from "./trivial-edit.ts";
import {
  holdsEvent,
  isSameBody,
  readBaseEvents,
  readBody,
  readCurrentEvents,
  type TrustEvent,
} from "./trust-rules.ts";

/** A record as the base held it, read once for every record compared to it. */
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

  /**
   * Its whole text.
   *
   * @example `"---\ntype: Decision\n---\n\nA.\n"`
   */
  text: string;
};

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

  /**
   * The paths of the records read with a base copy, those the branch
   * changed.
   *
   * @example `new Set(["kb/a.md"])`
   */
  comparedPaths: ReadonlySet<string>;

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
  const { baseCommit, comparedPaths, files, repoRoot } = params;
  const unsettled = new Map(
    files
      .filter(({ filePath }) => comparedPaths.has(filePath))
      .map((file) => [file.filePath, listUnsettledSignOffs(file)] as const)
      .filter(([, events]) => events.length > 0)
  );
  const context = files.find(({ filePath }) => unsettled.has(filePath));

  if (context === undefined) {
    return { files: [...files], skipped: [] };
  }

  const texts = readDeparted({
    baseCommit,
    file: context,
    repoRoot,
    times: [...new Set([...unsettled.values()].flat().map(({ at }) => at))],
  });

  if (!texts.isOk) {
    return {
      files: files.filter(({ filePath }) => !unsettled.has(filePath)),
      skipped: [...unsettled.keys()].map((path) => ({
        path,
        reason: texts.reason,
      })),
    };
  }

  const candidates = texts.value.map((text) =>
    readBaseRecord({ file: context, text })
  );

  return {
    files: files.map((file) => {
      const events = unsettled.get(file.filePath);

      return events === undefined
        ? file
        : { ...file, baseText: pickSignedBase({ candidates, events, file }) };
    }),
    skipped: [],
  };
}

/**
 * Whether a base record's content left its path: no file is there now, or
 * one with another body, trivial edits aside, or with none of its sign-offs.
 *
 * - The last is the stub `okf mv --stub` leaves for a record with no body,
 *   whose own is empty too, whether or not the stub was signed off since.
 *
 * - A record signed off again where it is counts too, which changes nothing
 *   unless another record holds the sign-off it had.
 *
 * - A file that can't be read counts as gone, so a sign-off it held is still
 *   judged, rather than passed unseen.
 */
function hasLeft(params: {
  /**
   * Any record, for the bundle the file there now is read in.
   *
   * @example `readCheckedFile({ … })`
   */
  file: CheckedFile;

  /** Its path on the base. @example "kb/a.md" */
  filePath: string;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /** Its text on the base. @example `"---\ntype: Decision\n---\n\nA.\n"` */
  text: string;
}): boolean {
  const { file, filePath, repoRoot, text } = params;

  try {
    const current = readRecordText({ filePath, repoRoot });
    const events = readBaseEvents({ file, text: current });

    return (
      !isSameBody({ base: text, text: current }) ||
      !readBaseEvents({ file, text }).some((event) =>
        holdsEvent({ event, events })
      )
    );
  } catch {
    return true;
  }
}

/**
 * List a record's current sign-offs that its base copy can't settle for
 * `T006`, to look for on the base branch.
 *
 * - None for a file that isn't a concept, or whose body is its base copy's,
 *   trivial edits aside, since `T006` can't fire on it then.
 */
function listUnsettledSignOffs(file: CheckedFile): TrustEvent[] {
  const parsed = readParsed(file);

  if (
    file.kind !== "markdown" ||
    parsed === undefined ||
    !isConcept(parsed) ||
    (file.baseText !== undefined &&
      isSameBody({ base: file.baseText, text: file.text }))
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
 *   sign-off covered that body wherever it was; otherwise the first.
 *
 * - With none, its own base copy stays, which `T006` finds holds nothing.
 *
 * @returns the base text, or none for a record the base never held.
 */
function pickSignedBase(params: {
  /**
   * The base records that left their paths, in the order to prefer them.
   *
   * @example `[readBaseRecord({ … })]`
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
}): string | undefined {
  const { candidates, events, file } = params;
  const body = normalizeBody(readBody(file.text));
  const holders = [
    ...(file.baseText === undefined
      ? []
      : [readBaseRecord({ file, text: file.baseText })]),
    ...candidates,
  ].filter((base) =>
    base.events.some((event) => holdsEvent({ event, events }))
  );
  const picked = holders.find((base) => base.body === body) ?? holders[0];

  return picked?.text ?? file.baseText;
}

/** Read a record as the base held it, for `pickSignedBase` to pick from. */
function readBaseRecord(params: {
  /**
   * Any record, for the bundle its frontmatter is read in, which its
   * `verified` events don't depend on.
   *
   * @example `readCheckedFile({ … })`
   */
  file: CheckedFile;

  /** The base record's text. @example `"---\ntype: Decision\n---\n"` */
  text: string;
}): BaseRecord {
  const { text } = params;

  return {
    body: normalizeBody(readBody(text)),
    events: readBaseEvents(params),
    text,
  };
}

/**
 * Read every Markdown file the base holds that names one of some times, and
 * whose content left its path, in the order git lists them.
 */
function readDeparted(params: {
  /** The base commit, as a full hash. @example "5e6f7a8b…" */
  baseCommit: string;

  /** Any record, as `hasLeft` takes one. @example `readCheckedFile({ … })` */
  file: CheckedFile;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /** The sign-offs' times. @example `["2026-10-02T13:30:00Z"]` */
  times: readonly string[];
}): Outcome<string[]> {
  const { baseCommit, file, repoRoot, times } = params;
  const paths = listFilesHolding({
    commit: baseCommit,
    repoRoot,
    texts: times,
  });

  if (!paths.isOk) {
    return paths;
  }

  const prefix = `${baseCommit}:`;
  const names = paths.value.map((path) => `${prefix}${path}`);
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
    value: [...texts.value].flatMap(([name, text]) =>
      text !== undefined &&
      hasLeft({ file, filePath: name.slice(prefix.length), repoRoot, text })
        ? [text]
        : []
    ),
  };
}
