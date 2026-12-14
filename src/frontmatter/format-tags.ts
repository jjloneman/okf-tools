/*
 * The tag fixes of `okf check --fix`: sorts a record's `tags` and rewrites a
 * flow list as a block list, moving each tag's text as written.
 */

import {
  isAlias,
  isScalar,
  isSeq,
  type Scalar,
  type YAMLMap,
  type YAMLSeq,
} from "yaml";

import type { Outcome } from "../outcome.ts";

import { findLineEnd, readIndent, readLineBreak } from "./position.ts";
import {
  findPair,
  FRONTMATTER_KEYS,
  isPlaced,
  parseFrontmatter,
  type Placed,
  readNodeEnd,
} from "./shared.ts";
import { applyEdits, type TextEdit } from "./text-edit.ts";
import { readString } from "./values.ts";

/** A tag as written: its node, and its text in the frontmatter. */
type WrittenTag = {
  /**
   * The tag's node, a single value on one line.
   *
   * @example `seq.items[0]`
   */
  node: Placed<Scalar>;

  /**
   * The tag exactly as written, quotes included.
   *
   * @example "\"open-knowledge\""
   */
  raw: string;

  /**
   * The tag's value, as `tags-sorted` compares it.
   *
   * @example "open-knowledge"
   */
  value: string;
};

/** The quoting styles a tag may be written in to be moved as it is. */
const MOVABLE_TYPES: ReadonlySet<Scalar["type"]> = new Set([
  "PLAIN",
  "QUOTE_DOUBLE",
  "QUOTE_SINGLE",
]);

/** Compare two tags as `tags-sorted` does, or two `id`s: by code unit. */
export function compareTags(left: string, right: string): number {
  if (left === right) {
    return 0;
  }

  return left < right ? -1 : 1;
}

/**
 * Sort a record's `tags`, or rewrite a flow list as a block list, or both,
 * moving each tag's text as written.
 *
 * - A block list's tags are indented two spaces past `tags:`, each as
 *   `- tag`, and a comment after a flow list moves up to the `tags:` line.
 */
export function formatTags(params: {
  /** Whether to rewrite a flow list as a block list. @example true */
  shouldBlockTags: boolean;

  /** Whether to sort the tags. @example true */
  shouldSortTags: boolean;

  /** The frontmatter text to format. @example "tags: [b, a]" */
  text: string;
}): Outcome<string> {
  const { shouldBlockTags, shouldSortTags, text } = params;
  const map = parseFrontmatter(text).contents as YAMLMap;
  const pair = findPair({ key: FRONTMATTER_KEYS.tags, map });
  const seq = pair?.value;

  // The rules read through an alias, but its list is written elsewhere.
  if (isAlias(seq)) {
    return { isOk: false, reason: "`tags` is an alias" };
  }

  // A single value or an empty list has no order or layout to fix.
  if (pair === undefined || !isSeq(seq) || seq.items.length === 0) {
    return { isOk: true, value: text };
  }

  const tags = readWrittenTags({ seq: seq as Placed<YAMLSeq>, text });

  if (!tags.isOk) {
    return tags;
  }

  const sorted = shouldSortTags
    ? [...tags.value].sort((left, right) =>
        compareTags(left.value, right.value)
      )
    : tags.value;

  if (!shouldBlockTags || seq.flow !== true) {
    // Each tag's place takes the tag that sorts there; `slice` pairs them up
    // with no index that could miss.
    const edits = tags.value.flatMap(({ node }, index) =>
      sorted.slice(index, index + 1).map(({ raw }): TextEdit => ({
        end: node.range[1],
        start: node.range[0],
        text: raw,
      }))
    );

    return { isOk: true, value: applyEdits({ edits, text }) };
  }

  if (pair.key.type !== "PLAIN") {
    return { isOk: false, reason: "the `tags` key is quoted" };
  }

  const start = pair.key.range[1];
  const end = findLineEnd({ index: readNodeEnd(seq), text });

  // Only a comment can follow a flow list on its last line.
  const comment = text.slice(readNodeEnd(seq), end).trim();

  if (
    !/^[\t ]*:[\t\n\r ]*$/u.test(
      text.slice(start, (seq as Placed<YAMLSeq>).range[0])
    )
  ) {
    return {
      isOk: false,
      reason: "something other than `:` sits between `tags` and its list",
    };
  }

  const lineBreak = readLineBreak({ index: end, text });
  const indent = `${readIndent({ index: pair.key.range[0], text })}  `;
  const lines = sorted.map(({ raw }) => `${lineBreak}${indent}- ${raw}`);

  return {
    isOk: true,
    value: applyEdits({
      edits: [
        {
          end,
          start,
          text: `:${comment === "" ? "" : ` ${comment}`}${lines.join("")}`,
        },
      ],
      text,
    }),
  };
}

/**
 * Read each tag of a list as written, refusing a list whose tags can't be
 * moved as they are.
 */
function readWrittenTags(params: {
  /**
   * The `tags` list, with where it sits in the text.
   *
   * @example `{ items: [], range: [0, 12, 12] }`
   */
  seq: Placed<YAMLSeq>;

  /** The frontmatter text. @example "tags: [a, b]" */
  text: string;
}): Outcome<WrittenTag[]> {
  const { seq, text } = params;
  const tags: WrittenTag[] = [];

  if (seq.anchor !== undefined || seq.tag !== undefined) {
    return { isOk: false, reason: "`tags` has an anchor or a tag" };
  }

  for (const node of seq.items) {
    const value = readString(node);

    if (
      value === undefined ||
      !isScalar(node) ||
      !isPlaced(node) ||
      node.type === undefined ||
      !MOVABLE_TYPES.has(node.type) ||
      node.anchor !== undefined ||
      node.tag !== undefined ||
      node.comment !== undefined ||
      node.commentBefore !== undefined ||
      text.slice(node.range[0], node.range[1]).includes("\n")
    ) {
      return {
        isOk: false,
        reason:
          "`tags` holds something other than single values on one line each",
      };
    }

    tags.push({
      node,
      raw: text.slice(node.range[0], node.range[1]),
      value,
    });
  }

  // Outside its tags, a list holds only brackets, commas, dashes and space.
  const bounds = [
    seq.range[0],
    ...tags.flatMap(({ node }) => [node.range[0], node.range[1]]),
    readNodeEnd(seq),
  ];
  const gaps = bounds
    .flatMap((start, index) =>
      index % 2 === 0 ? [text.slice(start, bounds[index + 1])] : []
    )
    .join("");

  return gaps.includes("#")
    ? { isOk: false, reason: "a comment sits inside `tags`" }
    : { isOk: true, value: tags };
}
