/*
 * Formats a record's frontmatter in place, for `okf check --fix`: sorts its
 * `tags`, rewrites a flow `tags` list as a block list, sorts its `sources` by
 * `id`, and orders its top-level keys, as the house rules a repo turned on
 * ask.
 *
 * - Each fix moves text by the positions the parser reports, so a value
 *   keeps its quotes and its style; nothing is serialized again.
 *
 * - `generated` and `verified` are never edited, so formatting a record never
 *   voids its sign-off, and every key, unknown and `x-` keys included, is
 *   kept.
 *
 * - The result is checked to mean what the original did, apart from the
 *   order of the tags, the sources and the keys, before it's returned.
 *
 * - Nothing here touches the file system or the clock.
 */

import { isDeepStrictEqual } from "node:util";
import { isMap } from "yaml";

import type { RecordVerification } from "./edit.ts";

import { findFenceProblem, splitFrontmatter } from "./fence.ts";
import { orderKeyNames, orderKeys, readKeyNames } from "./format-keys.ts";
import { sortSources, SOURCE_KEYS } from "./format-sources.ts";
import { compareTags, formatTags } from "./format-tags.ts";
import { findAmbiguity } from "./meaning.ts";
import { refuseLayout } from "./refuse.ts";
import {
  describeYamlErrors,
  type Frontmatter,
  FRONTMATTER_KEYS,
  parseFrontmatter,
} from "./shared.ts";
import { REFUSAL_KINDS } from "./types.ts";

/** What `formatRecord` needs: the record, and which fixes to make. */
export type FormatRecordParams = {
  /**
   * The top-level keys to put first, in this order, the others after them as
   * they were; `undefined` leaves the order alone.
   *
   * @example `["type", "title", "description"]`
   */
  keyOrder?: readonly string[] | undefined;

  /**
   * Whether to rewrite a flow `tags` list as a block list, one `- tag` per
   * line.
   *
   * @example true
   */
  shouldBlockTags: boolean;

  /**
   * Whether to sort `sources` by `id`, as `sources-sorted` reads them.
   *
   * @example true
   */
  shouldSortSources: boolean;

  /**
   * Whether to sort `tags` alphabetically, as `tags-sorted` reads them.
   *
   * @example true
   */
  shouldSortTags: boolean;

  /**
   * The record's text, frontmatter included.
   *
   * @example `"---\ntags: [b, a]\n---\n"`
   */
  text: string;
};

/** What a refusal of an unsupported layout tells the person to do instead. */
const HAND_EDIT_HINT = "fix the record by hand";

/**
 * Check that the formatted frontmatter means the original, its tags and its
 * sources sorted when asked, with its keys in the order asked.
 *
 * - The fixes are built to pass it; it's the net under them, so a layout
 *   they get wrong is refused rather than written with another meaning.
 *
 * @returns why it doesn't, or `undefined` when it does.
 */
export function checkFormatted(params: {
  /**
   * The record's frontmatter before it was formatted.
   *
   * @example `parseFrontmatter(text)`
   */
  doc: Frontmatter;

  /**
   * The frontmatter text after formatting, which is checked against the
   * original.
   *
   * @example "id: spec"
   */
  edited: string;

  /**
   * The top-level keys to put first, in order, or `undefined` to leave the
   * order alone.
   *
   * @example `["id", "tags"]`
   */
  keyOrder: readonly string[] | undefined;

  /** Whether `sources` was sorted by `id`. @example true */
  shouldSortSources: boolean;

  /** Whether `tags` was sorted. @example true */
  shouldSortTags: boolean;
}): string | undefined {
  const { doc, edited, keyOrder, shouldSortSources, shouldSortTags } = params;
  const editedDoc = parseFrontmatter(edited);

  if (editedDoc.errors.length > 0 || findAmbiguity(editedDoc) !== undefined) {
    return "the formatted frontmatter wouldn't be valid YAML";
  }

  try {
    return compareFormatted({
      doc,
      editedDoc,
      keyOrder,
      shouldSortSources,
      shouldSortTags,
    });
  } catch {
    // The parser refuses to expand an alias used too many times.
    return "the frontmatter uses an alias too many times to compare";
  }
}

/**
 * Format a record's frontmatter as asked: sort `tags`, rewrite a flow `tags`
 * list as a block list, sort `sources` by `id`, and order the top-level keys.
 *
 * - A fix with nothing to do leaves the text as it is.
 *
 * - The refusals `writeFields` makes guard it too: no frontmatter, YAML that
 *   isn't valid or whose meaning is ambiguous, a lone carriage return, and
 *   frontmatter that isn't a block mapping.
 *
 * - A `tags` list is refused when it holds anything but single values on one
 *   line each, an anchor, a tag, an alias, or a comment between its tags, or
 *   its key is quoted; the keys are refused when a comment line sits between
 *   two of them.
 *
 * - A `sources` list is refused when it's an alias or a flow list, carries
 *   an anchor or a tag, has a comment before, between or after its entries,
 *   or holds entries that don't all start at the same column, or an entry
 *   that isn't a mapping with an `id`, carries an anchor, a tag or an alias,
 *   or ends in a line break.
 *
 * - Everything outside the moved text, line endings included, is kept byte
 *   for byte.
 */
