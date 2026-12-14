/*
 * The key-order fix of `okf check --fix`: puts a record's top-level keys in
 * the order asked, moving each key's lines as they are.
 */

import { isScalar, type YAMLMap } from "yaml";

import type { Outcome } from "../outcome.ts";

import { readLineStart } from "./position.ts";
import {
  type Frontmatter,
  isPlaced,
  parseFrontmatter,
  type Placed,
} from "./shared.ts";
import { readString } from "./values.ts";

/** Order key names: the ones `keyOrder` lists first, then the rest. */
export function orderKeyNames(params: {
  /** The key names to put first, in order. @example `["id", "tags"]` */
  keyOrder: readonly string[];

  /** The key names to order. @example `["tags", "id"]` */
  names: readonly string[];
}): string[] {
  const { keyOrder, names } = params;
  const rank = rankKeys(keyOrder);

  // `sort` is stable, so the keys `keyOrder` doesn't list keep their order.
  return [...names].sort((left, right) => rank(left) - rank(right));
}

/**
 * Put the top-level keys in the order asked, moving each key's lines, from
 * the key to the next key, as they are.
 *
 * - Lines before the first key stay where they are.
 */
export function orderKeys(params: {
  /** The names to put first, in order. @example `["id", "tags"]` */
  keyOrder: readonly string[];

  /**
   * The frontmatter text whose top-level keys are moved.
   *
   * @example `"tags: [a]\nid: spec"`
   */
  text: string;
}): Outcome<string> {
  const { keyOrder, text } = params;
  const map = parseFrontmatter(text).contents as Placed<YAMLMap>;
  const keys: {
    /** The key's name. @example "tags" */
    name: string;

    /** The index where the key starts. @example 12 */
    start: number;
  }[] = [];

  for (const { key } of map.items) {
    const name = readString(key);

    // A key starts its own line at the left edge in a block mapping, unless
    // an anchor, a tag, or `?` comes before it.
    if (
      name === undefined ||
      !isScalar(key) ||
      !isPlaced(key) ||
      readLineStart({ index: key.range[0], text }) !== key.range[0]
    ) {
      return {
        isOk: false,
        reason:
          "a top-level key is indented, or isn't a plain key at the start of its line",
      };
    }

    keys.push({ name, start: key.range[0] });
  }

  const pieces = keys.map(({ name, start }, index) => ({
    name,
    text: text.slice(
      start,
      Math.min(text.length, ...keys.slice(index + 1).map((next) => next.start))
    ),
  }));

  // A comment line at the left edge between two keys could head either.
  if (pieces.some((piece) => piece.text.includes("\n#"))) {
    return {
      isOk: false,
      reason: "a comment line sits between two top-level keys",
    };
  }

  const rank = rankKeys(keyOrder);
  const prefix = text.slice(0, Math.min(...keys.map(({ start }) => start)));

  // `sort` is stable, so the keys `keyOrder` doesn't list keep their order.
  return {
    isOk: true,
    value: `${prefix}${pieces
      .sort((left, right) => rank(left.name) - rank(right.name))
      .map((piece) => piece.text)
      .join("")}`,
  };
}

/** Read a mapping's keys, in the order they're written, as text. */
export function readKeyNames(doc: Frontmatter): string[] {
  // The fixes run only on a block mapping, and the meaning check on one too.
  return (doc.contents as YAMLMap).items.map(({ key }) => String(key));
}

/** Rank a key by its place in `keyOrder`, a key it doesn't list last. */
function rankKeys(keyOrder: readonly string[]): (name: string) => number {
  return (name) => {
    const index = keyOrder.indexOf(name);

    return index === -1 ? keyOrder.length : index;
  };
}
