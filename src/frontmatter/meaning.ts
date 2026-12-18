/*
 * Guards on what a frontmatter means, rather than how it is written.
 *
 * - `findAmbiguity` refuses a frontmatter before any edit when its meaning
 *   isn't clear: an unresolved alias, an anchor set twice, or two keys that
 *   mean the same.
 *
 * - `checkMeaning` refuses an edited result that isn't valid YAML, or
 *   doesn't parse to the original plus the intended changes.
 */

import { isDeepStrictEqual } from "node:util";
import {
  type Document,
  isNode,
  isScalar,
  isSeq,
  parseDocument,
  Scalar,
  stringify,
  visit,
  YAMLMap,
  YAMLSeq,
} from "yaml";

import { normalizeActor } from "../actor.ts";
import { DISPLAY_NAME_KEY } from "../display-name-rule.ts";
import { findUnreadableTag } from "./build-problems.ts";
import { isSameKey } from "./core-schema.ts";
import {
  describeRepeatedAnchor,
  describeUnresolvedAlias,
  describeYamlErrors,
  ENTRY_KEYS,
  findOwnEntry,
  type FindOwnEntryParams,
  findRepeatedAnchor,
  findUnresolvedAlias,
  type Frontmatter,
  FRONTMATTER_KEYS,
  parseFrontmatter,
  resolveAlias,
  type ResolveAliasParams,
} from "./shared.ts";
import { RECORD_STATUSES, type VerifyRecordParams } from "./types.ts";
import { isEmptyScalar, isNullScalar } from "./values.ts";

/**
 * What a null reads as in the meaning check, so it differs from an empty
 * string, which the failsafe schema would otherwise make it.
 */
const NULL_MEANING = Symbol("null");

/**
 * An escape double quotes write for anything but a `"`, which Prettier keeps
 * in double quotes.
 */
