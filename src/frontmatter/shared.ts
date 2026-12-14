/*
 * The types, constants, and helpers that reading and editing a record's
 * frontmatter share.
 *
 * - The parser uses YAML's failsafe schema, so every value reads as the text
 *   written, such as a title of `0o17`, and nulls are recognized by spelling.
 *
 * - Keys are compared by YAML 1.2's core schema, as OKF reads them, so `~`
 *   and `null` are one key, and `1` and `"1"` are two.
 */

import { DateTime } from "luxon";
import {
  type Alias,
  type Document,
  isAlias,
  isCollection,
  isMap,
  isNode,
  isPair,
  isScalar,
  isSeq,
  type Node,
  type Pair,
  parseDocument,
  type Range,
  type Scalar,
  visit,
  type YAMLMap,
} from "yaml";

import { isSameActor } from "../actor.ts";
import { isSameKey } from "./core-schema.ts";
import {
  ENTRY_STYLES,
  type EntryStyle,
  RECORD_STATUSES,
  type RecordStatus,
  type Timestamp,
  type VerifyRecordParams,
} from "./types.ts";
import { isNullScalar, readTimestamp } from "./values.ts";

/** The keys of one `verified` or `generated` entry. */
export const ENTRY_KEYS = {
  at: "at",
  by: "by",
} as const;

/**
 * The frontmatter keys the frontmatter modules read or write.
 *
 * - OKF v0.3 requires only `type` and lets producers add any key, so this is
 *   their working set, not the format's full list.
 */
export const FRONTMATTER_KEYS = {
  description: "description",
  generated: "generated",
  restampReason: "x-okf-restamp-reason",
  staleAfter: "stale_after",
  status: "status",
  supersededBy: "superseded_by",
  tags: "tags",
  title: "title",
  type: "type",
  verified: "verified",
} as const;

/**
 * The statuses OKF defines, as a set for the type guard to look values up in.
 *
 * - Typed as `ReadonlySet<string>`, so `has` accepts any string, not only a
 *   status already known to be one.
 */
const RECORD_STATUS_VALUES: ReadonlySet<string> = new Set(
  Object.values(RECORD_STATUSES)
);

/** The styles a new entry can take, as a refusal lists them. */
export const ENTRY_STYLE_NAMES: string = Object.values(ENTRY_STYLES).join(", ");

/** The styles a new entry can take, to check a value against. */
const ENTRY_STYLE_VALUES: ReadonlySet<unknown> = new Set(
  Object.values(ENTRY_STYLES)
);

/** A four-digit year, month and day, such as `2026-11-11`. */
const TIMESTAMP_DATE = String.raw`\d{4}-\d{2}-\d{2}`;

/** An hour from 00 to 23, as luxon reads it. */
const TIMESTAMP_HOUR = String.raw`(?:[01]\d|2[0-3])`;

/** Minutes or seconds, from 00 to 59. */
const TIMESTAMP_MINUTE = String.raw`[0-5]\d`;

/**
 * The time of day, RFC 3339's `partial-time`: hours, minutes and seconds,
 * then an optional fraction after a period.
 */
const TIMESTAMP_TIME =
  String.raw`${TIMESTAMP_HOUR}:${TIMESTAMP_MINUTE}:${TIMESTAMP_MINUTE}` +
  String.raw`(?:\.\d+)?`;

/** A signed hours-and-minutes offset, RFC 3339's `time-numoffset`. */
const TIMESTAMP_NUMERIC_OFFSET =
  String.raw`[+-]${TIMESTAMP_HOUR}` + String.raw`:${TIMESTAMP_MINUTE}`;

/**
 * A timestamp in one of OKF v0.3's two forms (§5): RFC 3339's `date-time`,
 * with its offset, or its `full-date` alone.
 *
 * - RFC 3339 lets `T` and `Z` be lower case, so a reader takes them.
 *
 * - Hours, minutes and offsets are range-checked here, since luxon reads
 *   `24:00` and `+99:99`; luxon then checks the calendar, so a day the month
 *   lacks is refused.
 *
 * - A leap second, `:60`, is refused, since luxon can't hold one.
 */
