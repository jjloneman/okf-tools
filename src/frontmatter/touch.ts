/*
 * Re-stamps a record's `generated` after an edit, in place, as `verifyRecord`
 * edits `verified`.
 *
 * - Edits replace only the characters they change, at the positions the
 *   parser reports, and the result is checked to mean the original plus the
 *   new `generated`, and `status: draft` when asked, before it's returned.
 *
 * - It never adds or changes `verified`, so a signed-off record reads as
 *   changed until it's signed off again.
 *
 * - It writes the reason for the re-stamp as `x-okf-restamp-reason`, or
 *   takes out an old one, since a reason explains only the stamp it was
 *   written with.
 *
 * - Nothing here touches the file system or the clock; the caller passes the
 *   timestamp in.
 */

import { isDeepStrictEqual } from "node:util";
import { isMap, isScalar, stringify, type YAMLMap } from "yaml";

import type { RecordVerification } from "./edit.ts";

import {
  hasUnwritableCharacter,
  normalizeActor,
  UNWRITABLE_ACTOR,
} from "../actor.ts";
import { DRAFT_LINE, planDraftStatus } from "./draft-status.ts";
import { findFenceProblem, splitFrontmatter } from "./fence.ts";
import { removeField, writeFields } from "./fields.ts";
import { createEntry, findAmbiguity, writeQuoted } from "./meaning.ts";
import { findLineEnd, readIndent, readLineBreak } from "./position.ts";
import { refuseLayout } from "./refuse.ts";
import {
  describeYamlErrors,
  ENTRY_KEYS,
  findPair,
  type Frontmatter,
  FRONTMATTER_KEYS,
  isPlaced,
  parseFrontmatter,
  type Placed,
  readNodeEnd,
} from "./shared.ts";
import {
  applyEdits,
  type TextEdit,
  writeOverEmpty,
  writeScalar,
} from "./text-edit.ts";
import { isWritableTimestamp } from "./timestamps.ts";
import { RECORD_STATUSES, REFUSAL_KINDS, type Timestamp } from "./types.ts";
import { isEmptyScalar } from "./values.ts";

/** What `touchRecord` needs: the record, who edited it, when, and why. */
export type TouchRecordParams = {
  /**
   * The time to write as `generated.at`, as RFC 3339 profiles ISO 8601.
   *
   * @example "2026-11-25T21:24:51Z"
   */
  at: Timestamp;

  /**
   * Who edited the record, written as `generated.by`.
   *
   * @example "claude-code/claude-opus-5-5"
   */
  by: string;

  /**
   * Why the record was re-stamped, written as `x-okf-restamp-reason`, as
   * the merge driver says why it re-stamped a merged record; `undefined`
   * takes out any reason an earlier re-stamp wrote.
   *
   * @example
   * "a merge combined two versions, so no sign-off covers the merged text"
   */
  reason: string | undefined;

  /**
   * Whether to set a `stable` record, or one with no `status`, back to
   * `status: draft`.
   *
   * @example true
   */
  shouldDraft: boolean;

  /**
   * The record's text, frontmatter included.
   *
   * @example `"---\ntype: Decision\ngenerated: { by: a/1, at: 2026-01-01T00:00:00Z }\n---\n"`
   */
  text: string;
};

/** The edits that re-stamp a record, or why they can't be made. */
type TouchPlan =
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

/**
 * Re-stamp a record's `generated`: `by` becomes `by`, and `at` becomes `at`,
 * each added when it's missing, and `generated` added after `status`, or at
 * the end, when the record has none.
 *
 * - Both are written double-quoted, `by` composed (NFC), as `createEntry`
 *   writes a sign-off, whatever quotes they had.
 *
 * - With `shouldDraft`, a `stable` status becomes `draft`, and a record with
 *   none gains it, as `planDraftStatus` plans; any other status is left as
 *   it is.
 *
 * - With a `reason`, `x-okf-restamp-reason` is written at the end of the
 *   frontmatter, in place of any; without one, any is taken out, as
 *   `writeFields` and `removeField` edit, under their refusals too.
 *
 * - The same refusals as `verifyRecord`'s guard it: no frontmatter, YAML
 *   that isn't valid or whose meaning is ambiguous, a lone carriage return,
 *   a `generated` that isn't a mapping, a draft status it can't write, and
 *   an edit that would mean more than intended.
 *
 * - Everything outside the edited characters, line endings included, is kept
 *   byte for byte.
 */
