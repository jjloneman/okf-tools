/*
 * Whether two versions of a workflow or an action's metadata file differ only
 * in where an action is pinned within one major version, so an action bump
 * that can't make a record's claim wrong doesn't make `T007` report.
 *
 * - Only a job's or a step's own `uses` counts, found by parsing both
 *   versions as YAML, so a `uses:` line in a script's text, or an input
 *   named `uses`, is compared exactly, as every other line is.
 *
 * - A commit SHA's version is read from the comment after it, `# vX.Y.Z` or
 *   `# <name>@<version>`, and a tag's from the tag itself. Anything else,
 *   such as a branch, a prerelease or a SHA with no comment, can't be read,
 *   so its change still counts.
 *
 * - A version stays in its major as npm's caret range reads one, by its
 *   left-most number that isn't zero, so a 0.x minor bump still counts.
 *
 * - A change in how the action is pinned still counts: a SHA to a tag, a tag
 *   to a SHA, or a tag to one with more or fewer numbers, such as `v7.0.1`
 *   to `v7`, which moves with each release.
 */

import { isMap, isScalar, isSeq, LineCounter, parseDocument } from "yaml";

/** A `uses:` line, as what it pins and how. */
type PinLine = {
  /** The action, before its `@`. @example "actions/checkout" */
  action: string;

  /** The comment after it, or `undefined`. @example "v7.0.1" */
  comment: string | undefined;

  /** The line up to the action, its quote included. @example "  - uses: " */
  lead: string;

  /** What it's pinned to, after the `@`. @example "v7" */
  ref: string;
};

/** A version as a pin gives it. */
type PinVersion = {
  /** What a comment's `<name>@` names, or "" for none. @example "setup" */
  name: string;

  /** Its numbers, with no `v`. @example "7.0.1" */
  numbers: string;
};

/**
 * A workflow, which GitHub reads from one folder alone, or an action's
 * metadata file, which may be in any.
 */
const WORKFLOW_PATH =
  /^\.github\/workflows\/[^/]+\.ya?ml$|(?:^|\/)action\.ya?ml$/u;

/** A `uses:` line with a ref, and nothing after it but a comment. */
const USES_LINE = new RegExp(
  [
    String.raw`^(?<lead>\s*(?:-\s+)?uses:\s+(?<quote>["']?))`,
    String.raw`(?<action>[^\s"'#@]+)@(?<ref>[^\s"'#]+)\k<quote>`,
    String.raw`(?:\s+#(?<comment>.*))?\s*$`,
  ].join(""),
  "u"
);

/** A full commit SHA, in git's SHA-1 or SHA-256 format. */
const COMMIT_SHA = /^(?:[\da-f]{40}|[\da-f]{64})$/iu;

/** A version alone, maybe after a name, as jj-kit's pins give it. */
const VERSION = /^(?:(?<name>\S+)@)?v?(?<numbers>\d+(?:\.\d+){0,2})$/u;

/** How many numbers a whole version has: major, minor and patch. */
const WHOLE_VERSION_LENGTH = 3;

/**
 * Say whether two versions of a workflow or action file differ only in the
 * refs and version comments of actions that stay in the same major version.
 *
 * - Two versions with the same text differ in nothing, so they pass too.
 */
export function isPinOnlyChange(params: {
  /** The later version's text. @example "on: push …" */
  after: string;

  /** The earlier version's text. @example "on: push …" */
  before: string;
}): boolean {
  const { after, before } = params;
  const now = after.split("\n");
  const was = before.split("\n");

  if (now.length !== was.length) {
    return false;
  }

  const changed = now.flatMap((line, index) =>
    line === was[index] ? [] : [index]
  );

  if (changed.length === 0) {
    return true;
  }

  const usesNow = listUsesLines(after);
  const usesThen = listUsesLines(before);

  return changed.every(
    (index) =>
      usesNow.has(index) &&
      usesThen.has(index) &&
      isSameMajorPin({
        after: readPinLine(String(now[index])),
        before: readPinLine(String(was[index])),
      })
  );
}

/**
 * Say whether a path names a workflow or an action's metadata file, whose
 * `uses` GitHub reads.
 *
 * @param filePath - The path, from the repo root.
 */
