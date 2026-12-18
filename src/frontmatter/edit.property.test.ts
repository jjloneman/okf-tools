/*
 * Property tests for `verifyRecord` and `revokeRecord`: generate frontmatter
 * as data, render it in a random layout, and check the same promises on
 * every one.
 *
 * - Allowed layouts must always be edited, to exactly the intended meaning,
 *   with every other line kept byte for byte.
 *
 * - Refused layouts must always be refused with a reason, never edited.
 *
 * - The seed is fixed so CI is deterministic; a failure prints its seed and
 *   path, which `RUN_OPTIONS` takes to replay it.
 */

import fc from "fast-check";
import { DateTime } from "luxon";
import { afterEach, describe, expect, test, vi } from "vitest";
import { parseDocument } from "yaml";

import { BODY, SIGNED_AT } from "#test/records";

import type { EntryStyle } from "./types.ts";

import { currentTimestamp } from "../records.ts";
import { verifyRecord } from "./edit.ts";
import { getRecordState, getTrustTier, readRecordSummary } from "./read.ts";
import { revokeRecord } from "./revoke.ts";
import { readTime } from "./timestamps.ts";

/** One `verified` entry, any of whose keys may be missing. */
type EntryModel = {
  /**
   * The entry's `at`.
   *
   * @example `{ style: "plain", value: "2026-09-01T00:00:00Z" }`
   */
  at: Scalar | undefined;

  /**
   * The entry's `by`.
   *
   * @example `{ style: "double", value: "human: x" }`
   */
  by: Scalar | undefined;

  /**
   * An anchor or tag on the first key, when written as a block mapping.
   *
   * @example "&key "
   */
  keyProperty: string;

  /**
   * A key the edits must leave alone.
   *
   * @example `{ style: "plain", value: "x" }`
   */
  note: Scalar | undefined;
};

/** A field other than `status` and `verified`. */
type FieldModel = {
  /**
   * The field's key.
   *
   * @example "title"
   */
  key: string;

  /**
   * An anchor or tag on the key, which the edits must indent past, each
   * `&key` numbered once the record is written.
   *
   * @example "!!str "
   */
  keyProperty: string;

  /**
   * The field's value: a scalar, a `{ by, at }` mapping, or written raw.
   *
   * @example `{ style: "single", value: "Decision" }`
   */
  value: GeneratedModel | RawValue | Scalar;
};

/** A `{ by, at }` mapping, such as `generated`, and how it's laid out. */
type GeneratedModel = {
  /**
   * The mapping's `at`.
   *
   * @example `{ style: "plain", value: "2026-09-01T00:00:00Z" }`
   */
  at: Scalar;

  /** The mapping's `by`. @example `{ style: "double", value: "human: x" }` */
  by: Scalar;

  /** Whether it's a block mapping rather than inline. @example true */
  isBlock: boolean;
};

/** A value written as given, for layouts a `Scalar` can't describe. */
type RawValue = {
  /**
   * What follows the key on its line; `undefined` writes `? key` instead.
   *
   * @example " |"
   */
  head: string | undefined;

  /**
   * What the value means to YAML's failsafe schema.
   *
   * @example `"a\nb\n"`
   */
  meaning: null | string;

  /**
   * The value's further lines, indented past the key; `""` stays blank.
   *
   * @example `["  a", "  b"]`
   */
  tail: string[];
};

/** A generated record: its fields as data, and how to lay them out. */
type RecordModel = {
  /**
   * Lines that are only a comment, by the field index they precede.
   *
   * @example [0, 2]
   */
  commentsBefore: number[];

  /**
   * Each field other than `status` and `verified`.
   *
   * @example `[{ key: "title", keyProperty: "", value }]`
   */
  fields: FieldModel[];

  /**
   * How far every top-level key is indented.
   *
   * @example "  "
   */
  indent: string;

  /**
   * The line break of each line, cycled; one entry means a uniform file.
   *
   * @example `["\n", "\r\n"]`
   */
  lineBreaks: string[];

  /**
   * Where `status` goes among the fields, if the record has one.
   *
   * @example `{ comment: true, index: 1, value }`
   */
  status:
    | {
        /** Whether a comment trails the field's value. @example true */
        comment: boolean;

        /** Where `status` is placed among the other fields. @example 1 */
        index: number;

        /** The `status` value. @example `{ style: "plain", value: "draft" }` */
        value: Scalar;
      }
    | undefined;

  /**
   * The style a new entry is asked for, or none for the default.
   *
   * @example "block"
   */
  style: EntryStyle | undefined;

  /**
   * Where `verified` goes among the fields, and its layout.
   *
   * @example `{ index: 0, layout: { kind: "absent" } }`
   */
  verified: {
    /** Where `verified` is placed among the other fields. @example 0 */
    index: number;

    /** How `verified` is written. @example `{ kind: "absent" }` */
    layout: VerifiedModel;
  };

  /**
   * The signer, who must appear as an entry's `by` to be renewed.
   *
   * @example "human:jjloneman"
   */
  verifiedBy: string;
};

/** The rendered record and which of its lines an edit may touch. */
type Rendered = {
  /**
   * Each frontmatter line with its line break, fences included, no body.
   *
   * @example `["---\n", "status: draft\n", "---\n"]`
   */
  lines: string[];

  /**
   * Indexes into `lines` an edit may change.
   *
   * @example `new Set([1])`
   */
  touchable: Set<number>;

  /**
   * Indexes into `lines` of the `verified` field, which a revocation may
   * take out.
   *
   * @example `new Set([2, 3])`
   */
  verifiedIndexes: Set<number>;
};

/** One rendered frontmatter line, and whether an edit may touch it. */
type RenderedLine = {
  /**
   * Whether an edit may rewrite the line.
   *
   * @example false
   */
  isTouchable: boolean;

  /**
   * Whether the line is part of the `verified` field.
   *
   * @example true
   */
  isVerified?: boolean;

  /**
   * The line, without its line break.
   *
   * @example "verified: # key"
   */
  line: string;
};

/** One value in the generated frontmatter, and how it's quoted. */
type Scalar = {
  /**
   * How the value is written.
   *
   * @example "plain"
   */
  style: Style;

  /**
   * The value as YAML's failsafe schema reads it.
   *
   * @example "draft"
   */
  value: string;
};

/** How a scalar is written; `tagged` is plain with a `!!str` tag. */
type Style = "double" | "plain" | "single" | "tagged";

