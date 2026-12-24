/*
 * Reads one version's `verified` events, and writes an added one's fields,
 * for `merge-verified.ts`, and names an event, for `signed-stamps.ts` too.
 *
 * - An event is read as its fields, each key's text or null, and its
 *   identity: its `by`, normalized, and its `at` as an instant.
 *
 * - A `verified` whose events can't be carried across unchanged is refused
 *   with why: a comment, anchor, alias or tag, a value that isn't text or
 *   null, or an event written twice.
 */

import {
  isAlias,
  isMap,
  isScalar,
  isSeq,
  type Pair,
  parse,
  Scalar,
} from "yaml";

import type { Outcome } from "../outcome.ts";
import type { EventFields } from "./event-layout.ts";

import { normalizeActor } from "../actor.ts";
import { parseRecord } from "./fields.ts";
import { writeQuoted } from "./meaning.ts";
import {
  ENTRY_KEYS,
  type Frontmatter,
  FRONTMATTER_KEYS,
  readNodeEnd,
} from "./shared.ts";
import { readTime } from "./timestamps.ts";
import { isNullScalar, readString } from "./values.ts";

/**
 * The characters JSON leaves as they are that a YAML 1.1 reader takes as a
 * line break or that YAML 1.2 can't print raw, so an added value escapes
 * them: DEL, NEL, and the line and paragraph separators.
 */
const UNPRINTABLE = /[\u007F\u0085\u2028\u2029]/gu;

/** The base a `\u` escape writes a code point in. */
const HEX = 16;

/** How many hex digits a `\u` escape holds. */
const HEX_DIGITS = 4;

/** A key written without quotes in an added event. */
const PLAIN_KEY = /^[A-Za-z_][\w-]*$/u;

/** One `verified` event: its identity, and its keys and values. */
export type Event = {
  /**
   * Its keys and values, `null` for a null one, in the order written.
   *
   * @example `[["by", "human:a"], ["at", "2026-10-02T00:00:00Z"]]`
   */
  fields: readonly (readonly [string, null | string])[];

  /**
   * Who and when, the same for the same event on every side.
   *
   * @example `'["human:a",1790899200000]'`
   */
  identity: string;

  /**
   * Its `at` in milliseconds, or `undefined` when it can't be read.
   *
   * @example 1790899200000
   */
  millis: number | undefined;
};

/** One version of the record: its `verified` field's text, and its events. */
export type Side = {
  /**
   * Its events, in the order written, or why they can't be merged.
   *
   * @example `{ isOk: true, value: [] }`
   */
  events: Outcome<readonly Event[]>;

  /**
   * The `verified` field's text, from its key's end to its value's, or
   * `undefined` when it has none.
   *
   * @example `": { by: human:a, at: 2026-10-02T00:00:00Z }"`
   */
  field: string | undefined;
};

/**
 * Name an event by who and when, the same for the same event on every side:
 * its `by`, normalized, and its `at` as an instant, or as written when it
 * can't be read.
 */
export function identifyEvent(params: {
  /** Its `at`, if it has one. @example "2026-10-02T00:00:00Z" */
  at: null | string;

  /** Its `by`, if it has one. @example "human:a" */
  by: null | string;
}): string {
  const { at, by } = params;

  return JSON.stringify([
    by === null ? null : normalizeActor(by),
    readMillis(at) ?? at,
  ]);
}

/**
 * Read a frontmatter's `verified` events, none when it's absent or null, or
 * why the merge can't carry them across without changing them.
 */
export function readFieldEvents(doc: Frontmatter): Outcome<readonly Event[]> {
  const value = readVerifiedPair(doc)?.value;

  if (value === undefined || (isScalar(value) && isNullScalar(value))) {
    return { isOk: true, value: [] };
  }

  if (!isPlainNode(value)) {
    return {
      isOk: false,
      reason:
        "a version's `verified` holds a comment, an anchor, an alias or a tag",
    };
  }

  const events = (isSeq(value) ? value.items : [value]).map(readEvent);

  if (!events.every((event) => event !== undefined)) {
    return {
      isOk: false,
      reason:
        "a version's `verified` holds an event that isn't a mapping of text",
    };
  }

  const identities = new Set(events.map(({ identity }) => identity));

  return identities.size === events.length
    ? { isOk: true, value: events }
    : {
        isOk: false,
        reason: "a version's `verified` holds the same event twice",
      };
}

/**
 * Read one version: its `verified` field's text and its events, none for an
 * empty ancestor, as git passes one for a file both sides added.
 */