export function isWorkflowPath(filePath: string): boolean {
  return WORKFLOW_PATH.test(filePath);
}

/**
 * Say whether a `uses:` line still pins the same action, the same way, to
 * the same major version, or `false` when either version can't be read.
 */
function isSameMajorPin(params: {
  /** The later line. @example `{ action, comment, lead, ref }` */
  after: PinLine | undefined;

  /** The earlier line. @example `{ action, comment, lead, ref }` */
  before: PinLine | undefined;
}): boolean {
  const { after, before } = params;

  if (after === undefined || before === undefined) {
    return false;
  }

  if (after.action !== before.action || after.lead !== before.lead) {
    return false;
  }

  const isSha = COMMIT_SHA.test(after.ref);

  if (isSha !== COMMIT_SHA.test(before.ref)) {
    return false;
  }

  // A tag is its own version, so its comment says something else, such as a
  // linter's directive.
  if (!isSha && after.comment !== before.comment) {
    return false;
  }

  const now = readVersion(isSha ? after.comment : after.ref);
  const was = readVersion(isSha ? before.comment : before.ref);

  if (now === undefined || was === undefined) {
    return false;
  }

  if (now.name !== was.name) {
    return false;
  }

  const length = now.numbers.split(".").length;

  // A tag such as `v7` moves with each release, and `v7.0.1` shouldn't, so
  // going from one to the other changes how the action is pinned.
  if (!isSha && length !== was.numbers.split(".").length) {
    return false;
  }

  // Another commit under the same whole version is a tag that was moved, or
  // a comment nobody updated, so what the action now is can't be told.
  if (
    after.ref !== before.ref &&
    now.numbers === was.numbers &&
    length === WHOLE_VERSION_LENGTH
  ) {
    return false;
  }

  const major = readMajor(now.numbers);

  return major !== undefined && major === readMajor(was.numbers);
}

/**
 * List the lines, counted from 0, that a job's or a step's own `uses` value
 * starts on, or none when the text isn't one valid YAML document.
 *
 * @param text - The file's text.
 */
function listUsesLines(text: string): ReadonlySet<number> {
  const lineCounter = new LineCounter();
  const document = parseDocument(text, { lineCounter });

  if (document.errors.length > 0) {
    return new Set();
  }

  const jobs = document.get("jobs", true);
  const owners = isMap(jobs) ? jobs.items.map(({ value }) => value) : [];
  const steps = [...owners, document.get("runs", true)].flatMap((owner) => {
    const list = isMap(owner) ? owner.get("steps", true) : undefined;

    return isSeq(list) ? list.items : [];
  });

  return new Set(
    [...owners, ...steps].flatMap((owner) => {
      const uses = isMap(owner) ? owner.get("uses", true) : undefined;

      return isScalar(uses) && uses.range
        ? [lineCounter.linePos(uses.range[0]).line - 1]
        : [];
    })
  );
}

/**
 * Read what a version's major is, as npm's caret range does: its numbers up
 * to the left-most that isn't zero, so `0.2.1` is in `0.2`, or `undefined`
 * when all are zero.
 *
 * @param numbers - The version's numbers, such as `7.0.1`.
 */
function readMajor(numbers: string): string | undefined {
  const parts = numbers.split(".").map(Number);
  const index = parts.findIndex((part) => part !== 0);

  return index === -1 ? undefined : parts.slice(0, index + 1).join(".");
}

/**
 * Read a `uses:` line, or `undefined` when it has no ref, such as a local
 * path's, or has more than a comment after it.
 *
 * @param line - The line's text.
 */
function readPinLine(line: string): PinLine | undefined {
  const groups = USES_LINE.exec(line)?.groups;

  return groups === undefined
    ? undefined
    : {
        action: String(groups.action),
        comment: groups.comment?.trim(),
        lead: String(groups.lead),
        ref: String(groups.ref),
      };
}

/**
 * Read a version that stands alone, or `undefined` for anything else.
 *
 * @param text - A tag, or a comment with no `#`, such as `setup@0.2.0`.
 */
function readVersion(text: string | undefined): PinVersion | undefined {
  const groups = VERSION.exec(text ?? "")?.groups;

  return groups === undefined
    ? undefined
    : { name: groups.name ?? "", numbers: String(groups.numbers) };
}
