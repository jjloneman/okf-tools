/*
 * Which record one that a commit brought to a path came from, judged from
 * the other Markdown files that commit deleted or changed, for
 * `record-arrivals.ts`, where git paired no rename with no change.
 *
 * - A record moved and edited in one commit still holds a sign-off the old
 *   one held, so it's found by the sign-off's `by` and `at`, as
 *   `record-bases.ts` finds the base record for `T006`.
 *
 * - A stub that `okf mv --stub` left at the old path names the new one in
 *   its `superseded_by`, so a record no one signed off is found by it too.
 *
 * - One `okf verify` signs many records off at one time, and a time can be a
 *   date alone, so a shared sign-off doesn't settle it alone: the stub, the
 *   body, `generated` or the title must agree too, and what stays in doubt
 *   is `unclear`, never a guess.
 */

import path from "node:path";

import { normalizeActor } from "./actor.ts";
import { splitFrontmatter } from "./frontmatter/fence.ts";
import {
  FRONTMATTER_KEYS,
  parseFrontmatter,
  readField,
} from "./frontmatter/shared.ts";
import { readText } from "./frontmatter/values.ts";
import { toPathKey } from "./git.ts";
import { decodePath, splitSuffix } from "./markdown.ts";
import { readStubTarget } from "./mv-stub.ts";
import { readStamp, type RecordStamp } from "./source-rules.ts";
import { normalizeBody } from "./trivial-edit.ts";
import { readBody } from "./trust-events.ts";

/** `RecordStamp.generated` of a record with no `generated`. */
const NO_GENERATED = "null";

/**
 * The marks that tell two records with one sign-off apart, strongest first,
 * each narrowing what the one before it left.
 */
const MARKS = [
  "isNamed",
  "isSameText",
  "isSameGenerated",
  "isSameTitle",
] as const satisfies readonly (keyof Candidate)[];

/** A record whose content left its path in a commit, read once. */
export type DepartedRecord = {
  /**
   * Whether its sign-off went somewhere else: the commit deleted the file,
   * or left one that isn't a stub and holds none of its sign-offs.
   *
   * @example true
   */
  isSignOffGone: boolean;

  /** Its path before the commit. @example "kb/a.md" */
  path: string;

  /**
   * Where the stub the commit left there says it moved, if it left one.
   *
   * @example "b.md"
   */
  target: string | undefined;

  /** The record, before the commit. @example `readVersion("---…")` */
  version: RecordVersion;
};

/** The line a record's frontmatter sets its title on. */
const TITLE_LINE = /^title:.*$/mu;

/** Where a record that a commit brought to its path came from. */
export type RecordOrigin =
  | {
      /**
       * Its sign-off was held before the commit, by a record that may not be
       * the one it came from, or by several.
       *
       * @example "unclear"
       */
      kind: "unclear";
    }
  | {
      /**
       * Nothing the commit deleted or changed holds its sign-off, so the
       * commit is where it started.
       *
       * @example "none"
       */
      kind: "none";
    }
  | {
      /** The one record it came from was found. @example "found" */
      kind: "found";

      /** That record's path before the commit. @example "kb/a.md" */
      path: string;
    };

/** A Markdown file a commit deleted or changed, on both sides of it. */
export type TouchedFile = {
  /**
   * Its text after the commit, or `undefined` once it's gone.
   *
   * @example undefined
   */
  after: string | undefined;

  /**
   * Its text before the commit, or `undefined` when the commit added it.
   *
   * @example `"---\ntype: Decision\n---\n\nA.\n"`
   */
  before: string | undefined;

  /** Its path from the repo root. @example "kb/a.md" */
  path: string;
};

/** A record that may be another's origin, and what it shares with it. */
type Candidate = {
  /** Whether a stub at its path now names the record. @example true */
  isNamed: boolean;

  /** Whether the two hold the same `generated`. @example true */
  isSameGenerated: boolean;

  /** Whether the two hold the same body, not an empty one. @example false */
  isSameText: boolean;

  /** Whether the two hold the same title. @example true */
  isSameTitle: boolean;

  /** The record that may be the origin. @example `{ path: "kb/a.md", … }` */
  record: DepartedRecord;
};

/** What is compared of one version of a record. */
type RecordVersion = {
  /** Its body, as `normalizeBody` leaves it. @example "The first claim." */
  body: string;

  /**
   * Its `generated` and sign-offs, or `undefined` when its frontmatter can't
   * be read.
   *
   * @example `{ generated: "…", signOffs: new Set(["…"]) }`
   */
  stamp: RecordStamp | undefined;

  /** Its title, if any. @example "How the store is written" */
  title: string | undefined;
};