/** The layouts of `verified` the edits support. */
type VerifiedModel =
  | {
      /**
       * How far items sit past the key.
       *
       * @example "  "
       */
      blockIndent: string;

      /**
       * The list's entries, in order.
       *
       * @example `[entry]`
       */
      entries: EntryModel[];

      /**
       * The layout.
       *
       * @example "blockList"
       */
      kind: "blockList";
    }
  | {
      /**
       * The layout.
       *
       * @example "absent"
       */
      kind: "absent";
    }
  | {
      /**
       * The list's entries, in order.
       *
       * @example `[entry]`
       */
      entries: EntryModel[];

      /**
       * Whether the list spans lines, as Prettier wraps a wide one: `[` and
       * `]` on lines of their own, each item on its own with a comma.
       *
       * @example false
       */
      isWrapped: boolean;

      /**
       * The layout.
       *
       * @example "flowList"
       */
      kind: "flowList";
    }
  | {
      /**
       * The single entry.
       *
       * @example `entry`
       */
      entry: EntryModel;

      /**
       * Whether an indented comment line trails the entry.
       *
       * @example true
       */
      hasTrailingComment: boolean;

      /**
       * Whether it's a block mapping rather than inline.
       *
       * @example false
       */
      isBlock: boolean;

      /**
       * Whether an inline entry sits on the line after the key.
       *
       * @example false
       */
      isNextLine: boolean;

      /**
       * The layout.
       *
       * @example "entry"
       */
      kind: "entry";
    }
  | {
      /**
       * Whether a comment follows the null.
       *
       * @example true
       */
      comment: boolean;

      /**
       * Whether the null sits on the line after the key.
       *
       * @example false
       */
      isNextLine: boolean;

      /**
       * The layout.
       *
       * @example "null"
       */
      kind: "null";

      /**
       * How the null is written.
       *
       * @example "~"
       */
      spelling: string;
    };

/** How a refusal's reason ends when it asks for a hand edit. */
const HAND_EDIT_HINT = "; edit the record by hand";

/** The anchor a key may carry, numbered in each record so none repeats. */
const KEY_ANCHOR = "&key";

/**
 * A sign-off time after `SIGNED_AT`, for a second sign-off by the same signer.
 */
const LATER_AT = "2026-10-03T08:15:00Z";

/** Old times a generated `verified` or `generated` entry may hold. */
const OLD_ATS = ["2026-09-01T00:00:00Z", "2026-09-28T09:00:00Z"];

/** Runs per property, and the seed that makes them repeatable. */
const RUN_OPTIONS = { numRuns: 400, seed: 13 };

/** Ten years in milliseconds, the most the clock lags a generation by. */
const TEN_YEARS_MS = 10 * 365 * 24 * 60 * 60 * 1000;

/** The comment line that trails an inline entry, in the generated layouts. */
const TRAILING_COMMENT = "  # theirs";

/** Names that are safe unquoted, in flow and block context alike. */
const SAFE_NAMES = ["claude-code/model", "human:jjloneman", "human:someone"];

/** Names YAML would misread unquoted, so they're always quoted. */
const UNSAFE_NAMES = [
  "- x",
  "#x",
  "'x'",
  "[x]",
  "human: x",
  "x # y",
  "x, y",
  "human:Jose\u0301 Garci\u0301a",
  "human:Иван Петров",
  "human:Smith, Jr.",
  'human:a "b" \\c',
];

/** Every way YAML spells a plain null. */
const NULL_SPELLINGS = ["", "NULL", "Null", "null", "~"];

/** Characters that drive YAML's grammar, plus a few letters and digits. */
const YAMLISH_CHARACTERS = [
  "-",
  ":",
  "#",
  "&",
  "*",
  "!",
  "?",
  "|",
  ">",
  "{",
  "}",
  "[",
  "]",
  ",",
  "'",
  '"',
  " ",
  "\t",
  "\r",
  "\n",
  "a",
  "b",
  "d",
  "r",
  "s",
  "t",
  "v",
  "y",
  "~",
  "0",
  "1",
  "2",
  "9",
  "\u2028",
  "\uFEFF",
];

/**
 * How many layouts a block list's items take in turn: one line, a block
 * mapping, then a flow mapping wrapped over lines as Prettier wraps one.
 */
const BLOCK_LIST_LAYOUTS = 3;

/** Which of a block list's item layouts, in turn, is a block mapping. */
const BLOCK_ITEM = 1;

/** The `status` values a generated record draws from, `draft` twice. */
const STATUSES = ["deprecated", "draft", "draft", "stable", "wip"];

/** Fragments of `status` or `verified` the edits refuse, each whole. */
const REFUSED_FRAGMENTS: string[][] = [
  ["status: &s draft", "phase: *s"],
  ["status: !!str draft"],
  ["status: >-", "  draft"],
  ['"status": draft'],
  ["kind: &k draft", "status: *k"],
  ["? verified"],
  ["? verified", ": ~"],
  ["verified: &v ~", "copy: *v"],
  ["verified: !!seq []"],
  ["verified: someone"],
  ['verified: "null"'],
  ["verified: |", "  someone"],
  ["theirs: &e { by: human:someone }", "verified: [*e]"],
  ["verified: [someone]"],
  ["verified: [[a]]"],
  ["me: &m human:someone", "verified: { by: *m }"],
  ["verified: { by: human:jjloneman, at: [x] }"],
  ["verified: { by: human:jjloneman, at: &t 2026-09-01T00:00:00Z }"],
  ["verified: { by: human:jjloneman, at }"],
  ["verified:", "  - by: human:jjloneman", "    at: |", "      x"],
  ["? [status]", ": x", "status: &s draft"],
];

/** One of the given values, in any style it can be written in. */
function oneOfArb(values: string[]): fc.Arbitrary<Scalar> {
  return fc.constantFrom(...values).chain(scalarArb);
}

/** Write a scalar in its style. */
function renderScalar(scalar: Scalar): string {
  switch (scalar.style) {
    case "double": {
      return JSON.stringify(scalar.value);
    }

    case "single": {
      return `'${scalar.value.replaceAll("'", "''")}'`;
    }

    case "tagged": {
      return `!!str ${scalar.value}`;
    }

    default: {
      return scalar.value;
    }
  }
}

