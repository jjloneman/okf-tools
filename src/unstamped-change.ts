/*
 * `T006`: a signed-off record whose content changed since the base branch
 * with no re-stamp, so it still reads as signed off.
 *
 * - The content is the body, and every frontmatter key that
 *   `content-keys.ts` counts.
 *
 * - The base copy is the one `record-bases.ts` chose, so a record moved or
 *   swapped is judged against the base record its sign-off came from,
 *   wherever that was.
 *
 * - A path that only follows its file is link repair, not a change (§5.2),
 *   wherever either of two reads finds the file: `T007` and `T008`'s, since
 *   the record's newest re-stamp, and `branch-moves.ts`'s, since the base.
 */

import type { RuleHit } from "./check-engine.ts";

import { listOrigins } from "./branch-moves.ts";
import { type CheckedFile, readNodeLine } from "./check-file.ts";
import {
  type ContentMoves,
  listChangedKeys,
  NO_MOVES,
} from "./content-keys.ts";
import { isFootnoteFollow } from "./footnote-follow.ts";
import { toTerminalLine } from "./output.ts";
import { type ParsedFile, readParsed, withConcept } from "./spec-readers.ts";
import {
  isSameBody,
  listHeldSignOffs,
  readBaseFile,
  readBody,
  readChangedAt,
} from "./trust-events.ts";

/** Joins names as English does, such as "a, b and c". */
const LIST_FORMAT = new Intl.ListFormat("en-US", { type: "conjunction" });

/** How many changed keys a message names before it counts the rest. */
const MAX_NAMED_KEYS = 6;

/** How long a key's name can be in a message, in characters. */
const MAX_KEY_LENGTH = 40;

/**
 * Fail a record whose content changed since the base while a sign-off the
 * base already held is still current, so it looks as if it covers the change.
 *
 * - A trivial edit to the body, formatting, whitespace or link repair, isn't
 *   a change, since OKF v0.3 §5.2 keeps `generated.at` for one, by
 *   `isTrivialEdit`, nor is a footnote that follows its source, by
 *   `footnote-follow.ts`.
 *
 * - A sign-off made on the branch came after the change, so it covers it.
 *
 * - Whether `generated.at` changed doesn't matter, only whether the old
 *   sign-off still counts: a re-stamp to a time before it, or a removed or
 *   unreadable one, leaves it current.
 *
 * - Line endings read as LF, so a checkout that writes CRLF doesn't read as
 *   a change.
 */
export function checkUnstampedChange(file: CheckedFile): RuleHit[] {
  return withConcept(file, (parsed) => {
    const base = readBaseFile(file);
    const events = base === undefined ? [] : listHeldSignOffs({ base, parsed });

    if (base === undefined || events.length === 0) {
      return [];
    }

    const keys = listChangedFields({ base, file });
    const isBodyChanged =
      !isSameBody({ base: base.text, text: file.text }) &&
      !isFollowingSources({ base, parsed });

    if (!isBodyChanged && keys?.length === 0) {
      return [];
    }

    const changed = describeChanges({ isBodyChanged, keys });
    const unread =
      file.moves?.isIncomplete === true
        ? "; git couldn't say where every file it names went, so first check that the change isn't only a path that follows one"
        : "";

    return events.map(({ at, by }) => ({
      line: readNodeLine({ file, node: readChangedAt(parsed) }),
      message: `${changed} changed since the base branch beyond formatting, whitespace and link repair, but ${by}'s sign-off at ${at}, from before the change, still counts${unread}; re-stamp generated with okf touch, and sign it off again`,
    }));
  });
}

/**
 * List the frontmatter keys of a record whose content changed since its base
 * copy, sorted, or `undefined` when they can't be compared key by key.
 */
export function listChangedFields(params: {
  /** Its base copy. @example `readBaseFile(file)` */
  base: CheckedFile;

  /** The record. @example `readCheckedFile({ … })` */
  file: CheckedFile;
}): string[] | undefined {
  const { base, file } = params;

  return listChangedKeys({
    after: file,
    before: base,
    moves: readMoves(file),
  });
}

/**
 * Name frontmatter keys in a message, such as "description and sources".
 *
 * - A key is the record's own text, so it goes on one line with no control
 *   characters, and a long name, or a long list, is cut.
 */
export function nameKeys(params: {
  /**
   * Sets each name apart, or nothing to write it as it is.
   *
   * @example `formatOwnText`
   */
  format?: (key: string) => string;

  /** The keys, sorted. @example `["description", "sources"]` */
  keys: readonly string[];
}): string {
  const { format = String, keys } = params;
  const named = keys.slice(0, MAX_NAMED_KEYS).map((key) => {
    const line = toTerminalLine(key);

    return format(
      line.length > MAX_KEY_LENGTH ? `${line.slice(0, MAX_KEY_LENGTH)}…` : line
    );
  });
  const rest = keys.length - named.length;

  return LIST_FORMAT.format(rest === 0 ? named : [...named, `${rest} more`]);
}

/** Name what changed in a record, opening a sentence. */
function describeChanges(params: {
  /** Whether its body changed. @example true */
  isBodyChanged: boolean;

  /**
   * The keys that changed, or `undefined` when they can't be compared.
   *
   * @example `["description"]`
   */
  keys: readonly string[] | undefined;
}): string {
  const { isBodyChanged, keys } = params;

  if (keys === undefined) {
    return isBodyChanged ? "the body and the frontmatter" : "the frontmatter";
  }

  if (keys.length === 0) {
    return "the body";
  }

  const named = `the ${nameKeys({ keys })} in its frontmatter`;

  return isBodyChanged ? `the body, and ${named},` : named;
}

/**
 * Say whether a record's body differs from its base copy's only by trivial
 * edits and by footnotes that follow their sources.
 */
function isFollowingSources(params: {
  /** The base copy. @example `readBaseFile(file)` */
  base: CheckedFile;

  /** The record. @example `readParsed(file)` */
  parsed: ParsedFile;
}): boolean {
  const { base, parsed } = params;
  const { file } = parsed;
  const before = readParsed(base);
  const { listRenames, listSplits } = readMoves(file);

  return (
    before !== undefined &&
    isFootnoteFollow({
      after: { body: readBody(file.text), parsed },
      before: { body: readBody(base.text), parsed: before },
      listOrigins: (filePath) => [
        ...listRenames(filePath),
        ...listSplits(filePath),
      ],
    })
  );
}

/**
 * Read where the files a record names went: on the branch, and since its
 * newest re-stamp or sign-off, which may be older than the branch.
 */
function readMoves(file: CheckedFile): ContentMoves {
  const { filePath, moves = NO_MOVES, readUnseenCommits } = file;
  const seen = listOrigins({ commits: readUnseenCommits(filePath) });

  return {
    ...moves,
    listRenames: (each) => [
      ...moves.listRenames(each),
      ...seen.listRenames(each),
    ],
    listSplits: (each) => [...moves.listSplits(each), ...seen.listSplits(each)],
  };
}
