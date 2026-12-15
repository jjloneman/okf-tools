/*
 * How a single frontmatter value reads: YAML's null, the values OKF reads as
 * absent (§11.2), and the text the reads take from a scalar.
 *
 * - The reads and the edits share these, so a value means the same to both.
 */

import { isScalar, isSeq, Scalar } from "yaml";

import type { Timestamp } from "./types.ts";

/** YAML's tag for null, as the parser reports an explicit `!!null`. */
const NULL_TAG = "tag:yaml.org,2002:null";

/** How YAML spells null, other than leaving a value empty. */
const NULL_SPELLINGS: ReadonlySet<string> = new Set([
  "~",
  "null",
  "Null",
  "NULL",
]);

/**
 * Whether a value counts as absent (§11.2): missing, null, an empty string,
 * or an empty list.
 */
export function isBlank(node: unknown): boolean {
  return (
    node === undefined ||
    (isScalar(node) && (isNullScalar(node) || node.value === "")) ||
    (isSeq(node) && node.items.length === 0)
  );
}

/**
 * Whether a scalar on one line holds no value: a null, or an empty `""` or
 * `''`, which OKF reads alike (§11.2), so the edits replace it as a whole.
 *
 * - An empty block scalar, `|` or `>`, isn't one, since it spans lines.
 *
 * - A tagged one, such as `!!str ""` or `!!null ~`, isn't one either, since
 *   replacing its value would keep the tag in front of the new one.
 */
export function isEmptyScalar(node: Scalar): boolean {
  return (
    node.tag === undefined &&
    (isNullScalar(node) || readString(node) === "") &&
    node.type !== Scalar.BLOCK_FOLDED &&
    node.type !== Scalar.BLOCK_LITERAL
  );
}

/**
 * Whether a scalar is YAML's null: `~`, `null`, `Null`, `NULL`, or nothing,
 * unquoted, as in YAML 1.2's core schema.
 *
 * - The one rule for both the reads and the edits; a quoted `"null"` is the
 *   string `null`.
 *
 * - An explicit tag other than `!!null` makes it text, so `!!str null` is
 *   the string `null`, as YAML resolves only an untagged plain scalar.
 *
 * - `!!null` with other text, such as `!!null foo`, isn't valid YAML; it's
 *   read as its text, as the parser reads it.
 */
export function isNullScalar(node: Scalar): boolean {
  const value = readString(node);

  return (
    node.type === Scalar.PLAIN &&
    (node.tag === undefined || node.tag === NULL_TAG) &&
    value !== undefined &&
    (value === "" || NULL_SPELLINGS.has(value))
  );
}

/**
 * Read a single value as text, as `readText` does, but as none when it's only
 * whitespace too, as a `title` or a `type` is: nothing to show or route by.
 */
export function readFilledText(node: unknown): string | undefined {
  const value = readText(node);

  return value?.trim() === "" ? undefined : value;
}

/** Read a value as text, or `undefined` when it isn't a single value. */
export function readString(node: unknown): string | undefined {
  return isScalar(node) && typeof node.value === "string"
    ? node.value
    : undefined;
}

/**
 * Read a single value as text, or `undefined` when it's missing, null, or
 * empty, which OKF reads as absent (§11.2).
 *
 * - A quoted `"null"` is the text `null`, as `isNullScalar` has it.
 */
export function readText(node: unknown): string | undefined {
  if (!isScalar(node) || isNullScalar(node)) {
    return undefined;
  }

  const value = readString(node);

  return value === "" ? undefined : value;
}

/** Read a timestamp, or `undefined` when it's missing, empty, or null. */
export function readTimestamp(node: unknown): Timestamp | undefined {
  return readText(node);
}