/** A value in any style it can be written in. */
function scalarArb(value: string): fc.Arbitrary<Scalar> {
  const styles: Style[] =
    SAFE_NAMES.includes(value) || !/[#,:[\]'-]/u.test(value)
      ? ["double", "plain", "single"]
      : ["double", "single"];

  return fc.constantFrom(...styles).map((style) => ({ style, value }));
}

/** An `at`: an old timestamp in any style, or a plain null. */
const AT_ARB: fc.Arbitrary<Scalar> = fc.oneof(
  oneOfArb(OLD_ATS),
  fc
    .constantFrom(...NULL_SPELLINGS)
    .map((value): Scalar => ({ style: "plain", value }))
);

/** An entry, which may be the signer's. */
function entryArb(verifiedBy: string): fc.Arbitrary<EntryModel> {
  const taggedAt = fc
    .constantFrom(...OLD_ATS)
    .map((value): Scalar => ({ style: "tagged", value }));

  return fc
    .record({
      at: fc.option(fc.oneof(AT_ARB, taggedAt), { nil: undefined }),
      by: fc.option(
        fc.oneof(
          scalarArb(verifiedBy),
          oneOfArb([...SAFE_NAMES, ...UNSAFE_NAMES])
        ),
        { nil: undefined }
      ),
      keyProperty: KEY_PROPERTY_ARB,
      note: fc.option(oneOfArb(["a note", "x"]), { nil: undefined }),
    })
    .map((entry) => {
      // Only another person's at may carry a tag; the signer's is refused.
      return isOwn({ entry, verifiedBy }) && entry.at?.style === "tagged"
        ? { ...entry, at: { ...entry.at, style: "plain" } }
        : entry;
    });
}

/**
 * Find the signer's entry a sign-off renews, or `-1` when it appends one.
 *
 * - The candidate is the signer's entry whose `at` is the latest timestamp,
 *   the first of any that tie, or the first when none is one.
 *
 * - It's renewed when its `at` isn't a timestamp, when `generated` has no
 *   `at`, or when its `at` is no earlier than `generated.at`; otherwise the
 *   record changed since, and a new entry is appended.
 */
function findRenewedIndex(model: RecordModel): number {
  const entries = readModelEntries(model.verified.layout);
  const ownIndexes = entries.flatMap((entry, index) =>
    isOwn({ entry, verifiedBy: model.verifiedBy }) ? [index] : []
  );

  const latest = ownIndexes.reduce(
    (found, index) =>
      readModelMillis(entries[index]?.at?.value) >
      readModelMillis(entries[found]?.at?.value)
        ? index
        : found,
    ownIndexes[0] ?? -1
  );
  const entry = entries[latest];

  return entry !== undefined && isCurrentModelEntry({ entry, model })
    ? latest
    : -1;
}

/**
 * Whether an event counts as current, by the model alone: its `at` or the
 * record's `generated.at` can't be read, or its `at` is at or after it.
 */
function isCurrentModelEntry(params: {
  /** The event. @example `{ at, by, keyProperty: "", note: undefined }` */
  entry: EntryModel;

  /** The record's model. @example `fc.sample(RECORD_ARB, 1)[0]` */
  model: RecordModel;
}): boolean {
  const { entry, model } = params;
  const ownMillis = readModelMillis(entry.at?.value);
  const generatedMillis = readModelMillis(findGeneratedEntry(model)?.at.value);

  return (
    ownMillis === Number.NEGATIVE_INFINITY ||
    generatedMillis === Number.NEGATIVE_INFINITY ||
    ownMillis >= generatedMillis
  );
}

/** Whether an entry is the signer's. */
function isOwn(params: {
  /**
   * The entry to judge.
   *
   * @example `{ at, by, keyProperty: "", note: undefined }`
   */
  entry: EntryModel;

  /**
   * The signer the entry's `by` is compared with.
   *
   * @example "human:jjloneman"
   */
  verifiedBy: string;
}): boolean {
  return params.entry.by?.value === params.verifiedBy;
}

/** Whether `revokeRecord` takes an event out: a current one of the signer's. */
function isRevoked(params: {
  /** The event. @example `{ at, by, keyProperty: "", note: undefined }` */
  entry: EntryModel;

  /** The record's model. @example `fc.sample(RECORD_ARB, 1)[0]` */
  model: RecordModel;
}): boolean {
  const { entry, model } = params;

  return (
    isOwn({ entry, verifiedBy: model.verifiedBy }) &&
    isCurrentModelEntry(params)
  );
}

/** Read a generated time as milliseconds, or -Infinity for any other text. */
function readModelMillis(value: string | undefined): number {
  return value !== undefined && OLD_ATS.includes(value)
    ? DateTime.fromISO(value).toMillis()
    : Number.NEGATIVE_INFINITY;
}

/** A `verified` layout the edits support. */
function verifiedArb(verifiedBy: string): fc.Arbitrary<VerifiedModel> {
  const entry = entryArb(verifiedBy);
  const entries = fc.array(entry, { maxLength: 3 });

  return fc.oneof(
    fc.constant<VerifiedModel>({ kind: "absent" }),
    fc.record({
      comment: fc.boolean(),
      isNextLine: fc.boolean(),
      kind: fc.constant("null" as const),
      spelling: fc.constantFrom(...NULL_SPELLINGS),
    }),
    fc.record({
      entries,
      isWrapped: fc.boolean(),
      kind: fc.constant("flowList" as const),
    }),
    fc.record({
      blockIndent: fc.constantFrom("", "  ", "    "),
      entries: fc.array(entry, { maxLength: 3, minLength: 1 }),
      kind: fc.constant("blockList" as const),
    }),
    fc.record({
      entry,
      hasTrailingComment: fc.boolean(),
      isBlock: fc.boolean(),
      isNextLine: fc.boolean(),
      kind: fc.constant("entry" as const),
    })
  );
}

/** No mark on a key, mostly, or an anchor or tag the edits must indent past. */
const KEY_PROPERTY_ARB = fc.constantFrom("", "", `${KEY_ANCHOR} `, "!!str ");

/** A field other than `status` and `verified`. */
const FIELD_ARB: fc.Arbitrary<FieldModel> = fc.oneof(
  fc.record({
    key: fc.constantFrom("note", "title", "type"),
    keyProperty: KEY_PROPERTY_ARB,
    value: oneOfArb(["Decision", "What: every export", "x # not a comment"]),
  }),
  fc.record({
    key: fc.constantFrom("generated", "note", "title", "type"),
    keyProperty: KEY_PROPERTY_ARB,
    value: fc.constantFrom<RawValue>(
      { head: "", meaning: "", tail: [] },
      { head: undefined, meaning: null, tail: [] },
      { head: " a", meaning: "a b", tail: ["  b"] },
      { head: " |", meaning: "a\nb\n", tail: ["  a", "  b"] },
      { head: " >-", meaning: "a b", tail: ["  a", "  b"] },
      { head: " |+", meaning: "a\n\n", tail: ["  a", ""] }
    ),
  }),
  fc.record({
    key: fc.constant("generated"),
    keyProperty: KEY_PROPERTY_ARB,
    value: fc.record({
      at: oneOfArb(OLD_ATS),
      by: oneOfArb(["claude-code/model"]),
      isBlock: fc.boolean(),
    }),
  })
);

/** A record in a layout the edits support. */
const RECORD_ARB: fc.Arbitrary<RecordModel> = fc
  .constantFrom(...SAFE_NAMES, ...UNSAFE_NAMES)
  .chain((verifiedBy) =>
    fc.record({
      commentsBefore: fc.array(fc.nat(4), { maxLength: 2 }),
      fields: fc.uniqueArray(FIELD_ARB, {
        maxLength: 3,
        selector: ({ key }) => key,
      }),
      indent: fc.constantFrom("", "  "),
      lineBreaks: fc.oneof(
        fc.constantFrom<string[]>(["\n"], ["\r\n"]),
        fc.array(fc.constantFrom<string>("\n", "\r\n"), {
          maxLength: 4,
          minLength: 2,
        })
      ),
      status: fc.option(
        fc.record({
          comment: fc.boolean(),
          index: fc.nat(3),
          value: oneOfArb(STATUSES),
        }),
        { nil: undefined }
      ),
      style: fc.constantFrom<EntryStyle | undefined>(
        undefined,
        "block",
        "inline",
        "match"
      ),
      verified: fc.record({
        index: fc.nat(3),
        layout: verifiedArb(verifiedBy),
      }),
      verifiedBy: fc.constant(verifiedBy),
    })
  );

/** Build the meaning the edited frontmatter must have, from the model alone. */
function expectedMeaning(model: RecordModel): Record<string, unknown> {
  const meaning = readFieldsMeaning(model);

  if (model.status !== undefined) {
    const { value } = model.status.value;

    meaning.status = value === "draft" ? "stable" : value;
  }

  const newEntry = { at: SIGNED_AT, by: model.verifiedBy.normalize("NFC") };
  const { layout } = model.verified;

  const objects = readModelEntries(layout).map(toEntryObject);
  const ownIndex = findRenewedIndex(model);

  if (ownIndex !== -1) {
    objects[ownIndex] = { ...objects[ownIndex], at: SIGNED_AT };
  }

  switch (layout.kind) {
    case "absent":
    case "null": {
      meaning.verified = isListExpected(model) ? [newEntry] : newEntry;
      break;
    }

    case "entry": {
      meaning.verified = ownIndex === -1 ? [...objects, newEntry] : objects[0];
      break;
    }

    default: {
      meaning.verified = ownIndex === -1 ? [...objects, newEntry] : objects;
    }
  }

  return meaning;
}

/**
 * Build the meaning a revoked record must have, from the model alone: the
 * signer's current entries out, their history kept, the field with them
 * when none is left, and `draft` for `stable` or for no status.
 */
function expectedRevokedMeaning(params: {
  /** Whether a sign-off of someone else's still counts. @example false */
  isHeldByOthers: boolean;

  /** The record's model. @example `fc.sample(RECORD_ARB, 1)[0]` */
  model: RecordModel;
}): Record<string, unknown> {
  const { isHeldByOthers, model } = params;
  const meaning = readFieldsMeaning(model);

  if (model.status !== undefined) {
    const { value } = model.status.value;

    meaning.status = value === "stable" && !isHeldByOthers ? "draft" : value;
  } else if (!isHeldByOthers) {
    meaning.status = "draft";
  }

  const { layout } = model.verified;
  const kept = readModelEntries(layout)
    .filter((entry) => !isRevoked({ entry, model }))
    .map(toEntryObject);

  if (layout.kind !== "entry" && kept.length > 0) {
    meaning.verified = kept;
  }

  return meaning;
}

/** The record's `generated`, when it's a `{ by, at }` mapping. */
function findGeneratedEntry(model: RecordModel): GeneratedModel | undefined {
  const field = model.fields.find(
    ({ key, value }) => key === "generated" && "by" in value
  );

  return field !== undefined && "by" in field.value ? field.value : undefined;
}

/**
 * Whether a new entry is a block mapping: never in a flow list; always under
 * `block`; and under `match`, when an entry is one, or, with none, when
 * `generated` is. Every name the model signs with fits on one line.
 */
function isBlockExpected(model: RecordModel): boolean {
  const { style, verified } = model;
  const { layout } = verified;

  if (layout.kind === "flowList" || style === "inline") {
    return false;
  }

  if (style === "block") {
    return true;
  }

  const isGeneratedBlock = findGeneratedEntry(model)?.isBlock === true;

  if (layout.kind === "entry") {
    return layout.isBlock;
  }

  // Every third item of a block list, from the second, is a block mapping.
  if (layout.kind === "blockList" && layout.entries.length > 0) {
    return layout.entries.some(
      (_entry, index) => index % BLOCK_LIST_LAYOUTS === BLOCK_ITEM
    );
  }

  return isGeneratedBlock;
}

/** Whether a sign-off of someone else's still counts in a revoked record. */
function isHeldByOthers(params: {
  /** The revoked record. @example `"---\nstatus: stable\n---\n"` */
  text: string;

  /** Whose sign-off was revoked. @example "human:jjloneman" */
  verifiedBy: string;
}): boolean {
  const summary = readRecordSummary(params);

  return summary !== undefined && getTrustTier(summary) !== "unverified";
}

/**
 * Whether a first entry, where `verified` is absent or null, goes in a `-`
 * list rather than bare: asked for, or matching a block `generated`.
 */
function isListExpected(model: RecordModel): boolean {
  const { style } = model;
  const isMatched =
    (style ?? "match") === "match" &&
    findGeneratedEntry(model)?.isBlock === true;

  return style === "block" || isMatched;
}

/** Whether `needle` appears in `haystack` in order, with gaps allowed. */
function isSubsequence(params: {
  /** The lines to look through. @example ["---", "status: draft", "---"] */
  haystack: string[];

  /** The lines that must appear in order. @example ["---", "---"] */
  needle: string[];
}): boolean {
  let position = 0;

  for (const line of params.haystack) {
    if (line === params.needle[position]) {
      position += 1;
    }
  }

  return position === params.needle.length;
}

/**
 * Number each key's anchor in a record's lines, since an anchor set a second
 * time is refused before any edit.
 */
function numberKeyAnchors(lines: readonly string[]): string[] {
  let count = 0;

  return lines.map((line) =>
    line.replaceAll(`${KEY_ANCHOR} `, () => {
      count += 1;

      return `${KEY_ANCHOR}${String(count)} `;
    })
  );
}

/** Build the meaning of every field but `status` and `verified`. */
function readFieldsMeaning(model: RecordModel): Record<string, unknown> {
  const meaning: Record<string, unknown> = {};

  for (const { key, value } of model.fields) {
    if ("tail" in value) {
      meaning[key] = value.meaning;
    } else {
      meaning[key] =
        "by" in value
          ? { at: value.at.value, by: value.by.value }
          : value.value;
    }
  }

  return meaning;
}

/** Read a record's frontmatter as YAML's failsafe schema means it. */
function readMeaning(text: string): unknown {
  const frontmatter =
    /^---\r?\n(?<frontmatter>[\s\S]*?)^---\r?$/mu.exec(text)?.groups
      ?.frontmatter ?? "";
  const doc = parseDocument(frontmatter, { schema: "failsafe" });

  expect(doc.errors).toStrictEqual([]);

  return doc.toJS();
}

/** List the entries of a generated `verified` layout, in order. */
function readModelEntries(layout: VerifiedModel): EntryModel[] {
  if (layout.kind === "entry") {
    return [layout.entry];
  }

  return layout.kind === "flowList" || layout.kind === "blockList"
    ? layout.entries
    : [];
}

/** Render a record, and note which lines the edits may touch. */
function render(model: RecordModel): Rendered {
  const { fields, indent, status, verified } = model;
  const blocks: RenderedLine[][] = fields.map((field) =>
    renderField({ field, indent }).map((line) => ({
      isTouchable: false,
      line,
    }))
  );

  const verifiedLines = renderVerified({
    indent,
    layout: verified.layout,
  }).map((line) => ({ ...line, isVerified: true }));

  if (verifiedLines.length > 0) {
    blocks.splice(Math.min(verified.index, blocks.length), 0, verifiedLines);
  }

  if (status !== undefined) {
    const comment = status.comment ? " # wip" : "";

    blocks.splice(Math.min(status.index, blocks.length), 0, [
      {
        isTouchable: true,
        line: `${indent}status: ${renderScalar(status.value)}${comment}`,
      },
    ]);
  }

  for (const before of [...model.commentsBefore].sort((a, b) => b - a)) {
    blocks.splice(Math.min(before, blocks.length), 0, [
      { isTouchable: false, line: `${indent}# a comment` },
    ]);
  }

  const body = blocks.flat();

  const all = [
    { isTouchable: false, line: "---" },
    ...body,
    { isTouchable: false, line: "---" },
  ];

  const touchable = new Set<number>();
  const verifiedIndexes = new Set<number>();
  const numbered = numberKeyAnchors(all.map(({ line }) => line));
  const lines = all.map(({ isTouchable, isVerified }, index) => {
    if (isTouchable) {
      touchable.add(index);
    }

    if (isVerified === true) {
      verifiedIndexes.add(index);
    }

    return `${numbered[index] ?? ""}${model.lineBreaks[index % model.lineBreaks.length] ?? "\n"}`;
  });

  return { lines, touchable, verifiedIndexes };
}

/** Write an entry as block mapping lines, each at `indent`. */
function renderBlockEntry(params: {
  /**
   * The entry to write.
   *
   * @example `{ at, by, keyProperty: "", note: undefined }`
   */
  entry: EntryModel;

  /** The indent of each line. @example "  " */
  indent: string;
}): string[] {
  const { entry, indent } = params;
  const lines = (["by", "at", "note"] as const).flatMap((key) => {
    const value = entry[key];

    return value === undefined ? [] : [`${key}: ${renderScalar(value)}`];
  });

  return lines.length === 0
    ? [`${indent}{}`]
    : lines.map((line, index) =>
        index === 0
          ? `${indent}${entry.keyProperty}${line}`
          : `${indent}${line}`
      );
}

/** Write a field other than `status` and `verified`. */
function renderField(params: {
  /** The field to write. @example `{ key: "title", keyProperty: "", value }` */
  field: FieldModel;

  /** The indent of each line. @example "  " */
  indent: string;
}): string[] {
  const { field, indent } = params;
  const { value } = field;
  const key = `${field.keyProperty}${field.key}`;

  if ("tail" in value) {
    const head =
      value.head === undefined
        ? `${indent}? ${key}`
        : `${indent}${key}:${value.head}`;

    return [
      head,
      ...value.tail.map((line) => (line === "" ? "" : `${indent}${line}`)),
    ];
  }

  if (!("by" in value)) {
    return [`${indent}${key}:\t${renderScalar(value)}`];
  }

  return value.isBlock
    ? [
        `${indent}${key}:`,
        `${indent}  by: ${renderScalar(value.by)}`,
        `${indent}  at: ${renderScalar(value.at)}`,
      ]
    : [
        `${indent}${key}: { by: ${renderScalar(value.by)}, at: ${renderScalar(value.at)} }`,
      ];
}

/** Write an entry as a one-line flow mapping. */
function renderFlowEntry(entry: EntryModel): string {
  const pairs = (["by", "at", "note"] as const).flatMap((key) => {
    const value = entry[key];

    return value === undefined ? [] : [`${key}: ${renderScalar(value)}`];
  });

  return pairs.length === 0 ? "{}" : `{ ${pairs.join(", ")} }`;
}

/** Write the lines of a `verified` layout an edit may rewrite throughout. */
function renderTouchableVerified(params: {
  /** How far the key is indented. @example "" */
  indent: string;

  /** The key's line, indent included, with its colon. @example "verified:" */
  key: string;

  /** How `verified` is written. @example `{ kind: "absent" }` */
  layout: VerifiedModel;
}): string[] {
  const { indent, key, layout } = params;

  switch (layout.kind) {
    case "absent": {
      return [];
    }

    case "blockList": {
      const itemIndent = `${indent}${layout.blockIndent}`;

      return [
        key,
        ...layout.entries.flatMap((entry, index) => {
          const marked = (line: string, lineIndex: number): string =>
            lineIndex === 0 ? `${itemIndent}- ${line.trimStart()}` : line;
          const lines =
            [
              [`${itemIndent}- ${renderFlowEntry(entry)}`],
              renderBlockEntry({ entry, indent: `${itemIndent}  ` }).map(
                marked
              ),
              renderWrappedFlowEntry({ entry, indent: `${itemIndent}  ` }).map(
                marked
              ),
            ].at(index % BLOCK_LIST_LAYOUTS) ?? [];

          return index === 0
            ? lines
            : [`${itemIndent}# item ${index}`, ...lines];
        }),
      ];
    }

    case "entry": {
      return [
        key,
        ...renderBlockEntry({ entry: layout.entry, indent: `${indent}  ` }),
      ];
    }

    case "flowList": {
      return layout.isWrapped
        ? [
            key,
            `${indent}  [`,
            ...layout.entries.flatMap((entry) =>
              renderWrappedFlowEntry({ entry, indent: `${indent}    ` }).map(
                (line, index, lines) =>
                  index === lines.length - 1 ? `${line},` : line
              )
            ),
            `${indent}  ]`,
          ]
        : [`${key} [${layout.entries.map(renderFlowEntry).join(", ")}]`];
    }

    case "null": {
      const comment = layout.comment ? " # none yet" : "";

      return layout.isNextLine && layout.spelling !== ""
        ? [key, `${indent}  ${layout.spelling}${comment}`]
        : [
            `${key}${layout.spelling === "" ? "" : ` ${layout.spelling}`}${comment}`,
          ];
    }
  }
}

/**
 * Write the `verified` field's lines, marking which an edit may touch.
 *
 * - Turning an inline entry into a list may touch only the entry's own line,
 *   so a key line above it and the comment line trailing it must survive.
 */
function renderVerified(params: {
  /** How far the key is indented. @example "" */
  indent: string;

  /** How `verified` is written. @example `{ kind: "absent" }` */
  layout: VerifiedModel;
}): RenderedLine[] {
  const { indent, layout } = params;
  const key = `${indent}verified:`;

  if (layout.kind === "entry" && !layout.isBlock) {
    const entry = renderFlowEntry(layout.entry);
    const trailing = layout.hasTrailingComment
      ? [{ isTouchable: false, line: `${indent}${TRAILING_COMMENT}` }]
      : [];

    return layout.isNextLine
      ? [
          { isTouchable: false, line: `${key} # key` },
          { isTouchable: true, line: `${indent}  ${entry} # one` },
          ...trailing,
        ]
      : [{ isTouchable: true, line: `${key} ${entry} # one` }, ...trailing];
  }

  return renderTouchableVerified({ indent, key, layout }).map((line) => ({
    isTouchable: true,
    line,
  }));
}

/**
 * Write an entry as Prettier wraps a wide flow mapping: `{` on the first
 * line, each field on its own with a comma, and `}` two spaces left of
 * them; an entry with no fields stays `{}`.
 */
function renderWrappedFlowEntry(params: {
  /** The entry to write. @example `{ at, by, keyProperty: "", note }` */
  entry: EntryModel;

  /** The indent of the first line, `{`'s. @example "  " */
  indent: string;
}): string[] {
  const { entry, indent } = params;
  const pairs = (["by", "at", "note"] as const).flatMap((key) => {
    const value = entry[key];

    return value === undefined ? [] : [`${key}: ${renderScalar(value)}`];
  });

  return pairs.length === 0
    ? [`${indent}{}`]
    : [
        `${indent}{`,
        ...pairs.map((pair) => `${indent}    ${pair},`),
        `${indent}  }`,
      ];
}

/** Split text into lines that keep their line breaks. */
function splitLines(text: string): string[] {
  return text.split(/(?<=\n)/u);
}

/** An entry's meaning, with only the keys it has. */
function toEntryObject(entry: EntryModel): Record<string, string> {
  return Object.fromEntries(
    (["by", "at", "note"] as const).flatMap((key) => {
      const value = entry[key];

      return value === undefined ? [] : [[key, value.value]];
    })
  );
}

describe("verifyRecord over generated layouts", () => {
  test("edits every allowed layout to exactly the intended meaning", () => {
    fc.assert(
      fc.property(RECORD_ARB, (model) => {
        // Given - a record rendered from the model
        const { lines, touchable } = render(model);
        const text = `${lines.join("")}${BODY}`;

        // When - verifying it
        const result = verifyRecord({
          at: SIGNED_AT,
          style: model.style,
          text,
          verifiedBy: model.verifiedBy,
        });

        // Then - edited, meaning the input plus the sign-off, and read back
        expect(result).toMatchObject({ isOk: true });

        const edited = result.isOk ? result.text : "";

        expect(readMeaning(edited)).toStrictEqual(expectedMeaning(model));

        expect(
          readRecordSummary({ text: edited, verifiedBy: model.verifiedBy })
            ?.verifiedAt
        ).toBe(SIGNED_AT);

        // Then - every line no edit had reason to touch kept, break included
        const untouched = lines.filter((_line, index) => !touchable.has(index));

        expect(edited.endsWith(`${lines.at(-1) ?? ""}${BODY}`)).toBe(true);

        expect(
          isSubsequence({
            haystack: splitLines(edited.slice(0, -BODY.length)),
            needle: untouched,
          })
        ).toBe(true);

        // Then - a comment trailing an inline entry stays above a new one
        const { layout } = model.verified;
        const isNew = findRenewedIndex(model) === -1;
        const isAddedBelowComment =
          layout.kind === "entry" &&
          layout.hasTrailingComment &&
          !layout.isBlock &&
          isNew;

        expect(
          !isAddedBelowComment ||
            edited.indexOf(TRAILING_COMMENT) < edited.indexOf(SIGNED_AT)
        ).toBe(true);

        // Then - the at double-quoted, and a new entry on one line, or as a
        // block mapping where the style or the record asks for one
        const editedLines = splitLines(edited);
        const atIndex = editedLines.findIndex((line) =>
          line.includes(SIGNED_AT)
        );
        const atLine = editedLines[atIndex] ?? "";
        const byLine = editedLines[atIndex - 1] ?? "";
        const by = JSON.stringify(model.verifiedBy.normalize("NFC"));
        const quote = '"';

        expect(
          atLine.includes(`${quote}${SIGNED_AT}${quote}`) &&
            !/["']$/u.test(
              atLine.slice(0, atLine.indexOf(SIGNED_AT) - quote.length)
            )
        ).toBe(true);

        const isNewWritten = isBlockExpected(model)
          ? byLine.trimEnd().endsWith(`by: ${by}`) &&
            atLine.trim() === `at: ${quote}${SIGNED_AT}${quote}`
          : atLine.includes(`{ by: ${by}, at: ${quote}${SIGNED_AT}${quote} }`);

        expect(!isNew || isNewWritten).toBe(true);

        // Then - in a wrapped flow list, a new item at the last one's indent
        const readLeading = (line: string): number =>
          line.length - line.trimStart().length;
        const isAfterWrappedItem =
          isNew &&
          layout.kind === "flowList" &&
          layout.isWrapped &&
          layout.entries.length > 0;

        expect(
          !isAfterWrappedItem || readLeading(atLine) === readLeading(byLine)
        ).toBe(true);
      }),
      RUN_OPTIONS
    );
  });

  test("changes only the signer's at when verified again", () => {
    fc.assert(
      fc.property(RECORD_ARB, (model) => {
        // Given - a record already verified once
        const text = `${render(model).lines.join("")}${BODY}`;
        const first = verifyRecord({
          at: SIGNED_AT,
          style: model.style,
          text,
          verifiedBy: model.verifiedBy,
        });
        const verified = first.isOk ? first.text : "";

        // When - verifying it again, at the same time and later
        const same = verifyRecord({
          at: SIGNED_AT,
          style: model.style,
          text: verified,
          verifiedBy: model.verifiedBy,
        });
        const later = verifyRecord({
          at: LATER_AT,
          style: model.style,
          text: verified,
          verifiedBy: model.verifiedBy,
        });

        // Then - no change, then only the timestamp, which appears once
        expect(verified.split(SIGNED_AT)).toHaveLength(2);
        expect(same).toStrictEqual({ isOk: true, text: verified });

        expect(later).toStrictEqual({
          isOk: true,
          text: verified.replace(SIGNED_AT, LATER_AT),
        });
      }),
      RUN_OPTIONS
    );
  });

  test("refuses every layout outside the allowlist, with a reason", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...REFUSED_FRAGMENTS),
        fc.array(FIELD_ARB, { maxLength: 3 }),
        fc.nat(3),
        fc.constantFrom("\n", "\r\n"),
        (fragment, fields, index, lineBreak) => {
          // Given - a refused fragment among ordinary fields
          const blocks = fields
            .filter(
              ({ key }, position) =>
                fields.findIndex((field) => field.key === key) === position
            )
            .map((field) => renderField({ field, indent: "" }));

          blocks.splice(Math.min(index, blocks.length), 0, fragment);

          const lines = numberKeyAnchors(blocks.flat());

          const text = `${["---", ...lines, "---"].join(lineBreak)}${BODY}`;

          // When - verifying it
          const result = verifyRecord({
            at: SIGNED_AT,
            text,
            verifiedBy: "human:jjloneman",
          });

          // Then - refused, asking for a hand edit
          expect(result).toMatchObject({ isOk: false });

          expect(result.isOk ? "" : result.reason).toMatch(
            new RegExp(`\`(?:status|verified)\`.*${HAND_EDIT_HINT}$`, "u")
          );
        }
      ),
      RUN_OPTIONS
    );
  });

  test("never throws, whatever the text", () => {
    const yamlish = fc.string({
      unit: fc.constantFrom(...YAMLISH_CHARACTERS),
    });

    const prefixed = fc.oneof(
      yamlish,
      yamlish.map((text) => `---\n${text}\n---\n`),
      yamlish.map((text) => `---\nstatus: draft\nverified: ${text}\n---\n`)
    );

    fc.assert(
      fc.property(prefixed, (text) => {
        // When - reading and verifying any text
        const read = (): unknown =>
          readRecordSummary({ text, verifiedBy: "human:jjloneman" });
        const verify = (): unknown =>
          verifyRecord({ at: SIGNED_AT, text, verifiedBy: "human:jjloneman" });

        // Then - a result or a refusal, never an exception
        expect(read).not.toThrow();
        expect(verify).not.toThrow();
      }),
      RUN_OPTIONS
    );
  });

  test("refuses every signer whose name holds a character an actor can't", () => {
    fc.assert(
      fc.property(
        fc.tuple(
          fc.string(),
          fc.constantFrom("\n", "\r", "\0", "\u0085", "\u202E", "\uD800"),
          fc.string()
        ),
        RECORD_ARB,
        ([before, lineBreak, after], model) => {
          // Given - any record, and a signer whose name holds a control
          // character, an override or half a surrogate pair
          const text = `${render(model).lines.join("")}${BODY}`;
          const verifiedBy = `${before}${lineBreak}${after}`;

          // When - verifying it
          const result = verifyRecord({ at: SIGNED_AT, text, verifiedBy });

          // Then - refused before any edit is planned
          expect(result).toStrictEqual({
            isOk: false,
            kind: "invalidParams",
            reason:
              "the signer's name holds a character an actor can't, such as a line break",
          });
        }
      ),
      RUN_OPTIONS
    );
  });
});

