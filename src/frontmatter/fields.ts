/*
 * Writes top-level frontmatter fields that each hold one value, in place, as
 * `verifyRecord` edits `verified`: `status` and `superseded_by` for
 * `okf deprecate`, `stale_after` for `okf verify --stale-in`, and
 * `x-okf-restamp-reason` for `okf touch --reason`, which `removeField` takes
 * out again on a sign-off.
 *
 * - Edits replace only the characters they change, at the positions the
 *   parser reports, and the result is checked to mean the original plus the
 *   fields written, before it's returned.
 *
 * - Nothing here touches the file system or the clock.
 */
import type { YAMLMap } from "yaml";

import { isDeepStrictEqual } from "node:util";
import { isMap, isScalar, stringify } from "yaml";

import type { RecordVerification, TextEdit } from "./edit.ts";
import type {
  Frontmatter,
  FrontmatterBlock,
  FrontmatterKey,
  Placed,
  TextParams,
} from "./shared.ts";

import { applyEdits, writeScalar } from "./edit.ts";
import { findAmbiguity } from "./meaning.ts";
import {
  describeYamlErrors,
  findFenceProblem,
  findLineEnd,
  findPair,
  isPlaced,
  parseFrontmatter,
  readIndent,
  readLineBreak,
  readLineStart,
  readNodeEnd,
  readString,
  splitFrontmatter,
} from "./shared.ts";
import { REFUSAL_KINDS } from "./types.ts";

/** What a refusal of an unsupported layout tells the person to do instead. */
const HAND_EDIT_HINT = "edit the record by hand";

/** The edits that write the fields, or why they can't be made. */
export type FieldsPlan =
  | {
      /**
       * The edits to make, none overlapping another.
       *
       * @example `[{ end: 14, start: 8, text: "deprecated" }]`
       */
      edits: TextEdit[];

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
       * @example "`stale_after` isn't a single value"
       */
      reason: string;
    };

/** One top-level field to write, and where it goes when it's missing. */
export type FieldWrite = {
  /**
   * The field a missing one is added after; at the end of the frontmatter
   * when that field is missing too, or when none is named.
   *
   * @example "status"
   */
  after?: FrontmatterKey | undefined;

  /**
   * The field's key.
   *
   * @example "superseded_by"
   */
  key: FrontmatterKey;

  /**
   * The value to write, as text.
   *
   * @example "/metrics/gross-margin.md"
   */
  value: string;
};

/** A record's frontmatter, parsed, or why it can't be edited. */
export type ParsedRecord =
  | {
      /**
       * Where the frontmatter sits in the record.
       *
       * @example `splitFrontmatter("---\nstatus: draft\n---\n")`
       */
      block: FrontmatterBlock;

      /**
       * The frontmatter, parsed.
       *
       * @example `parseFrontmatter("status: draft\n")`
       */
      doc: Frontmatter;

      /**
       * Whether it can be edited; `true` here.
       *
       * @example true
       */
      isOk: true;
    }
  | Refusal;

/** A refusal to edit a record, with its kind and its reason. */
export type Refusal = Extract<
  RecordVerification,
  {
    /**
     * Always `false`, which picks the refusals out of `RecordVerification`.
     *
     * @example false
     */
    isOk: false;
  }
>;

/** What `removeField` needs: the field, and the record it's taken from. */
export type RemoveFieldParams = {
  /**
   * The field's key.
   *
   * @example "x-okf-restamp-reason"
   */
  key: FrontmatterKey;

  /**
   * The record's text, frontmatter included.
   *
   * @example `"---\nstatus: draft\nx-okf-restamp-reason: a\n---\n"`
   */
  text: string;
};

/** What `writeFields` needs: the fields, and the record they go in. */
export type WriteFieldsParams = {
  /**
   * The fields to write, each named once, in the order new ones are added.
   *
   * @example `[{ key: "status", value: "deprecated" }]`
   */
  fields: readonly FieldWrite[];

  /**
   * The record's text, frontmatter included.
   *
   * @example `"---\nstatus: stable\n---\n"`
   */
  text: string;
};

/**
 * Parse a record's frontmatter for an edit, refusing what `verifyRecord`
 * refuses before it plans one: no frontmatter, YAML that isn't valid or
 * whose meaning is ambiguous, and a lone carriage return.
 */
