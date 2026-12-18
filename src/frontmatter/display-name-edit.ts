/*
 * Plans the edit that brings a renewed `verified` event's display name in
 * line with the one the sign-off writes: added, rewritten or removed.
 *
 * - The edit replaces only the characters it changes, as every sign-off
 *   edit does, and `checkMeaning` then checks the event holds the name
 *   meant, or none.
 *
 * - A form the edit can't change by position, such as a key with no value,
 *   a block scalar, or a comment in the span it would remove, is refused
 *   with a reason, and only when the name has to change, so a record that
 *   signs off today still does.
 */

import { isScalar, type Pair, Scalar, type YAMLMap } from "yaml";

import type { Entry } from "./layout-types.ts";

import { DISPLAY_NAME_KEY } from "../display-name-rule.ts";
import { writeQuoted } from "./meaning.ts";
import { findLineEnd, readIndent, readLineBreak } from "./position.ts";
import {
  isPlaced,
  type Placed,
  readNodeEnd,
  type TextParams,
} from "./shared.ts";
import { type TextEdit, writeScalar } from "./text-edit.ts";

/**
 * The planned change, none when the event already holds the name, or why
 * it can't be made.
 */
export type DisplayNameEdit =
  | {
      /**
       * The edit that rewrites or removes the name, if one does.
       *
       * @example `{ end: 60, start: 40, text: "" }`
       */
      edit?: TextEdit;

      /**
       * The field to add after the event's last pair, if the name is added,
       * for the caller to add with `addFields`.
       *
       * @example 'x-okf-display-name: "Wolfgang Amadeus Mozart"'
       */
      field?: string;

      /**
       * Whether the change could be planned; `true` here.
       *
       * @example true
       */
      isOk: true;
    }
  | {
      /**
       * Whether the edit could be planned; `false` here.
       *
       * @example false
       */
      isOk: false;

      /**
       * Why not.
       *
       * @example "the signer's x-okf-display-name has no value to rewrite"
       */
      reason: string;
    };

/** The scalar types written on one line, which an edit can overwrite. */
const ONE_LINE_TYPES = new Set<Scalar["type"]>([
  Scalar.PLAIN,
  Scalar.QUOTE_DOUBLE,
  Scalar.QUOTE_SINGLE,
]);

/** The scalar types whose value is written in quotes. */
const QUOTED_TYPES = new Set<Scalar["type"]>([
  Scalar.QUOTE_DOUBLE,
  Scalar.QUOTE_SINGLE,
]);

/** Why the edit refuses a display name it can't change by position. */
const UNEDITABLE = `the signer's ${DISPLAY_NAME_KEY} isn't a one-line value okf can rewrite`;

/** Why the edit refuses to remove a display name a comment sits beside. */
const COMMENTED = `the signer's ${DISPLAY_NAME_KEY} has a comment beside it that removing it would take or move`;

/**
 * Plan the edit that adds fields after an event's last pair: on the same
 * line, after a comma, in a flow mapping, or on a line of their own, at the
 * mapping's indent, in a block one.
 */
export function addFields(
  params: {
    /** The event. @example `readEntries(layout.verified)[0]` */
    entry: Entry;

    /**
     * Each field, written as `key: value`.
     *
     * @example `['at: "2026-10-02T13:30:00Z"']`
     */
    fields: readonly string[];
  } & TextParams
): TextEdit {
  const { entry, fields, text } = params;
  const { node } = entry;

  if (node.flow === true) {
    const insertAt = Math.max(
      ...node.items.flatMap(({ key, value }) => [
        readNodeEnd(key),
        readNodeEnd(value),
      ])
    );

    return {
      end: insertAt,
      start: insertAt,
      text: fields.map((field) => `, ${field}`).join(""),
    };
  }

  const insertAt = findLineEnd({ index: readNodeEnd(node), text });
  const lineBreak = readLineBreak({ index: insertAt, text });
  const indent = readIndent({ index: node.range[0], text });

  return {
    end: insertAt,
    start: insertAt,
    text: fields.map((field) => `${lineBreak}${indent}${field}`).join(""),
  };
}

/**
 * Plan the edit that gives the signer's renewed event the display name the
 * sign-off writes, or takes its own away when none is written.
 *
 * - An added name is returned as a field for the caller to add with any
 *   `at` the event lacks, so the two land in one edit, after the event's
 *   last pair.
 *
 * - A name the event already holds, quoted, is kept; any other value is
 *   rewritten double-quoted.
 */