describe("revokeRecord over generated layouts", () => {
  test("takes out exactly the signer's current entries, from every allowed layout", () => {
    fc.assert(
      fc.property(RECORD_ARB, (model) => {
        // Given - a record rendered from the model
        const { lines, touchable, verifiedIndexes } = render(model);
        const text = `${lines.join("")}${BODY}`;
        const hasRevocable = readModelEntries(model.verified.layout).some(
          (entry) => isRevoked({ entry, model })
        );

        // When - revoking the signer's sign-off
        const result = revokeRecord({ text, verifiedBy: model.verifiedBy });

        // Then - left alone without a current entry of the signer's
        expect(result).toMatchObject(
          hasRevocable ? { isOk: true } : { isOk: false, kind: "noSignOff" }
        );

        if (!hasRevocable) {
          return;
        }

        // Then - edited to the meaning without the signer's current entries

        const edited = result.isOk ? result.text : "";

        // Frontmatter left with no field reads as null, not an empty mapping.
        expect(readMeaning(edited) ?? {}).toStrictEqual(
          expectedRevokedMeaning({
            isHeldByOthers: isHeldByOthers({
              text: edited,
              verifiedBy: model.verifiedBy,
            }),
            model,
          })
        );

        // Then - no sign-off of the signer's left that covers the record
        const summary = readRecordSummary({
          text: edited,
          verifiedBy: model.verifiedBy,
        });

        expect(
          summary === undefined ? "unverified" : getRecordState(summary)
        ).not.toBe("verified");

        // Then - every line outside `status` and `verified` kept, break
        // included
        const untouched = lines.filter(
          (_line, index) => !touchable.has(index) && !verifiedIndexes.has(index)
        );

        expect(edited.endsWith(`${lines.at(-1) ?? ""}${BODY}`)).toBe(true);

        expect(
          isSubsequence({
            haystack: splitLines(edited.slice(0, -BODY.length)),
            needle: untouched,
          })
        ).toBe(true);
      }),
      RUN_OPTIONS
    );
  });

  test("takes a fresh sign-off back out, keeping everyone else's", () => {
    fc.assert(
      fc.property(RECORD_ARB, (model) => {
        // Given - a record the signer has just signed off
        const text = `${render(model).lines.join("")}${BODY}`;
        const signed = verifyRecord({
          at: SIGNED_AT,
          style: model.style,
          text,
          verifiedBy: model.verifiedBy,
        });
        const verified = signed.isOk ? signed.text : "";

        // When - revoking it
        const result = revokeRecord({
          text: verified,
          verifiedBy: model.verifiedBy,
        });

        // Then - no current sign-off of the signer's left, and every other
        // entry kept, the signer's history included
        expect(result).toMatchObject({ isOk: true });

        /*
         * A sign-off turns a lone entry into a list, which keeps that entry
         * once the signer's goes. An entry the sign-off renewed was current,
         * so it comes out with the new one.
         */
        const kept = readModelEntries(model.verified.layout)
          .filter((entry) => !isRevoked({ entry, model }))
          .map(toEntryObject);
        const revoked = result.isOk ? result.text : "";
        const isHeld = isHeldByOthers({
          text: revoked,
          verifiedBy: model.verifiedBy,
        });
        const expected = expectedRevokedMeaning({
          isHeldByOthers: isHeld,
          model,
        });

        delete expected.verified;

        // The sign-off set a draft `stable`, which stays while another's holds.
        if (model.status?.value.value === "draft") {
          expected.status = isHeld ? "stable" : "draft";
        }

        if (kept.length > 0) {
          expected.verified = kept;
        }

        expect(readMeaning(revoked) ?? {}).toStrictEqual(expected);
      }),
      RUN_OPTIONS
    );
  });
});

