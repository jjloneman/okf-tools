/*
 * Finds the frontmatter values written unquoted that the `text-quoted` and
 * `trust-quoted` house rules ask to quote, and quotes them, for `okf check`
 * and `okf check --fix`.
 *
 * - `text-quoted` covers the top-level `title` and `description`, since an
 *   unquoted one may read as a number, a boolean or a null (§4, §11.2), or
 *   break the YAML.
 *
 * - It covers a `title` or `description` in a `sources` entry only when a
 *   ` #` cuts it short, which loses text whatever the value looks like.
 *
 * - The fix leaves a value a ` #` cuts short as it is, since it can't tell a
 *   comment from text the writer meant to keep, and quoting what's left would
 *   make the loss look intended.
 *
 * - `trust-quoted` covers `by` and `at` in `generated` and in each `verified`
 *   event, a bare mapping or a list, as `okf verify` and `okf touch` write
 *   them.
 *
 * - A value is unquoted when it's a plain scalar; a block scalar and either
 *   quote style read as written, and a null or empty value reads as absent
 *   (§11.2), so none is reported.
 *
 * - The fix replaces each value's own text by the parser's positions, one at
 *   a time, so a value it refuses never blocks another, and checks that the
 *   frontmatter means the same by the YAML 1.2 core schema and as text.
 */

import { isMap, isScalar, isSeq, Scalar } from "yaml";

import { splitFrontmatter } from "./fence.ts";
import { findAmbiguity, isSameMeaning } from "./meaning.ts";
import { LF } from "./position.ts";
import {
  ENTRY_KEYS,
  FRONTMATTER_KEYS,
  isPlaced,
  parseFrontmatter,
  type Placed,
  type TextParams,
} from "./shared.ts";
import { applyEdits, type TextEdit, writeScalar } from "./text-edit.ts";
import { isNullScalar, readString } from "./values.ts";

/** What quoting a record did: its text, and each value it left alone. */
export type QuoteResult = {
  /**
   * Why each value left unquoted was, naming it.
   *
   * @example ["`title` carries an anchor or a tag; quote it by hand"]
   */
  refusals: string[];

  /**
   * The record's text, each value it could quote quoted.
   *
   * @example `"---\ntitle: \"A\"\n---\n"`
   */
  text: string;
};

/** Which values to quote: `title` and `description`, the stamps, or both. */
export type QuoteTargets = {
  /**
   * Whether to quote the top-level `title` and `description`, and report one
   * in a `sources` entry that a ` #` cuts short.
   *
   * @example true
   */
  shouldQuoteText: boolean;

  /**
   * Whether to quote `by` and `at` in `generated` and each `verified` event.
   *
   * @example true
   */
  shouldQuoteTrust: boolean;
};

/** What `findUnquoted` finds: a value written unquoted, and where. */
export type UnquotedValue = {
  /**
   * Whether a ` #` cuts the text short, so YAML reads part of it as a
   * comment; always `false` for a stamp's `by` or `at`.
   *
   * @example false
   */
  isCutShort: boolean;

  /**
   * The key the value sits under.
   *
   * @example "title"
   */
  key: string;

  /**
   * The value's node.
   *
   * @example `doc.get("title", true)`
   */
  node: Placed<Scalar>;
};

/**
 * The blanks and line breaks between a value's end and a `#`, by YAML's own
 * whitespace, since a `#` after any other character is text.
 */
