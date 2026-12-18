/*
 * Lays out a new `verified` event or `generated` entry, as `okf.style` asks:
 * on one line, as a flow mapping, or as a block mapping, each field on a line
 * of its own.
 *
 * - A line is measured as Prettier measures it, in display columns at the
 *   indent it's written at, so a line written here is one Prettier keeps at
 *   its default 80 columns rather than wraps over several.
 *
 * - Nothing here rewrites an existing event or entry: each keeps its layout.
 */

import emojiRegex from "emoji-regex";
import { eastAsianWidth } from "get-east-asian-width";
import { isNarrowEmojiCharacter } from "narrow-emojis";
import { isMap } from "yaml";

import { ENTRY_STYLES, type EntryStyle } from "./types.ts";

/** How a new event is laid out, once `okf.style` is read against the record. */
export const EVENT_LAYOUTS = {
  block: "block",
  fit: "fit",
  line: "line",
} as const;

/**
 * The widest line Prettier keeps as it is: its default `printWidth`, which
 * okf-tools follows since a repo's own is out of its reach.
 */
export const PRINT_WIDTH = 80;

/**
 * The control characters Prettier counts as no columns: C0, from U+0000 to
 * U+001F, and DEL with C1, from U+007F to U+009F.
 */
const CONTROL = /\p{Cc}/u;

/**
 * The characters Prettier counts as no columns besides controls: combining
 * diacritical marks, U+0300 to U+036F, and variation selectors, U+FE00 to
 * U+FE0F.
 */
const ZERO_WIDTH = /[\u0300-\u036F\uFE00-\uFE0F]/u;

/** Each character of a text, a whole code point, line breaks included. */
const ANY_CHARACTER = /./gsu;

/** Text Prettier counts one column per code unit: printable ASCII only. */
const PRINTABLE_ASCII = /^[ -~]*$/u;

/** How far a list item's fields after the first are indented past its `-`. */
const ITEM_FIELD_INDENT = "  ";

/** What starts a list item's line. */
const LIST_MARKER = "- ";

/** A new event's fields, each a key and its value as YAML text. */
export type EventFields = readonly (readonly [string, string])[];

/**
 * How a new event is laid out.
 *
 * - `line`: one flow mapping on one line, however wide.
 * - `block`: a block mapping, each field on a line of its own.
 * - `fit`: one line where it fits in 80 columns, else a block mapping.
 */
export type EventLayout = (typeof EVENT_LAYOUTS)[keyof typeof EVENT_LAYOUTS];

/** A new event: its fields, and how they're laid out. */
export type NewEvent = {
  /**
   * Its keys and values, in the order written, each value as YAML text.
   *
   * @example `[["by", '"human:a"'], ["at", '"2026-10-02T00:00:00Z"']]`
   */
  fields: EventFields;

  /**
   * How it's laid out.
   *
   * @example "fit"
   */
  layout: EventLayout;
};

/** What `isBlockEvent` needs: the event, and the text before it on its line. */
type PrefixParams = {
  /**
   * The event to lay out.
   *
   * @example `{ fields: [["by", '"human:a"']], layout: "fit" }`
   */
  event: NewEvent;

  /**
   * Everything before the event on its line, its indent included.
   *
   * @example "  - "
   */
  prefix: string;
};

/**
 * Whether an event is written as a block mapping after the text before it on
 * its line: as its layout asks, or, for `fit`, when one line would pass 80
 * columns; an event with no fields is always `{}`.
 */
export function isBlockEvent(params: PrefixParams): boolean {
  const { event, prefix } = params;
  const { fields, layout } = event;

  if (fields.length === 0 || layout === EVENT_LAYOUTS.line) {
    return false;
  }

  return (
    layout === EVENT_LAYOUTS.block ||
    readDisplayWidth(`${prefix}${writeOneLine(fields)}`) > PRINT_WIDTH
  );
}

/**
 * Measure text in display columns as Prettier does: an emoji is two columns,
 * or one when it's narrow; a wide or fullwidth East Asian character two; a
 * control, combining mark or variation selector none; anything else one.
 *
 * @example `readDisplayWidth("漢a")` // 3
 */