const READABLE_TIMESTAMP = new RegExp(
  String.raw`^${TIMESTAMP_DATE}` +
    String.raw`(?:[Tt]${TIMESTAMP_TIME}(?:[Zz]|${TIMESTAMP_NUMERIC_OFFSET}))?$`,
  "u"
);

/**
 * The shape of a timestamp `verifyRecord` and `touchRecord` write: RFC 3339's
 * `date-time`, with seconds, an upper-case `T`, and `Z` or an offset.
 *
 * - A date alone can't say when on the day the sign-off was made.
 *
 * - A decimal comma would end the value inside `{ by, at }`, and §5 has no
 *   comma, so a fraction takes a period.
 */
const WRITABLE_TIMESTAMP = new RegExp(
  String.raw`^${TIMESTAMP_DATE}T${TIMESTAMP_TIME}` +
    String.raw`(?:Z|${TIMESTAMP_NUMERIC_OFFSET})$`,
  "u"
);

/** A key of a `verified` or `generated` entry. */
export type EntryKey = (typeof ENTRY_KEYS)[keyof typeof ENTRY_KEYS];

/** What a layout check on one node needs: the node, its name, the text. */
export type FieldNodeParams = {
  /**
   * The field as a refusal names it.
   *
   * @example "`verified`"
   */
  field: string;

  /**
   * The node to check, which may be missing.
   *
   * @example `doc.get("status", true)`
   */
  node: unknown;
} & TextParams;

/** What `findOwnEntry` needs: the parsed frontmatter, and whose entry. */
export type FindOwnEntryParams = {
  /**
   * The frontmatter, parsed, or a copy of it.
   *
   * @example `parseFrontmatter("verified: { by: human:jjloneman }")`
   */
  doc: Document;
} & Pick<VerifyRecordParams, "verifiedBy">;

/** A record's frontmatter, parsed with every value as text. */
export type Frontmatter = Document.Parsed;

/** A frontmatter key the frontmatter modules read or write. */
export type FrontmatterKey =
  (typeof FRONTMATTER_KEYS)[keyof typeof FRONTMATTER_KEYS];

/** A mapping's pair whose key is a single value, with where it sits. */
export type KeyedPair = Pair<Placed<Scalar>>;

/** A parsed node, with where it sits in the text. */
export type Placed<T extends Node> = {
  /**
   * Where the node starts, where its content ends, and where it ends with any
   * trailing comment.
   *
   * @example [14, 28, 28]
   */
  range: Range;
} & T;

/** An anchor set a second time, and the node that sets it again. */
export type RepeatedAnchor = {
  /**
   * The anchor's name, without its `&`.
   *
   * @example "t"
   */
  anchor: string;

  /**
   * The node that sets it the second time, whose range starts after the `&`.
   *
   * @example `doc.get("description", true)`
   */
  node: Placed<Node>;
};

/** What `resolveAlias` needs: the document holding the anchor, the node. */
export type ResolveAliasParams = {
  /**
   * The document to look the anchor up in.
   *
   * @example `parseFrontmatter("a: &x 1\nb: *x")`
   */
  doc: Document;

  /**
   * The node, which may be an alias.
   *
   * @example `doc.get("b", true)`
   */
  node: unknown;
};

/** The frontmatter's text, which every parsed range points into. */
export type TextParams = {
  /**
   * The frontmatter, without its fences.
   *
   * @example `"status: draft\nverified:"`
   */
  text: string;
};

/** What `findPair` needs: the mapping, and which key. */
type FindPairParams = {
  /**
   * The key, without its colon.
   *
   * @example "status"
   */
  key: EntryKey | FrontmatterKey;

  /**
   * The mapping to search.
   *
   * @example `doc.contents`
   */
  map: YAMLMap;
};

/** What `isSignersBy` needs: an entry's `by`, and the signer. */
type IsSignersByParams = {
  /**
   * The entry's `by`, resolved, or anything else, which names nobody.
   *
   * @example `entry.get("by", true)`
   */
  by: unknown;
} & Pick<VerifyRecordParams, "verifiedBy">;