/**
 * Whether a touched file may be a record's origin, by its text alone: it held
 * a time the record was signed off at, or is a stub now.
 *
 * - Nearly every file a commit touched is neither, so none of its YAML or
 *   body is parsed.
 */
export function canBeOrigin(params: {
  /** Its text before the commit, if any. @example `"---\ntitle: A\n---\n"` */
  before: string | undefined;

  /** Whether it's a stub after the commit. @example false */
  isStub: boolean;

  /** The record's sign-off times. @example `["2026-10-02T13:30:00Z"]` */
  times: readonly string[];
}): boolean {
  const { before, isStub, times } = params;

  return (
    before !== undefined &&
    (isStub || times.some((time) => before.includes(time)))
  );
}

/**
 * Find the record one that a commit brought to a path came from.
 *
 * - A candidate held one of its sign-offs before the commit, or is now a
 *   stub that names it and held its `generated`, when one of the two was
 *   never signed off; two with no sign-off in common are two records, or one
 *   signed off again in that commit, which is then where it was signed.
 *
 * - Several are narrowed by `MARKS`, so two records signed off together and
 *   moved in one commit are told apart.
 *
 * - One left is the origin only when a mark agrees and its content may have
 *   gone to the record: a stub there names it, the two hold the same body,
 *   or its sign-off went somewhere else. So a stub that names another
 *   record, or a record edited where it is, is never credited.
 *
 * - A record edited where it is leaves the origin unclear, not none, since a
 *   new record holding another's sign-off isn't one the signer read, and
 *   `T006` fails it.
 */
export function findRecordOrigin(params: {
  /**
   * The other records whose content the commit took from their paths.
   *
   * @example `[{ isSignOffGone: true, path: "kb/a.md", … }]`
   */
  departed: readonly DepartedRecord[];

  /** The record's path after the commit. @example "kb/b.md" */
  filePath: string;

  /**
   * The record's text after the commit.
   *
   * @example `"---\ntype: Decision\n---\n\nA.\n"`
   */
  text: string;
}): RecordOrigin {
  const { departed, filePath, text } = params;
  const version = readVersion(text);
  let candidates = departed.flatMap((record) =>
    judgeCandidate({ filePath, record, version })
  );

  if (candidates.length === 0) {
    return { kind: "none" };
  }

  for (const mark of MARKS) {
    const marked = candidates.filter((candidate) => candidate[mark]);

    candidates = marked.length === 0 ? candidates : marked;
  }

  const [origin] = candidates;

  return origin !== undefined &&
    candidates.length === 1 &&
    (origin.isNamed || origin.isSameText || origin.record.isSignOffGone) &&
    MARKS.some((mark) => origin[mark])
    ? { kind: "found", path: origin.record.path }
    : { kind: "unclear" };
}

/**
 * Whether a record's content left its path: the file there now has another
 * body, trivial edits aside, or none of the sign-offs it had.
 *
 * - The last is the stub `okf mv --stub` leaves for a record with no body,
 *   whose own is empty too, whether or not the stub was signed off since.
 *
 * - A record signed off again where it is counts too, which changes nothing
 *   unless another record holds the sign-off it had.
 */
export function hasLeft(params: {
  /** The file there now. @example `"---\nstatus: deprecated\n---\n"` */
  after: string;

  /** The record. @example `"---\ntype: Decision\n---\n\nA.\n"` */
  before: string;
}): boolean {
  return hasVersionLeft({
    after: readVersion(params.after),
    before: readVersion(params.before),
  });
}

/**
 * Whether a commit brought a record to a path, rather than changed the one
 * that was there: the path held no file, a stub, or another record, whose
 * title, body and sign-offs all differ.
 *
 * - All three, since a record retitled, edited or signed off where it is
 *   keeps one of them. Two records with no title don't share one.
 */
export function isNewThere(params: {
  /** The file there before, if any. @example `"---\ntitle: B\n---\n"` */
  before: string | undefined;

  /** The record there now. @example `"---\ntitle: A\n---\n"` */
  text: string;
}): boolean {
  const { before, text } = params;

  if (before === undefined || readStubTarget(before) !== undefined) {
    return true;
  }

  // Every commit to a record is asked this, and nearly all keep its title's
  // line, so no YAML is parsed for those.
  const [line] = TITLE_LINE.exec(text) ?? [];

  if (line !== undefined && line === TITLE_LINE.exec(before)?.[0]) {
    return false;
  }

  const title = readTitle(text);

  if (title !== undefined && title === readTitle(before)) {
    return false;
  }

  const held = readVersion(before);
  const version = readVersion(text);

  return held.body !== version.body && !doShareSignOff([held, version]);
}

/**
 * List the times a record was signed off at, as written, for `canBeOrigin`.
 *
 * @param text - The record's text, frontmatter included.
 */