export function readDisplayWidth(text: string): number {
  if (PRINTABLE_ASCII.test(text)) {
    return text.length;
  }

  let width = 0;
  const rest = text.replace(emojiRegex(), (emoji) => {
    width += isNarrowEmojiCharacter(emoji) ? 1 : 2;

    return "";
  });

  const codePoints = [...rest.matchAll(ANY_CHARACTER)]
    .map(([character]) => character)
    .filter((character) => !CONTROL.test(character))
    .filter((character) => !ZERO_WIDTH.test(character))
    .map((character) => character.codePointAt(0))
    .filter((codePoint) => codePoint !== undefined);

  return codePoints.reduce(
    (total, codePoint) => total + eastAsianWidth(codePoint),
    width
  );
}

/**
 * Read how a new event is laid out, from `okf.style` and the record.
 *
 * - `inline` is one line, and `block` a block mapping.
 *
 * - `match` is a block mapping when any event is one, or, with no event,
 *   when `generated` is; otherwise it fits on one line where it can.
 */
export function readEventLayout(params: {
  /**
   * The record's existing events, each a parsed mapping.
   *
   * @example `readEntries(layout.verified).map(({ node }) => node)`
   */
  events: readonly unknown[];

  /**
   * The record's `generated` value, if it has one.
   *
   * @example `doc.get("generated", true)`
   */
  generated: unknown;

  /** The style asked for. @example "match" */
  style: EntryStyle;
}): EventLayout {
  const { events, generated, style } = params;

  if (style !== ENTRY_STYLES.match) {
    return style === ENTRY_STYLES.block
      ? EVENT_LAYOUTS.block
      : EVENT_LAYOUTS.line;
  }

  const isBlock = (node: unknown): boolean => isMap(node) && node.flow !== true;
  const isBlockMatched =
    events.length === 0 ? isBlock(generated) : events.some(isBlock);

  return isBlockMatched ? EVENT_LAYOUTS.block : EVENT_LAYOUTS.fit;
}

/**
 * Write a block mapping's fields after its key, each on a line of its own at
 * the indent given, such as for `generated:`.
 */
export function writeBlockFields(params: {
  /** The fields to write. @example `[["by", '"human:a"']]` */
  fields: EventFields;

  /** The indent each field's line starts with. @example "  " */
  indent: string;

  /** The line break each field's line starts with. @example `"\n"` */
  lineBreak: string;
}): string {
  const { fields, indent, lineBreak } = params;

  return fields
    .map(([key, value]) => `${lineBreak}${indent}${key}: ${value}`)
    .join("");
}

/**
 * Write the event as a `-` list item on a line of its own: on the marker's
 * line, or as a block mapping whose first field shares it, as `isBlockEvent`
 * decides.
 */
export function writeListItem(params: {
  /** The event to write. @example `{ fields: [], layout: "line" }` */
  event: NewEvent;

  /** The indent the marker starts at. @example "  " */
  indent: string;

  /** The line break before the item. @example `"\n"` */
  lineBreak: string;
}): string {
  const { event, indent, lineBreak } = params;
  const prefix = `${indent}${LIST_MARKER}`;

  if (!isBlockEvent({ event, prefix })) {
    return `${lineBreak}${prefix}${writeOneLine(event.fields)}`;
  }

  // The first field shares the marker's line, and the rest line up under it.
  const lines = event.fields.map(([key, value], index) =>
    index === 0
      ? `${prefix}${key}: ${value}`
      : `${indent}${ITEM_FIELD_INDENT}${key}: ${value}`
  );

  return lines.map((line) => `${lineBreak}${line}`).join("");
}

/**
 * Write the fields as one flow mapping on one line.
 *
 * @example `writeOneLine([["by", '"human:a"']]) // '{ by: "human:a" }'`
 */
export function writeOneLine(fields: EventFields): string {
  return fields.length === 0
    ? "{}"
    : `{ ${fields.map(([key, value]) => `${key}: ${value}`).join(", ")} }`;
}