/** What `readField` needs: the document, the mapping, and which key. */
type ReadFieldParams = {
  /**
   * The key to read.
   *
   * @example "at"
   */
  key: EntryKey | FrontmatterKey;

  /**
   * The mapping, or an alias of one, or anything else, which reads as nothing.
   *
   * @example `doc.contents`
   */
  map: unknown;
} & Pick<ResolveAliasParams, "doc">;

/** Say why a frontmatter whose anchor is set a second time is refused. */
export function describeRepeatedAnchor(anchor: string): string {
  return `the anchor \`&${anchor}\` is set a second time`;
}

/** Say why an alias whose anchor isn't set before it can't be read. */
export function describeUnresolvedAlias(alias: Alias): string {
  return `the alias \`*${alias.source}\` names no anchor set before it`;
}

/** Join the parser's errors into one reason, or `undefined` for none. */
export function describeYamlErrors(doc: Frontmatter): string | undefined {
  const messages = doc.errors.map(({ message }) => message);

  return messages.length === 0
    ? undefined
    : `frontmatter isn't valid YAML: ${messages.join("\n")}`;
}

/**
 * Find which of the signer's entries counts: the one whose `at` is latest
 * once read, the first of any that tie, or the first entry when none reads.
 *
 * - The reads, the edits, and the meaning check all pick with this, so the
 *   entry an edit renews is the one the state is judged by.
 */
export function findLatestIndex(
  timestamps: readonly (Timestamp | undefined)[]
): number {
  let latestIndex = 0;
  let latestMillis = Number.NEGATIVE_INFINITY;

  timestamps.forEach((timestamp, index) => {
    const time = timestamp === undefined ? undefined : readTime(timestamp);

    if (time?.isValid === true && time.toMillis() > latestMillis) {
      latestIndex = index;
      latestMillis = time.toMillis();
    }
  });

  return latestIndex;
}

/**
 * Find `verifiedBy`'s entry, resolving aliases, for the reads and the meaning
 * check; the edits find it in the editable layout instead.
 *
 * - With several entries by the signer, the one with the latest readable `at`
 *   counts, as OKF reads `verified`; `findLatestIndex` picks it for both.
 */
export function findOwnEntry(params: FindOwnEntryParams): undefined | YAMLMap {
  const { doc, verifiedBy } = params;

  const verified = readField({
    doc,
    key: FRONTMATTER_KEYS.verified,
    map: doc.contents,
  });

  const entries: unknown[] = isSeq(verified) ? verified.items : [verified];

  const ownEntries = entries
    .map((entry) => resolveAlias({ doc, node: entry }))
    .filter(
      (entry): entry is YAMLMap =>
        isMap(entry) &&
        isSignersBy({
          by: readField({ doc, key: ENTRY_KEYS.by, map: entry }),
          verifiedBy,
        })
    );

  return ownEntries[
    findLatestIndex(
      ownEntries.map((entry) =>
        readTimestamp(readField({ doc, key: ENTRY_KEYS.at, map: entry }))
      )
    )
  ];
}

/** Find a mapping's pair whose key is the given single value. */
export function findPair(params: FindPairParams): KeyedPair | undefined {
  const { key, map } = params;

  return map.items.find(
    (pair): pair is KeyedPair =>
      isScalar(pair.key) && isPlaced(pair.key) && pair.key.value === key
  );
}

/**
 * Find the first node that sets an anchor a second time, which YAML 1.2
 * allows and the yaml package reads without an error, though PyYAML refuses
 * it, so upstream's `validate.py` fails the record.
 */
export function findRepeatedAnchor(doc: Document): RepeatedAnchor | undefined {
  const anchors = new Set<string>();
  let found: RepeatedAnchor | undefined;

  visit(doc, {
    Node(_key, node) {
      const { anchor } = node;

      if (anchor === undefined || !isPlaced(node)) {
        return undefined;
      }

      if (anchors.has(anchor)) {
        found = { anchor, node };

        return visit.BREAK;
      }

      anchors.add(anchor);

      return undefined;
    },
  });

  return found;
}

/**
 * Find the first alias whose anchor isn't set before it, which the yaml
 * package parses without an error, though YAML can't load it.
 *
 * - An anchor counts from where its node starts, so an alias inside the node
 *   it names resolves, as it does for PyYAML.
 */
