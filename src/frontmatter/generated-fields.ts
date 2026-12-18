/*
 * Writes a record's `generated` for `touch.ts`: renews the `by` and `at` it
 * holds, adds those it lacks, or writes a new one as `okf.style` asks.
 *
 * - A `generated` that exists keeps its layout, one line or a block
 *   mapping, whatever the style; only a new one, or one over a null, is laid
 *   out as `event-layout.ts` decides.
 *
 * - Both values are written double-quoted, so every YAML reader reads them
 *   back as written.
 */

import { isScalar, type Scalar, type YAMLMap } from "yaml";

import type { EntryStyle, Timestamp } from "./types.ts";

import {
  isBlockEvent,
  type NewEvent,
  readEventLayout,
  writeBlockFields,
  writeOneLine,
} from "./event-layout.ts";
import { writeQuoted } from "./meaning.ts";
import { findLineEnd, readIndent, readLineBreak } from "./position.ts";
import {
  ENTRY_KEYS,
  findPair,
  FRONTMATTER_KEYS,
  isPlaced,
  type Placed,
  readNodeEnd,
  type TextParams,
} from "./shared.ts";
import { type TextEdit, writeOverEmpty, writeScalar } from "./text-edit.ts";
import { replaceNull } from "./verified-append.ts";

/** How far a block `generated`'s fields are indented past its key. */
const FIELD_INDENT = "  ";

/** The edits that re-stamp a record, or why they can't be made. */
export type TouchPlan =
  | {
      /**
       * The edits to make, none overlapping another.
       *
       * @example `[{ end: 13, start: 8, text: "draft" }]`
       */
      edits: TextEdit[];

      /**
       * Whether the record is set back to `status: draft`.
       *
       * @example true
       */
      isDrafted: boolean;

      /**
       * Whether the edits can be made; `true` here.
       *
       * @example true
       */
      isOk: true;
    }
  | {
      /**
       * Whether the edits can be made; `false` here.
       *
       * @example false
       */
      isOk: false;

      /**
       * Why not.
       *
       * @example "`generated` isn't a mapping"
       */
      reason: string;
    };

/** What a new `generated` needs: who, when, and how it's laid out. */
type NewGeneratedParams = {
  /** The time to write as `generated.at`. @example "2026-11-25T21:24:51Z" */
  at: Timestamp;

  /** Who edited the record, to write as `generated.by`. @example "human:jj" */
  by: string;

  /** How a new `generated` is laid out. @example "match" */
  style: EntryStyle;
};

/**
 * Plan the edits that write `by` and `at` into the `generated` mapping that
 * holds them, renewing each that's a single value and adding each missing.
 */
export function planGeneratedFields(params: {
  /** The time to write as `generated.at`. @example "2026-11-25T21:24:51Z" */
  at: Timestamp;

  /** Who edited the record, to write as `generated.by`. @example "human:jj" */
  by: string;

  /** The `generated` mapping to write into. @example `new YAMLMap()` */
  map: Placed<YAMLMap>;

  /** The frontmatter, without its fences. @example `"type: Decision\n"` */
  text: string;
}): TouchPlan {
  const { map, text } = params;
  const edits: TextEdit[] = [];
  const missing: string[] = [];

  for (const key of [ENTRY_KEYS.by, ENTRY_KEYS.at]) {
    const value = params[key];
    const pair = findPair({ key, map });

    if (pair === undefined) {
      missing.push(`${key}: ${writeQuoted(value)}`);

      continue;
    }

    if (!isScalar(pair.value) || !isPlaced(pair.value)) {
      return {
        isOk: false,
        reason: `\`generated.${key}\` isn't a single value`,
      };
    }

    edits.push(writeScalar({ isQuoted: true, node: pair.value, text, value }));
  }

  if (missing.length > 0) {
    edits.push(addFields({ fields: missing, map, text }));
  }

  return { edits, isDrafted: false, isOk: true };
}