const GAP_BEFORE_HASH = /^[\t\n\r ]+(?=#)/u;

/** The key of the list of sources, whose entries hold a `title` too. */
const SOURCES_KEY = "sources";

/** Why a record whose frontmatter can't be read safely isn't quoted. */
const UNREADABLE =
  "the frontmatter isn't valid, unambiguous YAML, so no value was quoted";

/** The keys a trust stamp's values sit under. */
const STAMP_KEYS: readonly string[] = [ENTRY_KEYS.by, ENTRY_KEYS.at];

/** The keys `text-quoted` covers, at the top level and in a source. */
const TEXT_KEYS: readonly string[] = [
  FRONTMATTER_KEYS.title,
  FRONTMATTER_KEYS.description,
];

/**
 * Find the values written unquoted that the rules asked for, in file order,
 * each with its key's name and whether a ` #` cuts it short.
 */
export function findUnquoted(
  params: {
    /**
     * The frontmatter's top-level mapping, if it is one.
     *
     * @example `parseFrontmatter(text).contents`
     */
    map: unknown;
  } & QuoteTargets &
    TextParams
): UnquotedValue[] {
  const { map, shouldQuoteText, shouldQuoteTrust, text } = params;

  if (!isMap(map)) {
    return [];
  }

  return map.items.flatMap(({ key, value }) => {
    const name = readString(key);

    if (shouldQuoteText && name !== undefined && TEXT_KEYS.includes(name)) {
      return readPlain({ key: name, node: value }).map((found) => ({
        ...found,
        isCutShort: isCutShort({ node: found.node, text }),
      }));
    }

    if (shouldQuoteText && name === SOURCES_KEY) {
      return readEntries({ keys: TEXT_KEYS, value })
        .filter(({ node }) => isCutShort({ node, text }))
        .map((found) => ({ ...found, isCutShort: true }));
    }

    if (
      shouldQuoteTrust &&
      (name === FRONTMATTER_KEYS.generated ||
        name === FRONTMATTER_KEYS.verified)
    ) {
      return readEntries({ keys: STAMP_KEYS, value });
    }

    return [];
  });
}

/**
 * Quote each value the rules asked for that's written unquoted, keeping
 * everything else byte for byte.
 *
 * - A value is left as it is, with why, when a ` #` cuts its text short, when
 *   it carries an anchor or a tag, or when quoting would change what it means,
 *   such as `title: 1.0`, which the YAML 1.2 core schema reads as a number
 *   (§4).
 *
 * - A record with no frontmatter, or one that isn't valid or clear YAML,
 *   is left as it is with one refusal, as `formatRecord` refuses it.
 */
export function quoteRecord(
  params: {
    /**
     * The record's text, frontmatter included.
     *
     * @example `"---\ntitle: A\n---\n"`
     */
    text: string;
  } & QuoteTargets
): QuoteResult {
  const { text: recordText } = params;
  const block = splitFrontmatter(recordText);
  const doc = block === undefined ? undefined : parseFrontmatter(block.text);

  if (
    block === undefined ||
    doc === undefined ||
    doc.errors.length > 0 ||
    findAmbiguity(doc) !== undefined
  ) {
    return { refusals: [UNREADABLE], text: recordText };
  }

  const { text } = block;
  const refusals: string[] = [];
  const edits: TextEdit[] = [];

  // Each edit is checked alone against the original, so one that would
  // change a meaning is refused without holding back the others.
  for (const { isCutShort: isCut, key, node } of findUnquoted({
    ...params,
    map: doc.contents,
    text,
  })) {
    const value = String(node.value);
    const edit = writeScalar({ isQuoted: true, node, text, value });

    if (isCut) {
      refusals.push(
        `a \` #\` cuts \`${key}: ${value}\` short, since YAML reads what follows as a comment; quote the whole text by hand, or only the value if the rest is a comment`
      );
    } else if (node.anchor !== undefined || node.tag !== undefined) {
      refusals.push(`\`${key}\` carries an anchor or a tag; quote it by hand`);
    } else if (
      isSameMeaning({ left: text, right: applyEdits({ edits: [edit], text }) })
    ) {
      edits.push(edit);
    } else {
      refusals.push(
        `\`${key}: ${value}\` reads as something other than text unquoted, such as a number, a boolean or a null, so quoting it would change it; quote it by hand if text was meant (§4)`
      );
    }
  }

  // Edits that each keep the meaning keep it together, since each replaces
  // only its own value and none overlaps another.
  return {
    refusals,
    text: [
      recordText.slice(0, block.start),
      applyEdits({ edits, text }),
      recordText.slice(block.end),
    ].join(""),
  };
}

/**
 * Whether a ` #` cuts a plain value short, so YAML reads part of what may be
 * its text as a comment.
 *
 * - The parser gives the value a comment that starts on its line or on an
 *   indented line below it, but not one at its key's column, which belongs to
 *   the next key.
 *
 * - It gives it a comment after a flow mapping's comma too, which cuts
 *   nothing, so only blanks may stand between the value and the `#`.
 *
 * - It gives it no comment on a line indented with a tab, so that line is
 *   read from the text.
 *
 * - A comment before the value, as in `title: #12 fix` with the rest wrapped
 *   below, loses the start of the text the same way.
 */
function isCutShort(
  params: {
    /** The value's node. @example `doc.get("title", true)` */
    node: Placed<Scalar>;
  } & TextParams
): boolean {
  const { node, text } = params;

  if (typeof node.commentBefore === "string") {
    return true;
  }

  const [gap] = GAP_BEFORE_HASH.exec(text.slice(node.range[1])) ?? [];

  return (
    gap !== undefined &&
    (typeof node.comment === "string" ||
      gap.slice(gap.lastIndexOf(LF)).includes("\t"))
  );
}

/**
 * Read the plain values under some keys of an entry: a mapping, or a list of
 * them.
 */
function readEntries(params: {
  /** The keys to read. @example ["by", "at"] */
  keys: readonly string[];

  /** The entry, or the list. @example `map.get("verified", true)` */
  value: unknown;
}): UnquotedValue[] {
  const { keys, value } = params;
  const entries: unknown[] = isSeq(value) ? value.items : [value];

  return entries.flatMap((entry) =>
    isMap(entry)
      ? entry.items.flatMap(({ key, value: node }) => {
          const name = readString(key);

          return name !== undefined && keys.includes(name)
            ? readPlain({ key: name, node })
            : [];
        })
      : []
  );
}

/** Read a value as one to quote, when it's a plain scalar holding a value. */
function readPlain(params: {
  /** The key it sits under. @example "title" */
  key: string;

  /** The value's node. @example `pair.value` */
  node: unknown;
}): UnquotedValue[] {
  const { key, node } = params;

  return isScalar(node) &&
    isPlaced(node) &&
    node.type === Scalar.PLAIN &&
    !isNullScalar(node)
    ? [{ isCutShort: false, key, node }]
    : [];
}