export function findUnresolvedAlias(doc: Document): Alias | undefined {
  let found: Alias | undefined;

  visit(doc, {
    Alias(_key, node) {
      if (node.resolve(doc) === undefined) {
        found = node;

        return visit.BREAK;
      }

      return undefined;
    },
  });

  return found;
}

/** Whether a value, from config or a caller, names a style a new entry can take. */
export function isEntryStyle(value: unknown): value is EntryStyle {
  return ENTRY_STYLE_VALUES.has(value);
}

/** Whether a parsed node carries its position in the text. */
export function isPlaced<T extends Node>(node: T): node is Placed<T> {
  return Array.isArray(node.range);
}

/** Whether a value is a status OKF defines. */
export function isRecordStatus(value: string): value is RecordStatus {
  return RECORD_STATUS_VALUES.has(value);
}

/**
 * Whether an entry's `by` names the signer; a null `by` names nobody, even a
 * signer whose name is spelled `null`.
 */
export function isSignersBy(params: IsSignersByParams): boolean {
  const { by, verifiedBy } = params;

  // The failsafe schema reads every scalar as text.
  return (
    isScalar(by) &&
    !isNullScalar(by) &&
    isSameActor({ actor: String(by.value), other: verifiedBy })
  );
}

/**
 * Whether `verifyRecord` or `touchRecord` can write a timestamp: one in
 * `WRITABLE_TIMESTAMP`'s shape that `readTime` reads, so a day the month
 * lacks is refused too, and the sign-off can always be dated.
 */
export function isWritableTimestamp(value: string): boolean {
  return WRITABLE_TIMESTAMP.test(value) && readTime(value).isValid;
}

/**
 * Parse frontmatter with every value as text, positions included, and keys
 * compared as YAML 1.2's core schema reads them (§4).
 *
 * - A tag outside the core schema, such as `!!binary` or `!!timestamp`,
 *   leaves its value as text too, rather than a buffer or a date.
 */
export function parseFrontmatter(text: string): Frontmatter {
  return parseDocument(text, {
    resolveKnownTags: false,
    schema: "failsafe",
    uniqueKeys: (key, other) => isSameKey({ key, other }),
  });
}

/**
 * Read a key's value from a mapping, resolving an alias for either, so the
 * reads see what the YAML means.
 */
export function readField(params: ReadFieldParams): unknown {
  const { doc, key, map } = params;
  const resolved = resolveAlias({ doc, node: map });

  return isMap(resolved)
    ? resolveAlias({ doc, node: resolved.get(key, true) })
    : undefined;
}

/**
 * Find where a node's content ends, or `0` for no node.
 *
 * - A block collection's own range can run on to the next field's first
 *   character, past comment lines, when its last value is empty, so its end is
 *   taken from its last value instead.
 */
export function readNodeEnd(node: unknown): number {
  if (!isNode(node) || !isPlaced(node)) {
    return 0;
  }

  if (!isCollection(node) || node.flow === true) {
    return node.range[1];
  }

  return Math.max(
    node.range[0],
    ...node.items.flatMap((item: unknown) =>
      isPair(item)
        ? [readNodeEnd(item.key), readNodeEnd(item.value)]
        : [readNodeEnd(item)]
    )
  );
}

/**
 * Read a timestamp as OKF v0.3 does (§5), the one reader every check, trust
 * read and report shares, so none can disagree about a time.
 *
 * - Only `READABLE_TIMESTAMP`'s two forms are read; a date alone means the
 *   start of that day in UTC.
 *
 * - Anything else, such as a time with no offset or a space before it, reads
 *   as an invalid time, which no caller trusts (§13.2).
 */
export function readTime(value: Timestamp): DateTime {
  return READABLE_TIMESTAMP.test(value)
    ? DateTime.fromISO(value, { zone: "utc" })
    : DateTime.invalid("not an OKF v0.3 timestamp (§5)");
}

/** Follow an alias to the node its anchor names, or return the node as is. */
export function resolveAlias(params: ResolveAliasParams): unknown {
  const { doc, node } = params;

  return isAlias(node) ? node.resolve(doc) : node;
}

/** Read a time as whole seconds since the epoch, dropping any fraction. */
export function toSeconds(time: DateTime): number {
  return Math.floor(time.toSeconds());
}