export function parseRecord(recordText: string): ParsedRecord {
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
  // it as text, so other tools could read the edited record differently.
  if (/\r(?!\n)/u.test(block.text)) {
    return refuseLayout(
      "the frontmatter holds a carriage return that doesn't end a line"
    );
  }

  const ambiguity = findAmbiguity(doc);

  return ambiguity === undefined
    ? { block, doc, isOk: true }
    : refuseLayout(ambiguity);
}

/** Refuse a layout that needs a hand edit, saying so. */
export function refuseLayout(problem: string): Refusal {
  return {
    isOk: false,
    kind: REFUSAL_KINDS.unsupportedLayout,
    reason: `${problem}; ${HAND_EDIT_HINT}`,
  };
}

/**
 * Take a top-level field out of a record, with its whole line or lines, or
 * leave the record as it is when it has no such field.
 *
 * - Comments on lines of their own around it are kept.
 *
 * - The same refusals as `writeFields` guard it, but a record without the
 *   field is never refused for its layout, since nothing is edited.
 */
export function removeField(params: RemoveFieldParams): RecordVerification {
  const { key, text: recordText } = params;
  const parsed = parseRecord(recordText);

  if (!parsed.isOk) {
    return parsed;
  }

  const { block, doc } = parsed;
  const { text } = block;
  const map = doc.contents;
  const pair = isMap(map) ? findPair({ key, map }) : undefined;

  if (!isMap(map) || pair === undefined) {
    return { isOk: true, text: recordText };
  }

  if (!isPlaced(map) || map.flow === true) {
    return refuseLayout("the frontmatter isn't a block mapping");
  }

  const start = pair.key.range[0];

  // An anchor or a tag before the key would be left behind on its own.
  if (text.slice(readLineStart({ index: start, text }), start).trim() !== "") {
    return refuseLayout(`\`${key}\` doesn't start its line`);
  }

  const edit = removeLines({
    from: start,
    text,
    to: Math.max(readNodeEnd(pair.key), readNodeEnd(pair.value)),
  });
  const edited = applyEdits({ edits: [edit], text });
  const editedDoc = parseFrontmatter(edited);

  // The frontmatter holds the field, so it reads as an object.
  const expected = Object.fromEntries(
    Object.entries(doc.toJS() as Record<string, unknown>).filter(
      ([name]) => name !== key
    )
  );

  if (
    editedDoc.errors.length > 0 ||
    findAmbiguity(editedDoc) !== undefined ||
    !isDeepStrictEqual(editedDoc.toJS(), expected)
  ) {
    return refuseLayout(`removing \`${key}\` would change what else it means`);
  }

  return {
    isOk: true,
    text: [
      recordText.slice(0, block.start),
      edited,
      recordText.slice(block.end),
    ].join(""),
  };
}

/**
 * Plan the edit that takes out whole lines, from the start of the line
 * holding `from` to the line break that ends the line holding `to`.
 */
export function removeLines(
  params: {
    /** A position on the first line to take out. @example 0 */
    from: number;

    /** A position on the last line to take out. @example 12 */
    to: number;
  } & TextParams
): TextEdit {
  const { from, text, to } = params;
  const lineEnd = findLineEnd({ index: to, text });

  return {
    end: lineEnd + readLineBreak({ index: lineEnd, text }).length,
    start: readLineStart({ index: from, text }),
    text: "",
  };
}

/**
 * Write each field's value: a field that holds one value is overwritten,
 * keeping its quotes, and a missing one is added on a line of its own.
 *
 * - A field that already holds the value is left as written.
 *
 * - The same refusals as `verifyRecord`'s guard it: no frontmatter, YAML
 *   that isn't valid or whose meaning is ambiguous, a lone carriage return,
 *   frontmatter that isn't a block mapping, a field that holds more than one
 *   value, and an edit that would mean more than intended.
 *
 * - Everything outside the edited characters, line endings included, is kept
 *   byte for byte.
 */
export function writeFields(params: WriteFieldsParams): RecordVerification {
  const { fields, text: recordText } = params;
  const parsed = parseRecord(recordText);

  if (!parsed.isOk) {
    return parsed;
  }

  const { block, doc } = parsed;
  const { text } = block;
  const map = doc.contents;

  if (!isMap(map) || !isPlaced(map) || map.flow === true) {
    return refuseLayout("the frontmatter isn't a block mapping");
  }

  const plan = planFields({ fields, map, text });

  if (!plan.isOk) {
    return refuseLayout(plan.reason);
  }

  const edited = applyEdits({ edits: plan.edits, text });
  const meaningProblem = checkFields({ doc, edited, fields });

  if (meaningProblem !== undefined) {
    return refuseLayout(meaningProblem);
  }

  return {
    isOk: true,
    text: [
      recordText.slice(0, block.start),
      edited,
      recordText.slice(block.end),
    ].join(""),
  };
}