export function planDisplayNameEdit(
  params: {
    /**
     * The name to write, composed, or `undefined` for none.
     *
     * @example "Wolfgang Amadeus Mozart"
     */
    displayName: string | undefined;

    /** The signer's event. @example `readEntries(layout.verified)[0]` */
    entry: Entry;
  } & TextParams
): DisplayNameEdit {
  const { displayName, entry, text } = params;
  const { items } = entry.node;
  const index = items.findIndex(
    ({ key }) => isScalar(key) && key.value === DISPLAY_NAME_KEY
  );
  const pair = items[index];

  // A key the parse can't read as text, such as an alias, could name the
  // display name too, so the edit couldn't tell which pair to change.
  const unreadKey: DisplayNameEdit | undefined = items.some(
    ({ key }) => !isScalar(key)
  )
    ? {
        isOk: false,
        reason: `the signer's event has a key that isn't plain text, so its ${DISPLAY_NAME_KEY} can't be found`,
      }
    : undefined;

  if (pair === undefined) {
    if (displayName === undefined) {
      return { isOk: true };
    }

    return unreadKey ?? { field: writeDisplayName(displayName), isOk: true };
  }

  const { value } = pair;

  if (
    isScalar(value) &&
    QUOTED_TYPES.has(value.type) &&
    value.value === displayName
  ) {
    return { isOk: true };
  }

  if (unreadKey !== undefined) {
    return unreadKey;
  }

  const scalar = readOneLineScalar({ text, value });

  if (scalar === undefined) {
    return { isOk: false, reason: UNEDITABLE };
  }

  if (displayName !== undefined) {
    return {
      edit: writeScalar({
        isQuoted: true,
        node: scalar,
        text,
        value: displayName,
      }),
      isOk: true,
    };
  }

  return removePair({
    map: entry.node,
    next: items[index + 1],
    pair,
    previous: items[index - 1],
    text,
    value: scalar,
  });
}

/**
 * Read where a node starts: a scalar's first character, or for anything
 * else where it ends, as `readNodeEnd` reads it, so a span is never
 * reversed.
 *
 * - Exported for its own tests: the edit only reads keys it checked are
 *   scalars.
 */
export function readNodeStart(node: unknown): number {
  return isScalar(node) && isPlaced(node) ? node.range[0] : readNodeEnd(node);
}

/** Write the display-name field as an event holds it, its name quoted. */
export function writeDisplayName(displayName: string): string {
  return `${DISPLAY_NAME_KEY}: ${writeQuoted(displayName)}`;
}

/**
 * Read a pair's value as a scalar written on one line, which an edit can
 * overwrite, or remove, by position.
 *
 * @returns the scalar, or `undefined` for any other value.
 */
function readOneLineScalar(
  params: {
    /** The value. @example `pair.value` */
    value: unknown;
  } & TextParams
): Placed<Scalar> | undefined {
  const { text, value } = params;

  if (!isScalar(value) || !isPlaced(value) || !ONE_LINE_TYPES.has(value.type)) {
    return undefined;
  }

  const [start, end] = value.range;

  return /[\n\r]/u.test(text.slice(start, end)) ? undefined : value;
}

/**
 * Plan the edit that removes the display-name pair: from its key to the
 * next key, or, when it's last, from the end of the value before it to the
 * end of its own, so the event keeps its other pairs as written.
 *
 * - A comment in that span, or after a last pair on its line, is refused,
 *   since removing the pair would take the comment with it or move it.
 *
 * - A comment after a one-line event's closing brace stays where it is, so
 *   it's no reason to refuse.
 */
function removePair(
  params: {
    /** The event's mapping. @example `entry.node` */
    map: Placed<YAMLMap>;

    /** The pair after it, if any. @example `entry.node.items[3]` */
    next: Pair | undefined;

    /** The pair. @example `entry.node.items[2]` */
    pair: Pair;

    /** The pair before it, if any. @example `entry.node.items[1]` */
    previous: Pair | undefined;

    /** The pair's value, a one-line scalar. @example `pair.value` */
    value: Placed<Scalar>;
  } & TextParams
): DisplayNameEdit {
  const { map, next, pair, previous, text, value } = params;
  const [valueStart, valueEnd] = value.range;
  const lineEnd = findLineEnd({ index: valueEnd, text });

  // Where a last pair's comment would sit: its line, inside the braces.
  const lastEnd = map.flow === true ? Math.min(lineEnd, map.range[1]) : lineEnd;
  const span =
    next === undefined
      ? {
          end: valueEnd,
          start: Math.max(
            readNodeEnd(previous?.key),
            readNodeEnd(previous?.value)
          ),
        }
      : { end: readNodeStart(next.key), start: readNodeStart(pair.key) };
  const outside = [
    text.slice(span.start, valueStart),
    text.slice(valueEnd, next === undefined ? lastEnd : span.end),
  ].join("");

  return outside.includes("#")
    ? { isOk: false, reason: COMMENTED }
    : { edit: { ...span, text: "" }, isOk: true };
}