/**
 * Plan the edits that write a new `generated` over a null one: on the key's
 * line when it's one line, or on lines of their own after it when it's a
 * block mapping.
 */
export function planOverNull(
  params: {
    /** Where the `generated` key starts. @example 0 */
    keyStart: number;

    /** The null value. @example `doc.get("generated", true)` */
    node: Placed<Scalar>;
  } & NewGeneratedParams &
    TextParams
): TextEdit[] {
  const { keyStart, node, text } = params;
  const event = toNewEvent(params);
  const indent = readIndent({ index: keyStart, text });

  if (!isBlockEvent({ event, prefix: writePrefix(indent) })) {
    return [writeOverEmpty({ node, text, value: writeOneLine(event.fields) })];
  }

  return replaceNull({
    keyStart,
    node,
    text,
    writeLines: ({ indent: fieldIndent, lineBreak }) =>
      writeBlockFields({
        fields: event.fields,
        indent: fieldIndent,
        lineBreak,
      }),
  });
}

/**
 * Write a new `generated` field, from its key on: one line, or a block
 * mapping on the lines after the key, as `okf.style` and its width decide.
 */
export function writeGeneratedField(
  params: {
    /** The indent the key starts at. @example "" */
    indent: string;

    /** The line break each later line starts with. @example `"\n"` */
    lineBreak: string;
  } & NewGeneratedParams
): string {
  const { indent, lineBreak } = params;
  const event = toNewEvent(params);
  const prefix = writePrefix(indent);

  return isBlockEvent({ event, prefix })
    ? `${FRONTMATTER_KEYS.generated}:${writeBlockFields({
        fields: event.fields,
        indent: `${indent}${FIELD_INDENT}`,
        lineBreak,
      })}`
    : `${FRONTMATTER_KEYS.generated}: ${writeOneLine(event.fields)}`;
}

/**
 * Plan the edits that add `by` and `at` to a `generated` mapping lacking
 * them: after its last item when it's inline, or on lines of their own when
 * it's a block.
 */
function addFields(params: {
  /** The `key: value` items to add. @example ["at: 2026-11-25T21:24:51Z"] */
  fields: readonly string[];

  /** The `generated` mapping to add them to. @example `new YAMLMap()` */
  map: Placed<YAMLMap>;

  /** The frontmatter, without its fences. @example `"type: Decision\n"` */
  text: string;
}): TextEdit {
  const { fields, map, text } = params;

  if (map.flow === true) {
    if (map.items.length === 0) {
      const [open, close] = map.range;
      const inside = text.slice(open + 1, close - 1);
      const joined = fields.join(", ");

      // Spaces inside `{ }` are kept on both sides of the fields.
      return {
        end: close - 1,
        start: open + 1,
        text: inside === "" ? joined : ` ${joined} `,
      };
    }

    const insertAt = Math.max(
      ...map.items.flatMap(({ key, value }) => [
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

  const insertAt = findLineEnd({ index: readNodeEnd(map), text });
  const lineBreak = readLineBreak({ index: insertAt, text });
  const indent = readIndent({ index: map.range[0], text });

  return {
    end: insertAt,
    start: insertAt,
    text: fields.map((field) => `${lineBreak}${indent}${field}`).join(""),
  };
}

/** Build a new `generated` as an event: `by`, then `at`, as `style` asks. */
function toNewEvent(params: NewGeneratedParams): NewEvent {
  const { at, by, style } = params;

  return {
    fields: [
      [ENTRY_KEYS.by, writeQuoted(by)],
      [ENTRY_KEYS.at, writeQuoted(at)],
    ],
    layout: readEventLayout({ events: [], generated: undefined, style }),
  };
}

/** Write what comes before a one-line `generated` on its line. */
function writePrefix(indent: string): string {
  return `${indent}${FRONTMATTER_KEYS.generated}: `;
}