const OTHER_ESCAPE = /\\[^"]/u;

/** Why a record whose aliases resolve past the parser's limit is refused. */
export const TOO_MANY_ALIASES =
  "the frontmatter has too many aliases to check the edit";

/** What `checkMeaning` needs: the original and edited parses, who, and when. */
export type CheckMeaningParams = {
  /**
   * The frontmatter after the edits, parsed.
   *
   * @example `parseFrontmatter("status: stable")`
   */
  editedDoc: Frontmatter;
} & AddIntendedEntryParams;

/** What `createEntry` needs: who signs, their display name, and when. */
export type FormatEntryParams = Pick<
  VerifyRecordParams,
  "at" | "displayName" | "verifiedBy"
>;

/** What `addIntendedEntry` needs: the parse, who, when, and how. */
type AddIntendedEntryParams = {
  /**
   * Whether a first event goes in a one-item list, rather than bare, when
   * `verified` is absent or null.
   *
   * @example false
   */
  isList: boolean;

  /**
   * Whether a new event is appended, rather than the signer's latest
   * renewed, as `planVerifiedEdit` chose.
   *
   * @example true
   */
  shouldAppend: boolean;
} & Pick<FindOwnEntryParams, "doc"> &
  Pick<VerifyRecordParams, "at" | "displayName" | "verifiedBy">;

/** What `readKeyMeaning` needs: the key, and the document it's in. */
type ReadKeyMeaningParams = {
  /**
   * The key, which may be an alias or missing.
   *
   * @example `pair.key`
   */
  key: unknown;
} & Pick<ResolveAliasParams, "doc">;

/**
 * Check that the edited frontmatter means exactly what the edits intend: the
 * original, with a draft made stable and the signer's event appended or
 * renewed, every other event kept.
 *
 * - Exported for its own tests: no edit `verifyRecord` plans today reaches the
 *   mismatch, so it's checked directly.
 *
 * @returns why the edit is refused, or `undefined` when it means what's meant.
 */
export function checkMeaning(params: CheckMeaningParams): string | undefined {
  const { doc, editedDoc } = params;
  const intended = doc.clone();
  const status = intended.get(FRONTMATTER_KEYS.status, true);

  if (isScalar(status) && status.value === RECORD_STATUSES.draft) {
    status.value = RECORD_STATUSES.stable;
  }

  addIntendedEntry({ ...params, doc: intended });

  return compareMeaning({ editedDoc, intended });
}

/**
 * Check that the edited frontmatter is valid YAML that means the same as a
 * parsed copy of the original with the intended changes made to it, as
 * `checkMeaning` and `revokeRecord` build it.
 *
 * @returns why the edit is refused, or `undefined` when it means what's meant.
 */
export function compareMeaning(params: {
  /**
   * The frontmatter after the edits, parsed.
   *
   * @example `parseFrontmatter("status: draft")`
   */
  editedDoc: Frontmatter;

  /**
   * A copy of the original frontmatter, with the intended changes made.
   *
   * @example `parseFrontmatter("status: draft")`
   */
  intended: Document;
}): string | undefined {
  const { editedDoc, intended } = params;

  // A last check that no edit, whatever the layout, left the YAML broken.
  if (describeYamlErrors(editedDoc) !== undefined) {
    return "the edit would leave the frontmatter invalid YAML";
  }

  // Resolving aliases throws past the parser's limit, which guards against
  // alias bombs, so such a record is refused rather than ending the run.
  try {
    return isDeepStrictEqual(
      readMeaning(editedDoc.clone()),
      readMeaning(intended)
    )
      ? undefined
      : "the edit would change more than the status and the sign-off";
  } catch {
    return TOO_MANY_ALIASES;
  }
}

/**
 * Build the signer's new entry as a flow mapping of `by`, then `at`, then
 * the display name when there is one, which the edits re-lay as the
 * record's style asks.
 *
 * - Every value is double-quoted, so YAML reads an actor or a name in
 *   any script, with spaces, quotes, `#` or commas, back as written, and a
 *   timestamp as text, never a date.
 *
 * - The actor is written composed (NFC), as `isSameActor` compares it.
 */
export function createEntry(params: FormatEntryParams): YAMLMap {
  const { at, displayName, verifiedBy } = params;
  const entry = new YAMLMap();

  // Set one at a time, since `by` before `at` is the order records read in.
  entry.set(ENTRY_KEYS.by, toQuoted(normalizeActor(verifiedBy)));
  entry.set(ENTRY_KEYS.at, toQuoted(at));

  if (displayName !== undefined) {
    entry.set(DISPLAY_NAME_KEY, toQuoted(displayName));
  }

  entry.flow = true;

  return entry;
}

/**
 * Say why a frontmatter's meaning is ambiguous before any edit: an alias
 * whose anchor isn't set before it, an anchor set a second time, a tag YAML
 * 1.2's core schema can't read, or a mapping with two keys that mean the
 * same, such as an alias key repeating another, or `1` beside `"1"`.
 *
 * - `okf check` fails a record with any of these but keys that are the same
 *   only as text, such as `1` beside `"1"`, or `! 1` beside `1`.
 */
export function findAmbiguity(doc: Document): string | undefined {
  const unresolved = findUnresolvedAlias(doc);

  if (unresolved !== undefined) {
    return describeUnresolvedAlias(unresolved);
  }

  const repeated = findRepeatedAnchor(doc);

  if (repeated !== undefined) {
    return describeRepeatedAnchor(repeated.anchor);
  }

  const unreadableTag = findUnreadableTag(doc);

  if (unreadableTag !== undefined) {
    return unreadableTag;
  }

  try {
    return hasEqualKeys(doc)
      ? "the frontmatter has two keys that mean the same"
      : undefined;
  } catch {
    return TOO_MANY_ALIASES;
  }
}

/**
 * Whether two YAML texts mean the same, as written apart: each valid and
 * clear, and read alike by the YAML 1.2 core schema, as OKF reads it (§4),
 * and as text, by the failsafe schema, so a value quoted one way or another,
 * or not at all where it reads as text, counts as the same.
 *
 * @example `isSameMeaning({ left: "title: A", right: 'title: "A"' })` // true
 */
export function isSameMeaning(params: {
  /** One text. @example "title: A" */
  left: string;

  /** The other. @example 'title: "A"' */
  right: string;
}): boolean {
  const { left, right } = params;

  if (left === right) {
    return true;
  }

  const leftDoc = parseFrontmatter(left);
  const rightDoc = parseFrontmatter(right);

  if (
    [leftDoc, rightDoc].some(
      (doc) => doc.errors.length > 0 || findAmbiguity(doc) !== undefined
    )
  ) {
    return false;
  }

  try {
    return (
      isDeepStrictEqual(leftDoc.toJS(), rightDoc.toJS()) &&
      isDeepStrictEqual(readCore(left), readCore(right))
    );
  } catch {
    // The parser refuses to expand an alias used too many times.
    return false;
  }
}

/**
 * Make a quoted scalar of the text given, in the quotes Prettier leaves as
 * they are, so a hook that runs both never flips it.
 *
 * - Double quotes, unless the text holds a `"` and nothing else double
 *   quotes would escape, such as `\`, a tab or a line break; then single
 *   quotes, as Prettier's YAML printer rewrites `"A \"word\""`.
 */
export function toQuoted(text: string): Scalar {
  const scalar = new Scalar(text);

  scalar.type = Scalar.QUOTE_DOUBLE;

  if (text.includes('"') && !OTHER_ESCAPE.test(writeQuoted(scalar))) {
    scalar.type = Scalar.QUOTE_SINGLE;
  }

  return scalar;
}

/**
 * Write text as a quoted value on one line, as `toQuoted` picks its quotes.
 *
 * - A line break is written as `\n`: yaml folds a long double-quoted value
 *   onto lines of its own, unindented, which a key's value can't be.
 */
export function writeQuoted(text: Scalar | string): string {
  return stringify(typeof text === "string" ? toQuoted(text) : text, {
    doubleQuotedMinMultiLineLength: Number.POSITIVE_INFINITY,
    lineWidth: 0,
  }).trimEnd();
}

/**
 * Append or renew the signer's event in a parsed copy of the frontmatter, as
 * the meaning check expects to find it.
 *
 * - A renewal finds the signer's latest event with `findOwnEntry`, which
 *   picks it as the edit does, so a disagreement only refuses; it takes
 *   the display name given, or loses its own when none is.
 */
function addIntendedEntry(params: AddIntendedEntryParams): void {
  const { at, displayName, doc, isList, shouldAppend, verifiedBy } = params;
  const ownEntry = findOwnEntry({ doc, verifiedBy });

  if (!shouldAppend && ownEntry !== undefined) {
    const atNode = ownEntry.get(ENTRY_KEYS.at, true);

    if (isScalar(atNode)) {
      atNode.value = at;
    } else {
      ownEntry.set(ENTRY_KEYS.at, at);
    }

    if (displayName === undefined) {
      ownEntry.delete(DISPLAY_NAME_KEY);
    } else {
      ownEntry.set(DISPLAY_NAME_KEY, displayName);
    }

    return;
  }

  const entry = createEntry({ at, displayName, verifiedBy });
  const verified = doc.get(FRONTMATTER_KEYS.verified, true);

  if (isSeq(verified)) {
    verified.add(entry);
  } else if (
    verified === undefined ||
    (isScalar(verified) && isEmptyScalar(verified))
  ) {
    const list = new YAMLSeq();

    list.items = [entry];
    doc.set(FRONTMATTER_KEYS.verified, isList ? list : entry);
  } else {
    const list = new YAMLSeq();

    list.items = [verified, entry];
    doc.set(FRONTMATTER_KEYS.verified, list);
  }
}

/**
 * Whether any mapping in a document has two keys that mean the same: the
 * same as the meaning check reads them, as text, or under YAML 1.2's core
 * schema, as `okf check` does, aliases followed for both.
 *
 * - Keys the same as text, such as `1` and `"1"`, would collapse into one in
 *   the meaning check, so a change to either could go unseen.
 */
function hasEqualKeys(doc: Document): boolean {
  let isFound = false;

  visit(doc, {
    Map(_key, map) {
      const keys = map.items.map(({ key }) => ({
        meaning: readKeyMeaning({ doc, key }),
        resolved: resolveAlias({ doc, node: key }),
      }));

      isFound = keys.some((key, index) =>
        keys
          .slice(index + 1)
          .some(
            (other) =>
              isDeepStrictEqual(key.meaning, other.meaning) ||
              isSameKey({ key: key.resolved, other: other.resolved })
          )
      );

      return isFound ? visit.BREAK : undefined;
    },
  });

  return isFound;
}

/** Read YAML by the YAML 1.2 core schema, as OKF reads it (§4). */
function readCore(text: string): unknown {
  return parseDocument(text, { schema: "core" }).toJS();
}

/**
 * Read what a key means, with its alias resolved and a null or missing key
 * read as null, so two spellings of one key compare equal.
 */
function readKeyMeaning(params: ReadKeyMeaningParams): unknown {
  const resolved = resolveAlias({ doc: params.doc, node: params.key });

  if (!isNode(resolved) || (isScalar(resolved) && isNullScalar(resolved))) {
    return NULL_MEANING;
  }

  return resolved.toJS(params.doc, { mapAsMap: true });
}

/**
 * Read what a throwaway copy of a document means, for the meaning check:
 * nulls kept apart from empty text, and collection keys kept as keys.
 */
function readMeaning(doc: Document): unknown {
  // Marks the document in place, so pass a copy that can be thrown away.
  visit(doc, {
    Scalar(_key, node) {
      if (isNullScalar(node)) {
        node.value = NULL_MEANING;
      }
    },
  });

  return doc.toJS({ mapAsMap: true });
}