export function readSide(recordText: string): Outcome<Side> {
  if (recordText === "") {
    return {
      isOk: true,
      value: { events: { isOk: true, value: [] }, field: undefined },
    };
  }

  const parsed = parseRecord(recordText);

  if (!parsed.isOk) {
    return {
      isOk: false,
      reason: `a version can't be read as a record, since ${parsed.reason}`,
    };
  }

  const { block, doc } = parsed;
  const pair = readVerifiedPair(doc);

  // A field written the same on every side is never edited, so whether its
  // events can be merged matters only once the sides differ.
  return {
    isOk: true,
    value: {
      events: readFieldEvents(doc),
      field:
        pair === undefined
          ? undefined
          : block.text.slice(readNodeEnd(pair.key), readNodeEnd(pair.value)),
    },
  };
}

/**
 * Write an added event's fields as YAML text, for `event-layout.ts` to lay
 * out: a key plain where it can be, each value quoted as `writeQuoted` picks
 * the quotes, and a null as `~`.
 */
export function writeEventFields(event: Event): EventFields {
  return event.fields.map(([key, value]) => [
    PLAIN_KEY.test(key) ? key : writeEventText(key),
    value === null ? "~" : writeEventText(value),
  ]);
}

/** Whether a YAML 1.2 core reader takes a plain value as text. */
function isCoreText(value: string): boolean {
  return typeof parse(value, { schema: "core" }) === "string";
}

/**
 * Whether a node and everything in it carries no anchor, alias, tag or
 * comment, which the edits couldn't keep in place across versions.
 */
function isPlainNode(node: unknown): boolean {
  if (isAlias(node)) {
    return false;
  }

  if (isScalar(node) || isMap(node) || isSeq(node)) {
    const hasProperties =
      node.anchor !== undefined ||
      node.tag !== undefined ||
      (node.comment ?? undefined) !== undefined ||
      (node.commentBefore ?? undefined) !== undefined;

    if (hasProperties) {
      return false;
    }
  }

  if (isMap(node)) {
    return node.items.every(
      ({ key, value }) => isPlainNode(key) && isPlainNode(value)
    );
  }

  return isSeq(node) ? node.items.every(isPlainNode) : true;
}

/**
 * Read one event's identity and fields, or nothing when it isn't a mapping
 * of text keys to text or null values.
 *
 * - A plain value a YAML 1.2 core reader takes as a number or a boolean,
 *   such as `5` or `true`, isn't text, since an added event writes each
 *   value double-quoted, which would make it text.
 */
function readEvent(node: unknown): Event | undefined {
  if (!isMap(node)) {
    return undefined;
  }

  const fields: [string, null | string][] = [];

  for (const { key, value } of node.items) {
    const name = readString(key);

    if (name === undefined || !isScalar(value)) {
      return undefined;
    }

    const isNull = isNullScalar(value);
    const text = String(value.value);

    if (!isNull && value.type === Scalar.PLAIN && !isCoreText(text)) {
      return undefined;
    }

    fields.push([name, isNull ? null : text]);
  }

  // Read from the fields, as the event is written back, so an added event
  // always reads back as the same event.
  const read = (key: string): null | string =>
    fields.find(([name]) => name === key)?.[1] ?? null;
  const by = read(ENTRY_KEYS.by);
  const at = read(ENTRY_KEYS.at);

  return {
    fields,
    identity: identifyEvent({ at, by }),
    millis: readMillis(at),
  };
}

/** Read an `at` in milliseconds, or nothing when it can't be read. */
function readMillis(at: null | string): number | undefined {
  const time = at === null ? undefined : readTime(at);

  return time?.isValid === true ? time.toMillis() : undefined;
}

/** Find the top-level `verified` pair, if the frontmatter has one. */
function readVerifiedPair(doc: Frontmatter): Pair | undefined {
  return isMap(doc.contents)
    ? doc.contents.items.find(
        ({ key }) => readString(key) === FRONTMATTER_KEYS.verified
      )
    : undefined;
}

/**
 * Write a value double-quoted, as JSON writes it, which YAML reads back as
 * written, escaping what JSON leaves raw that YAML can't print.
 */
function writeDoubleQuoted(value: string): string {
  return JSON.stringify(value).replaceAll(
    UNPRINTABLE,
    (character) =>
      `\\u${character.charCodeAt(0).toString(HEX).padStart(HEX_DIGITS, "0")}`
  );
}

/**
 * Write an added event's key or value, in the quotes every value okf-tools
 * writes takes, unless it holds a character YAML can't print raw, which only
 * double quotes can escape.
 */
function writeEventText(value: string): string {
  return value.search(UNPRINTABLE) === -1
    ? writeQuoted(value)
    : writeDoubleQuoted(value);
}
