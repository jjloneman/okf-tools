/*
 * The text edits every frontmatter edit is made of, planned against one
 * parse and applied in one pass, so nothing outside the edited characters
 * is rewritten.
 */

import { type Scalar, stringify } from "yaml";

import type { Placed, TextParams } from "./shared.ts";

import { toQuoted } from "./meaning.ts";
import { readContentEnd } from "./position.ts";

/** The quote each quoted scalar style opens and closes with. */
const QUOTE_MARKS: ReadonlyMap<string | undefined, string> = new Map([
  ["QUOTE_DOUBLE", '"'],
  ["QUOTE_SINGLE", "'"],
]);

/** What `applyEdits` needs: the edits, and the text they were planned on. */
export type ApplyEditsParams = {
  /**
   * The edits, in any order, none overlapping another.
   *
   * @example `[{ end: 13, start: 8, text: "stable" }]`
   */
  edits: TextEdit[];
} & TextParams;

/** One change to the frontmatter: a range of characters, and its new text. */
export type TextEdit = {
  /**
   * Where the replaced characters end, exclusive.
   *
   * @example 13
   */
  end: number;

  /**
   * Where the replaced characters start; equal to `end` for an insertion.
   *
   * @example 8
   */
  start: number;

  /**
   * The text written in their place.
   *
   * @example "stable"
   */
  text: string;
};

/** What `writeScalar` needs: the scalar, its text, and the new value. */
export type WriteScalarParams = {
  /**
   * Whether to write the value double-quoted, in place of the scalar's own
   * quotes, for a value such as an actor that may hold any character.
   *
   * @example true
   */
  isQuoted?: boolean;

  /**
   * The scalar to overwrite.
   *
   * @example `doc.get("status", true)`
   */
  node: Placed<Scalar>;

  /**
   * The new value, without quotes.
   *
   * @example "stable"
   */
  value: string;
} & TextParams;

/**
 * Apply edits planned against one text, from the last to the first, so each
 * edit's positions still hold when it's applied.
 */
export function applyEdits(params: ApplyEditsParams): string {
  const { edits, text } = params;

  return [...edits]
    .sort((first, second) => second.start - first.start)
    .reduce(
      (edited, { end, start, text: replacement }) =>
        `${edited.slice(0, start)}${replacement}${edited.slice(end)}`,
      text
    );
}

/**
 * Plan the edit that writes a value, as written, over a scalar that holds
 * none, such as `~` or `""`, dropping any quotes, as an entry replaces it.
 */
export function writeOverEmpty(params: WriteScalarParams): TextEdit {
  const { node, text, value } = params;
  const [start, end] = node.range;

  return start === end
    ? writeScalar(params)
    : { end: readContentEnd({ index: end, text }), start, text: value };
}

/**
 * Plan the edit that overwrites a scalar, keeping its quotes unless
 * `isQuoted` asks for double quotes, or fills an empty one after its key.
 */
export function writeScalar(params: WriteScalarParams): TextEdit {
  const { isQuoted = false, node, text, value } = params;
  const [start, end] = node.range;
  const written = isQuoted
    ? stringify(toQuoted(value), { lineWidth: 0 }).trimEnd()
    : value;

  if (start === end) {
    const keyEnd = readContentEnd({ index: start, text });
    const gap = /^[#}]/.test(text.slice(end)) ? " " : "";

    return { end, start: keyEnd, text: ` ${written}${gap}` };
  }

  const quote = isQuoted ? "" : (QUOTE_MARKS.get(node.type) ?? "");
  const contentEnd = readContentEnd({ index: end, text });

  return { end: contentEnd, start, text: `${quote}${written}${quote}` };
}