export function listSignOffTimes(text: string): string[] {
  // Each is the JSON of a `[by, at]` pair, so its time ends at `"]`.
  return [...(readStamp(text)?.signOffs ?? [])].map((signOff) =>
    signOff.slice(signOff.lastIndexOf(',"') + 2, -2)
  );
}

/**
 * Read a touched file as a record whose content left its path, or
 * `undefined` when the commit added it, when it was a stub already, or when
 * its content is still there, as `hasLeft` says.
 */
export function readDepartedRecord(
  file: TouchedFile
): DepartedRecord | undefined {
  const { after, before, path: filePath } = file;

  if (before === undefined || readStubTarget(before) !== undefined) {
    return undefined;
  }

  const version = readVersion(before);

  if (after === undefined) {
    return { isSignOffGone: true, path: filePath, target: undefined, version };
  }

  const now = readVersion(after);
  const target = readStubTarget(after);

  return hasVersionLeft({ after: now, before: version })
    ? {
        isSignOffGone: target === undefined && !doShareSignOff([version, now]),
        path: filePath,
        target,
        version,
      }
    : undefined;
}

/**
 * Whether a stub's `superseded_by` names a path, read from the stub's folder,
 * or, with a leading `/`, from any folder above the stub, since which of them
 * is the bundle's root isn't known here.
 */
function doesStubName(params: {
  /** The path from the repo root. @example "kb/b.md" */
  filePath: string;

  /** The stub's path from the repo root. @example "kb/a.md" */
  stubPath: string;

  /** Its `superseded_by`, as written. @example "/b.md" */
  target: string;
}): boolean {
  const { filePath, stubPath, target } = params;
  const named = decodePath(splitSuffix(target).value);
  const folder = path.posix.dirname(stubPath);
  const names = folder.split("/");
  const folders = named.startsWith("/")
    ? [".", ...names.map((_name, index) => names.slice(0, index + 1).join("/"))]
    : [folder];

  return folders.some(
    (root) => toPathKey(path.posix.join(root, named)) === toPathKey(filePath)
  );
}

/** Whether two versions hold one sign-off, the same `by` and `at`. */
function doShareSignOff(
  versions: readonly [RecordVersion, RecordVersion]
): boolean {
  const [one, other] = versions.map(({ stamp }) => stamp?.signOffs);

  return [...(one ?? [])].some((signOff) => other?.has(signOff));
}

/** `hasLeft`, of two versions already read. */
function hasVersionLeft(params: {
  /** The file there now. @example `readVersion("---…")` */
  after: RecordVersion;

  /** The record. @example `readVersion("---…")` */
  before: RecordVersion;
}): boolean {
  const { after, before } = params;

  return after.body !== before.body || !doShareSignOff([before, after]);
}

/** Judge one record as a candidate, in a list, or none when it isn't. */
function judgeCandidate(params: {
  /** The record's path after the commit. @example "kb/b.md" */
  filePath: string;

  /** The record that left. @example `{ path: "kb/a.md", … }` */
  record: DepartedRecord;

  /** The record the commit brought. @example `readVersion("---…")` */
  version: RecordVersion;
}): Candidate[] {
  const { filePath, record, version } = params;
  const { target, version: before } = record;
  const isNamed =
    target !== undefined &&
    doesStubName({ filePath, stubPath: record.path, target });
  const isSameGenerated =
    version.stamp !== undefined &&
    version.stamp.generated !== NO_GENERATED &&
    version.stamp.generated === before.stamp?.generated;
  const isUnsigned = [version, before].some(
    ({ stamp }) => stamp?.signOffs.size === 0
  );

  return doShareSignOff([version, before]) ||
    (isNamed && isSameGenerated && isUnsigned)
    ? [
        {
          isNamed,
          isSameGenerated,
          isSameText: version.body !== "" && version.body === before.body,
          isSameTitle:
            version.title !== undefined && version.title === before.title,
          record,
        },
      ]
    : [];
}

/** Read a record's title, if it has one. */
function readTitle(text: string): string | undefined {
  const block = splitFrontmatter(text);

  if (block === undefined) {
    return undefined;
  }

  const doc = parseFrontmatter(block.text);

  return readText(
    readField({ doc, key: FRONTMATTER_KEYS.title, map: doc.contents })
  );
}

/**
 * Read what is compared of a version of a record, each sign-off in Unicode's
 * composed form, as `isSameActor` compares them.
 */
function readVersion(text: string): RecordVersion {
  const stamp = readStamp(text);

  return {
    body: normalizeBody(readBody(text)),
    stamp: stamp && {
      generated: stamp.generated,
      signOffs: new Set([...stamp.signOffs].map(normalizeActor)),
    },
    title: readTitle(text),
  };
}