export function formatRecord(params: FormatRecordParams): RecordVerification {
  const {
    keyOrder,
    shouldBlockTags,
    shouldSortSources,
    shouldSortTags,
    text: recordText,
  } = params;
  const block = splitFrontmatter(recordText);

  if (block === undefined) {
    return {
      isOk: false,
      kind: REFUSAL_KINDS.noFrontmatter,
      reason: findFenceProblem(recordText) ?? "no frontmatter block",
    };
  }

  const doc = parseFrontmatter(block.text);
  const inputProblem = describeYamlErrors(doc);

  if (inputProblem !== undefined) {
    return {
      isOk: false,
      kind: REFUSAL_KINDS.invalidYaml,
      reason: inputProblem,
    };
  }

  // YAML 1.2 ends a line at a lone carriage return, though the parser reads
  // it as text, so the positions could split a line other tools read whole.
  if (/\r(?!\n)/u.test(block.text)) {
    return refuseLayout({
      hint: HAND_EDIT_HINT,
      problem:
        "the frontmatter holds a carriage return that doesn't end a line",
    });
  }

  const ambiguity = findAmbiguity(doc);

  if (ambiguity !== undefined) {
    return refuseLayout({ hint: HAND_EDIT_HINT, problem: ambiguity });
  }

  if (!isMap(doc.contents) || doc.contents.flow === true) {
    return refuseLayout({
      hint: HAND_EDIT_HINT,
      problem: "the frontmatter isn't a block mapping",
    });
  }

  let text = block.text;

  if (shouldBlockTags || shouldSortTags) {
    const tagged = formatTags({ shouldBlockTags, shouldSortTags, text });

    if (!tagged.isOk) {
      return refuseLayout({ hint: HAND_EDIT_HINT, problem: tagged.reason });
    }

    text = tagged.value;
  }

  if (shouldSortSources) {
    const sorted = sortSources(text);

    if (!sorted.isOk) {
      return refuseLayout({ hint: HAND_EDIT_HINT, problem: sorted.reason });
    }

    text = sorted.value;
  }

  if (keyOrder !== undefined) {
    const ordered = orderKeys({ keyOrder, text });

    if (!ordered.isOk) {
      return refuseLayout({ hint: HAND_EDIT_HINT, problem: ordered.reason });
    }

    text = ordered.value;
  }

  const meaningProblem = checkFormatted({
    doc,
    edited: text,
    keyOrder,
    shouldSortSources,
    shouldSortTags,
  });

  if (meaningProblem !== undefined) {
    return refuseLayout({ hint: HAND_EDIT_HINT, problem: meaningProblem });
  }

  return {
    isOk: true,
    text: [
      recordText.slice(0, block.start),
      text,
      recordText.slice(block.end),
    ].join(""),
  };
}

/**
 * Compare the formatted frontmatter's meaning and key order with the
 * original's, as `checkFormatted` asks.
 *
 * @returns why they differ, or `undefined` when they don't.
 */
function compareFormatted(params: {
  /**
   * The frontmatter before it was formatted.
   *
   * @example `parseFrontmatter(text)`
   */
  doc: Frontmatter;

  /**
   * The frontmatter after it was formatted.
   *
   * @example `parseFrontmatter(edited)`
   */
  editedDoc: Frontmatter;

  /**
   * The top-level keys that should now come first, in order, or `undefined`
   * to expect the order unchanged.
   *
   * @example `["id", "tags"]`
   */
  keyOrder: readonly string[] | undefined;

  /** Whether `sources` should now be sorted by `id`. @example true */
  shouldSortSources: boolean;

  /** Whether `tags` should now be sorted. @example true */
  shouldSortTags: boolean;
}): string | undefined {
  const { doc, editedDoc, keyOrder, shouldSortSources, shouldSortTags } =
    params;

  // The frontmatter was checked to be a mapping, so it reads as an object.
  const original = doc.toJS() as Record<string, unknown>;
  const expected = { ...original };
  const tags = expected[FRONTMATTER_KEYS.tags];

  // The failsafe schema reads every single value as text, so a list whose
  // tags were all moved holds only strings.
  if (shouldSortTags && Array.isArray(tags)) {
    expected[FRONTMATTER_KEYS.tags] = [...(tags as string[])].sort(compareTags);
  }

  const sources = expected[SOURCE_KEYS.sources];

  // The sort refuses an entry that isn't a mapping with a single-value `id`,
  // so a list it sorted holds only those; `sort` is stable, as it is.
  if (shouldSortSources && Array.isArray(sources)) {
    expected[SOURCE_KEYS.sources] = [
      ...(sources as {
        /** The source's `id`. @example "spec" */
        id: string;
      }[]),
    ].sort((left, right) => compareTags(left.id, right.id));
  }

  const formatted = editedDoc.toJS() as Record<string, unknown>;

  // `isDeepStrictEqual` doesn't compare the order of an object's keys.
  if (!isDeepStrictEqual(formatted, expected)) {
    return "the formatted frontmatter would be read as something else";
  }

  // `Object.keys` lists a key such as `2024` first, so the order is read
  // from the mappings as written.
  return keyOrder === undefined ||
    isDeepStrictEqual(
      readKeyNames(editedDoc),
      orderKeyNames({ keyOrder, names: readKeyNames(doc) })
    )
    ? undefined
    : "the keys couldn't be put in order";
}