/**
 * Check that the edited frontmatter means the original with only the fields
 * written.
 *
 * @returns why it doesn't, or `undefined` when it does.
 */
function checkFields(params: {
  /**
   * The record's frontmatter before the edits, parsed.
   *
   * @example `parseFrontmatter("status: draft\n")`
   */
  doc: Frontmatter;

  /**
   * The frontmatter's text after the edits, without its fences.
   *
   * @example `"status: stable\n"`
   */
  edited: string;

  /**
   * The fields the edits write.
   *
   * @example `[{ key: "status", value: "stable" }]`
   */
  fields: readonly FieldWrite[];
}): string | undefined {
  const { doc, edited, fields } = params;
  const names = fields.map(({ key }) => `\`${key}\``).join(" and ");
  const editedDoc = parseFrontmatter(edited);

  // A value such as `*a` reads as an alias, which can't be compared, or even
  // read, unless it resolves.
  if (editedDoc.errors.length > 0 || findAmbiguity(editedDoc) !== undefined) {
    return `the new ${names} wouldn't be valid YAML`;
  }

  // The frontmatter was checked to be a mapping, so it reads as an object.
  const expected = { ...(doc.toJS() as Record<string, unknown>) };

  for (const { key, value } of fields) {
    expected[key] = value;
  }

  return isDeepStrictEqual(editedDoc.toJS(), expected)
    ? undefined
    : `the new ${names} would be read as something else`;
}

/**
 * Write a value as a plain scalar where YAML reads it back as the same text,
 * else quoted.
 */
function formatValue(value: string): string {
  return stringify(value, { lineWidth: 0 }).trimEnd();
}

/**
 * Plan every field's edit: an overwrite of the value it holds, or a new line
 * after the field it follows, or at the end.
 *
 * - New lines at the same place are joined into one edit, in the order the
 *   fields are given, so none overlaps another.
 *
 * - New lines come first in the list: an empty value's overwrite starts
 *   where a line after it is added, and `applyEdits` applies edits that
 *   start together in the order given, from the end, so the line lands after
 *   the value.
 */
function planFields(params: {
  /**
   * The fields to write, each named once.
   *
   * @example `[{ key: "status", value: "deprecated" }]`
   */
  fields: readonly FieldWrite[];

  /**
   * The frontmatter's top-level mapping, placed in the text.
   *
   * @example `doc.contents`
   */
  map: Placed<YAMLMap>;

  /**
   * The frontmatter's text, without its fences.
   *
   * @example `"status: draft\n"`
   */
  text: string;
}): FieldsPlan {
  const { fields, map, text } = params;
  const overwrites: TextEdit[] = [];
  const insertions = new Map<number, string[]>();

  for (const { after, key, value } of fields) {
    const pair = findPair({ key, map });

    if (pair !== undefined) {
      const node = pair.value;

      if (!isScalar(node) || !isPlaced(node)) {
        return { isOk: false, reason: `\`${key}\` isn't a single value` };
      }

      if (readString(node) !== value) {
        // A quoted value keeps its quotes, and the meaning check refuses one
        // that would need escaping inside them.
        const isQuoted =
          node.type === "QUOTE_DOUBLE" || node.type === "QUOTE_SINGLE";

        overwrites.push(
          writeScalar({
            node,
            text,
            value: isQuoted ? value : formatValue(value),
          })
        );
      }

      continue;
    }

    const anchor =
      after === undefined ? undefined : findPair({ key: after, map });
    const insertAt = findLineEnd({
      index:
        anchor === undefined
          ? readNodeEnd(map)
          : Math.max(readNodeEnd(anchor.key), readNodeEnd(anchor.value)),
      text,
    });
    const lineBreak = readLineBreak({ index: insertAt, text });
    const indent = readIndent({ index: map.range[0], text });
    const lines = insertions.get(insertAt) ?? [];

    lines.push(`${lineBreak}${indent}${key}: ${formatValue(value)}`);
    insertions.set(insertAt, lines);
  }

  const added = [...insertions].map(([insertAt, lines]): TextEdit => ({
    end: insertAt,
    start: insertAt,
    text: lines.join(""),
  }));

  return { edits: [...added, ...overwrites], isOk: true };
}