describe("the state right after a sign-off", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Any time from 2000 to 2100, to the millisecond. */
  const timeArb = fc.date({
    max: DateTime.fromISO("2100-01-01T00:00:00Z").toJSDate(),
    min: DateTime.fromISO("2000-01-01T00:00:00Z").toJSDate(),
    noInvalidDate: true,
  });

  test("is verified, for any record the listing accepts", () => {
    fc.assert(
      fc.property(
        RECORD_ARB,
        timeArb,
        fc.integer({ max: TEN_YEARS_MS, min: 0 }),
        fc.boolean(),
        (model, generatedAt, lagMs, isBlock) => {
          // Given - a record generated at any time, and the clock no earlier,
          // since the listing refuses a record ahead of it
          const now = new Date(generatedAt.getTime() + lagMs);
          const generated: FieldModel = {
            key: "generated",
            keyProperty: "",
            value: {
              at: { style: "plain", value: generatedAt.toISOString() },
              by: { style: "plain", value: "claude-code/model" },
              isBlock,
            },
          };
          const text = `${render({
            ...model,
            fields: [
              ...model.fields.filter(({ key }) => key !== "generated"),
              generated,
            ],
          }).lines.join("")}${BODY}`;

          vi.useFakeTimers({ now, toFake: ["Date"] });

          // When - signing it off at the time the CLI stamps
          const result = verifyRecord({
            at: currentTimestamp(),
            text,
            verifiedBy: model.verifiedBy,
          });

          // Then - it reads as verified
          const summary = readRecordSummary({
            text: result.isOk ? result.text : "",
            verifiedBy: model.verifiedBy,
          });

          expect(summary && getRecordState(summary)).toBe("verified");
        }
      ),
      RUN_OPTIONS
    );
  });

  /** Two digits, out of range as often as not. */
  const pairArb = fc
    .integer({ max: 99, min: 0 })
    .map((value) => String(value).padStart(2, "0"));

  /** A real time, written in each form the timestamp check accepts. */
  const writableAtArb = fc
    .tuple(
      timeArb,
      fc.constantFrom(
        "yyyy-MM-dd'T'HH:mm:ss'Z'",
        "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
        "yyyy-MM-dd'T'HH:mm:ssZZ"
      ),
      fc.constantFrom("UTC", "UTC+5:30", "UTC-11")
    )
    .map(([time, format, zone]) =>
      DateTime.fromJSDate(time, { zone }).toFormat(format)
    );

  /**
   * Strings shaped like timestamps, valid or not, beside any string at all, so
   * both sides of the timestamp check are reached.
   */
  const atArb: fc.Arbitrary<string> = fc.oneof(
    fc.string(),
    writableAtArb,
    fc
      .tuple(
        fc.integer({ max: 9999, min: 0 }),
        pairArb,
        pairArb,
        fc.constantFrom("", "T", " ", "t"),
        fc.array(pairArb, { maxLength: 3, minLength: 1 }),
        fc.constantFrom("", ".5", ",5", ".123456789"),
        fc.constantFrom("", "Z", "z", "+02:00", "-0530", "-11", " # utc")
      )
      .map(([year, month, day, separator, times, fraction, zone]) => {
        const date = `${String(year).padStart(4, "0")}-${month}-${day}`;

        return separator === ""
          ? date
          : `${date}${separator}${times.join(":")}${fraction}${zone}`;
      })
  );

  test("accepts every timestamp in a writable form", () => {
    fc.assert(
      fc.property(writableAtArb, (at) => {
        // When - signing off a plain draft at that timestamp
        const result = verifyRecord({
          at,
          text: `---\nstatus: draft\n---\n${BODY}`,
          verifiedBy: "human:jjloneman",
        });

        // Then - accepted
        expect(result.isOk).toBe(true);
      }),
      RUN_OPTIONS
    );
  });

  test("is verified, for any timestamp it accepts", () => {
    fc.assert(
      fc.property(RECORD_ARB, atArb, (model, at) => {
        // Given - any record and any timestamp
        const text = `${render(model).lines.join("")}${BODY}`;

        // When - signing it off at that timestamp
        const result = verifyRecord({
          at,
          text,
          verifiedBy: model.verifiedBy,
        });

        // Then - when accepted, it reads as signed off no earlier than `at`
        if (!result.isOk) {
          return;
        }

        const summary = readRecordSummary({
          text: result.text,
          verifiedBy: model.verifiedBy,
        });

        expect({
          isReadable: readTime(at).isValid,
          state: summary && getRecordState({ ...summary, generatedAt: at }),
        }).toStrictEqual({ isReadable: true, state: "verified" });
      }),
      RUN_OPTIONS
    );
  });
});