export function touchRecord(params: TouchRecordParams): RecordVerification {
  const { at, reason, shouldDraft, text: recordText } = params;
  const by = normalizeActor(params.by);

  if (hasUnwritableCharacter(by)) {
    return {
      isOk: false,
      kind: REFUSAL_KINDS.invalidParams,
      reason: `the producer's name ${UNWRITABLE_ACTOR}`,
    };
  }

  if (
    reason !== undefined &&
    (reason.trim() === "" || /[\n\r]/u.test(reason))
  ) {
    return {
      isOk: false,
      kind: REFUSAL_KINDS.invalidParams,
      reason: "the reason must be one line of text",
    };
  }

  if (!isWritableTimestamp(at)) {
    return {
      isOk: false,
      kind: REFUSAL_KINDS.invalidParams,
      reason: `the timestamp ${JSON.stringify(at)} isn't an RFC 3339 date and time with seconds and a zone, such as 2026-10-02T13:30:00Z`,
    };
  }

  const block = splitFrontmatter(recordText);

  if (block === undefined) {
    return {
      isOk: false,
      kind: REFUSAL_KINDS.noFrontmatter,
      reason: findFenceProblem(recordText) ?? "no frontmatter block",
    };
  }

  const { lineBreak, text } = block;
  const doc = parseFrontmatter(text);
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
  if (/\r(?!\n)/u.test(text)) {
    return refuseLayout({
      problem:
        "the frontmatter holds a carriage return that doesn't end a line",
    });
  }

  const ambiguity = findAmbiguity(doc);

  if (ambiguity !== undefined) {
    return refuseLayout({ problem: ambiguity });
  }

  const plan = planTouch({ at, by, doc, lineBreak, shouldDraft, text });

  if (!plan.isOk) {
    return refuseLayout({ problem: plan.reason });
  }

  const edited = applyEdits({ edits: plan.edits, text });
  const meaningProblem = checkTouch({
    at,
    by,
    doc,
    edited,
    isDrafted: plan.isDrafted,
  });

  if (meaningProblem !== undefined) {
    return refuseLayout({ problem: meaningProblem });
  }

  const restamped = [
    recordText.slice(0, block.start),
    edited,
    recordText.slice(block.end),
  ].join("");

  const removed = removeField({
    key: FRONTMATTER_KEYS.restampReason,
    text: restamped,
  });

  /*
   * A new reason replaces the old one's line rather than its value, which
   * would keep its quotes and refuse a reason holding one of them; it goes
   * at the end, where an unlisted key never breaks the `key-order` rule.
   */
  return reason === undefined || !removed.isOk
    ? removed
    : writeFields({
        fields: [{ key: FRONTMATTER_KEYS.restampReason, value: reason }],
        text: removed.text,
      });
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

/**
 * Check that the edited frontmatter means the original with only the
 * intended changes: `generated.by` and `generated.at`, and `status: draft`
 * when it was set back.
 *
 * @returns why it doesn't, or `undefined` when it does.
 */
function checkTouch(params: {
  /** The time written as `generated.at`. @example "2026-11-25T21:24:51Z" */
  at: Timestamp;

  /** Who edited the record, written as `generated.by`. @example "human:jj" */
  by: string;

  /**
   * The record's frontmatter before the edits.
   *
   * @example `parseFrontmatter("type: Decision\n")`
   */
  doc: Frontmatter;

  /** The frontmatter's text after the edits. @example `"type: Decision\n"` */
  edited: string;

  /** Whether the edits set the status back to `draft`. @example false */
  isDrafted: boolean;
}): string | undefined {
  const { at, by, doc, edited, isDrafted } = params;

  // Both values are written double-quoted, so the edit always parses; an
  // anchor on `generated` or its values can still make it mean more.
  const editedDoc = parseFrontmatter(edited);
  const original: unknown = doc.toJS();
  const expected: Record<string, unknown> = isPlainRecord(original)
    ? { ...original }
    : {};
  const generated = expected[FRONTMATTER_KEYS.generated];

  expected[FRONTMATTER_KEYS.generated] = {
    ...(isPlainRecord(generated) ? generated : {}),
    [ENTRY_KEYS.at]: at,
    [ENTRY_KEYS.by]: by,
  };

  if (isDrafted) {
    expected[FRONTMATTER_KEYS.status] = RECORD_STATUSES.draft;
  }

  return isDeepStrictEqual(editedDoc.toJS(), expected)
    ? undefined
    : "the new `generated` would be read as something else";
}

/** Whether a value read from YAML is a mapping, as a plain object. */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Plan the edits that write `by` and `at` into the `generated` mapping that
 * holds them, renewing each that's a single value and adding each missing.
 */
function planGeneratedFields(params: {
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

/** Plan every edit: the status, when asked, and `generated`. */
function planTouch(params: {
  /** The time to write as `generated.at`. @example "2026-11-25T21:24:51Z" */
  at: Timestamp;

  /** Who edited the record, to write as `generated.by`. @example "human:jj" */
  by: string;

  /**
   * The record's parsed frontmatter.
   *
   * @example `parseFrontmatter("type: Decision\n")`
   */
  doc: Frontmatter;

  /** The record's line break, which new lines use. @example `"\n"` */
  lineBreak: string;

  /** Whether to set a `stable` record back to `draft`. @example true */
  shouldDraft: boolean;

  /** The frontmatter, without its fences. @example `"type: Decision\n"` */
  text: string;
}): TouchPlan {
  const { at, by, doc, shouldDraft, text } = params;
  const field = `${FRONTMATTER_KEYS.generated}: ${stringify(
    createEntry({ at, verifiedBy: by }),
    { lineWidth: 0 }
  ).trimEnd()}`;
  const map = doc.contents;

  // Frontmatter of only comments, or nothing, parses to no mapping, so the
  // field can only go at its end.
  if (map === null) {
    const lineBreak =
      text === ""
        ? params.lineBreak
        : readLineBreak({
            index: findLineEnd({ index: text.length, text }),
            text,
          });

    return {
      edits: [
        {
          end: text.length,
          start: text.length,
          text: [...(shouldDraft ? [DRAFT_LINE] : []), field]
            .map((line) => `${line}${lineBreak}`)
            .join(""),
        },
      ],
      isDrafted: shouldDraft,
      isOk: true,
    };
  }

  if (!isMap(map) || !isPlaced(map)) {
    return { isOk: false, reason: "the frontmatter isn't a mapping" };
  }

  const statusPlan = shouldDraft
    ? planDraftStatus({ doc, map, text })
    : { edits: [], isOk: true as const };

  if (!statusPlan.isOk) {
    return statusPlan;
  }

  const statusEdits = statusPlan.edits;
  const isDrafted = statusEdits.length > 0;
  const statusPair = findPair({ key: FRONTMATTER_KEYS.status, map });
  const generatedPair = findPair({ key: FRONTMATTER_KEYS.generated, map });
  const generated = generatedPair?.value;

  if (generatedPair === undefined) {
    const insertAt = findLineEnd({
      index:
        statusPair === undefined
          ? readNodeEnd(map)
          : Math.max(
              readNodeEnd(statusPair.key),
              readNodeEnd(statusPair.value)
            ),
      text,
    });
    const lineBreak = readLineBreak({ index: insertAt, text });
    const indent = readIndent({ index: map.range[0], text });

    // The status comes last: where both start together, `applyEdits` applies
    // them in this order, so its text lands before `generated`'s.
    return {
      edits: [
        {
          end: insertAt,
          start: insertAt,
          text: `${lineBreak}${indent}${field}`,
        },
        ...statusEdits,
      ],
      isDrafted,
      isOk: true,
    };
  }

  if (isScalar(generated) && isPlaced(generated) && isEmptyScalar(generated)) {
    return {
      edits: [
        ...statusEdits,
        writeOverEmpty({
          node: generated,
          text,
          value: field.slice(`${FRONTMATTER_KEYS.generated}: `.length),
        }),
      ],
      isDrafted,
      isOk: true,
    };
  }

  if (!isMap(generated) || !isPlaced(generated)) {
    return { isOk: false, reason: "`generated` isn't a mapping" };
  }

  const fields = planGeneratedFields({ at, by, map: generated, text });

  return fields.isOk
    ? { edits: [...statusEdits, ...fields.edits], isDrafted, isOk: true }
    : fields;
}
