/*
 * The source fix of `okf check --fix`: sorts a record's `sources` by `id`,
 * moving each entry's text, comments inside it included, as written.
 */

import {
  isAlias,
  isMap,
  isNode,
  isSeq,
  type Node,
  visit,
  type YAMLMap,
  type YAMLSeq,
} from "yaml";

import type { Outcome } from "../outcome.ts";

import { compareTags } from "./format-tags.ts";
import { findLineEnd, LF, readLineStart } from "./position.ts";
import {
  isPlaced,
  parseFrontmatter,
  type Placed,
  readNodeEnd,
} from "./shared.ts";
import { applyEdits, type TextEdit } from "./text-edit.ts";
import { readString, readTimestamp } from "./values.ts";

/** The key of a record's sources, and of the `id` that names each one. */
export const SOURCE_KEYS = { id: "id", sources: "sources" } as const;

/** A `sources` entry as written: its place, its text, and its `id`. */
type WrittenSource = {
  /**
   * The entry's `id`, as `sources-sorted` compares it.
   *
   * @example "spec"
   */
  id: string;

  /**
   * Where the entry's text starts and ends in the frontmatter.
   *
   * @example `{ end: 64, start: 12 }`
   */
  place: {
    /** The index just past the entry's text. @example 64 */
    end: number;

    /** The index where the entry's text starts. @example 12 */
    start: number;
  };

  /**
   * The entry exactly as written, from its first key to its last value.
   *
   * @example "id: spec"
   */
  raw: string;
};

/**
 * Sort a record's `sources` by `id`, moving each entry's text, comments
 * inside it included, as written.
 *
 * - The entries must all start at the same column, so an entry's later
 *   lines keep their indent wherever it lands.
 */
export function sortSources(text: string): Outcome<string> {
  const map = parseFrontmatter(text).contents as YAMLMap;
  const pair = map.items.find(
    ({ key }) => readString(key) === SOURCE_KEYS.sources
  );
  const seq = pair?.value;

  // The rules read through an alias, but its list is written elsewhere.
  if (isAlias(seq)) {
    return { isOk: false, reason: "`sources` is an alias" };
  }

  // A single value or an empty list has no order to fix.
  if (!isSeq(seq) || seq.items.length === 0) {
    return { isOk: true, value: text };
  }

  if (seq.flow === true) {
    return { isOk: false, reason: "`sources` is a flow list" };
  }

  const sources = readWrittenSources({
    keyEnd: readNodeEnd(pair?.key),
    seq: seq as Placed<YAMLSeq>,
    text,
  });

  if (!sources.isOk) {
    return sources;
  }

  const sorted = [...sources.value].sort((left, right) =>
    compareTags(left.id, right.id)
  );

  // Each entry's place takes the entry that sorts there; `slice` pairs them
  // up with no index that could miss.
  const edits = sources.value.flatMap(({ place }, index) =>
    sorted.slice(index, index + 1).map(({ raw }): TextEdit => ({
      end: place.end,
      start: place.start,
      text: raw,
    }))
  );

  return { isOk: true, value: applyEdits({ edits, text }) };
}

/** Whether a node, or any node inside it, is an alias or has an anchor. */
function hasAnchorOrAlias(node: Node): boolean {
  let isFound = false;

  visit(node, (_key, inner) => {
    if (isAlias(inner) || (isNode(inner) && inner.anchor !== undefined)) {
      isFound = true;

      return visit.BREAK;
    }

    return undefined;
  });

  return isFound;
}

/**
 * Whether a comment follows a list's last entry, on its line or on an
 * indented line below it, where it would stay as another entry moved in.
 *
 * - A comment at the left edge heads the next top-level key, so it stays.
 */
function hasTrailingComment(params: {
  /** The index just past the list's last entry. @example 9 */
  index: number;

  /** The frontmatter text. @example "tags: [a]" */
  text: string;
}): boolean {
  const { index, text } = params;
  const [rest = "", ...below] = text.slice(index).split(LF);
  const next = below.find((line) => line.trim() !== "");

  return rest.includes("#") || (next !== undefined && /^[\t ]+#/u.test(next));
}

/**
 * Read each entry of a `sources` list as written, refusing a list whose
 * entries can't be moved as they are.
 */
function readWrittenSources(params: {
  /** The index where the `sources` key ends, before its entries. @example 12 */
  keyEnd: number;

  /**
   * The `sources` list, with where it sits in the text.
   *
   * @example `{ items: [], range: [8, 40, 40] }`
   */
  seq: Placed<YAMLSeq>;

  /** The frontmatter text. @example `"sources:\n  - id: spec"` */
  text: string;
}): Outcome<WrittenSource[]> {
  const { keyEnd, seq, text } = params;
  const sources: WrittenSource[] = [];

  if (seq.anchor !== undefined || seq.tag !== undefined) {
    return { isOk: false, reason: "`sources` has an anchor or a tag" };
  }

  for (const node of seq.items) {
    const id = isMap(node)
      ? readTimestamp(node.get(SOURCE_KEYS.id, true))
      : undefined;

    if (id === undefined || !isMap(node) || !isPlaced(node)) {
      return {
        isOk: false,
        reason: "a `sources` entry isn't a mapping, or has no `id`",
      };
    }

    // An alias moved above its anchor would name nothing, and an anchor moved
    // below one would change what it names.
    if (hasAnchorOrAlias(node)) {
      return {
        isOk: false,
        reason: "a `sources` entry holds an anchor or an alias",
      };
    }

    if (node.tag !== undefined) {
      return { isOk: false, reason: "a `sources` entry has a tag" };
    }

    const place = { end: readNodeEnd(node), start: node.range[0] };
    const raw = text.slice(place.start, place.end);

    // A block scalar's text ends with its line break, which the entry after
    // it would lose.
    if (/[\n\r]$/u.test(raw)) {
      return { isOk: false, reason: "a `sources` entry ends in a line break" };
    }

    sources.push({ id, place, raw });
  }

  // An entry's later lines are indented from its first, so one moved to a
  // slot at another column would change what they belong to.
  const columns = new Set(
    sources.map(
      ({ place }) => place.start - readLineStart({ index: place.start, text })
    )
  );

  if (columns.size > 1) {
    return {
      isOk: false,
      reason: "the `sources` entries don't all start at the same column",
    };
  }

  // Outside its entries, a list holds only dashes, line breaks and space,
  // from the line after `sources:` to the end of its last entry.
  const bounds = [
    findLineEnd({ index: keyEnd, text }),
    ...sources.flatMap(({ place }) => [place.start, place.end]),
    readNodeEnd(seq),
  ];
  const gaps = bounds
    .flatMap((start, index) =>
      index % 2 === 0 ? [text.slice(start, bounds[index + 1])] : []
    )
    .join("");

  return gaps.includes("#") ||
    hasTrailingComment({ index: readNodeEnd(seq), text })
    ? { isOk: false, reason: "a comment sits among the `sources` entries" }
    : { isOk: true, value: sources };
}
