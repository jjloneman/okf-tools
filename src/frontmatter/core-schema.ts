/*
 * YAML 1.2's core schema, which OKF v0.3 §4 reads frontmatter by, for the
 * keys and tags that the failsafe parse reads as text.
 *
 * - The patterns are YAML 1.2.2's §10.3.2 tag resolution: a plain scalar is
 *   null, a boolean, an integer or a float when its text matches one, and
 *   text otherwise.
 *
 * - The values still read as the text written, as `writes.md` records; only
 *   which keys are the same and which tags can be read follow the schema.
 */

import { isAlias, isMap, isNode, isScalar, type Node } from "yaml";

/** The prefix YAML gives the tags `!!` names, such as `!!int`. */
const CORE_TAG_PREFIX = "tag:yaml.org,2002:";

/** The core schema's tags, by name, as the parser reports an explicit one. */
const CORE_TAGS = {
  bool: `${CORE_TAG_PREFIX}bool`,
  float: `${CORE_TAG_PREFIX}float`,
  int: `${CORE_TAG_PREFIX}int`,
  map: `${CORE_TAG_PREFIX}map`,
  null: `${CORE_TAG_PREFIX}null`,
  seq: `${CORE_TAG_PREFIX}seq`,
  str: `${CORE_TAG_PREFIX}str`,
} as const;

/** The non-specific tag `!`, which makes a scalar text. */
const NON_SPECIFIC_TAG = "!";

/** A boolean: `true` or `false`, in lower, title or upper case. */
const BOOL_PATTERN = /^(?:true|True|TRUE|false|False|FALSE)$/u;

/** A float written in digits, with an optional fraction and exponent. */
const FLOAT_PATTERN =
  /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)(?:[eE][-+]?[0-9]+)?$/u;

/** Infinity, positive or negative: `.inf`, `.Inf` or `.INF`. */
const INFINITY_PATTERN = /^[-+]?\.(?:inf|Inf|INF)$/u;

/** A base-10 integer, with an optional sign. */
const INT_PATTERN = /^[-+]?[0-9]+$/u;

/** A base-16 integer, after `0x`. */
const INT_HEX_PATTERN = /^0x[0-9a-fA-F]+$/u;

/** A base-8 integer, after `0o`. */
const INT_OCTAL_PATTERN = /^0o[0-7]+$/u;

/** Not a number: `.nan`, `.NaN` or `.NAN`. */
const NAN_PATTERN = /^\.(?:nan|NaN|NAN)$/u;

/** Null: `null`, `Null`, `NULL`, `~`, or nothing. */
const NULL_PATTERN = /^(?:null|Null|NULL|~|)$/u;

/** Separates a key's tag from its value, a character no tag holds. */
const IDENTITY_SEPARATOR = "\u0000";

/**
 * Say why a tagged node can't be read under the core schema, or `undefined`
 * when it can.
 */
export function describeTagProblem(params: {
  /** The tagged node. @example `new Scalar("abc")` */
  node: unknown;

  /** Its tag, as the parser resolves it. @example "tag:yaml.org,2002:int" */
  tag: string;
}): string | undefined {
  const { node, tag } = params;
  const name = tag.startsWith(CORE_TAG_PREFIX)
    ? `!!${tag.slice(CORE_TAG_PREFIX.length)}`
    : tag;

  if (!isCoreTag(tag)) {
    return `the tag \`${name}\` isn't in YAML 1.2's core schema`;
  }

  if (tag === NON_SPECIFIC_TAG) {
    return undefined;
  }

  if (isScalar(node)) {
    const text = String(node.value);

    return doesTagRead({ tag, text })
      ? undefined
      : `the tag \`${name}\` can't read \`${text}\``;
  }

  // Only a scalar, a mapping or a list can carry a tag.
  const isMapping = isMap(node);

  return tag === (isMapping ? CORE_TAGS.map : CORE_TAGS.seq)
    ? undefined
    : `the tag \`${name}\` can't be on a ${isMapping ? "mapping" : "list"}`;
}

/** Whether a node is tagged `!!map` or `!!seq`, whatever its own kind. */
export function hasCollectionTag(node: unknown): boolean {
  return (
    isNode(node) && (node.tag === CORE_TAGS.map || node.tag === CORE_TAGS.seq)
  );
}

/**
 * Whether two keys are the same key under the core schema, for the parser's
 * `uniqueKeys`: the same node, or nodes with the same tag and content.
 *
 * - `1` and `0x1` are the same, as are `~` and `null`, or `true` and `True`;
 *   `1` and `"1"` aren't, nor are `1` and `1.0`, whose tags differ.
 *
 * - Collections compare by content, so `[~]` and `[null]` are the same, as
 *   are two mappings with the same pairs in any order.
 */
export function isSameKey(params: {
  /** One key, as parsed. @example `new Scalar("1")` */
  key: unknown;

  /** The other key, as parsed. @example `new Scalar("0x1")` */
  other: unknown;
}): boolean {
  const { key, other } = params;

  return (
    key === other ||
    (isNode(key) &&
      isNode(other) &&
      readNodeIdentity(key) === readNodeIdentity(other))
  );
}

/**
 * Read a scalar key's identity under the core schema: its tag and its
 * canonical value, such as `int` and `31` for `0x1F`.
 */
export function readKeyIdentity(key: {
  /** The tag written before it, if any. @example "tag:yaml.org,2002:int" */
  tag?: string | undefined;

  /** How it's written: plain, quoted, or a block. @example "PLAIN" */
  type?: string | undefined;

  /** Its text, as the failsafe schema reads it. @example "0x1F" */
  value: unknown;
}): string {
  const text = String(key.value);
  const tag = resolveScalarTag({ tag: key.tag, text, type: key.type });

  return [tag, readCanonical({ tag, text })].join(IDENTITY_SEPARATOR);
}

/** Whether a core tag can read a scalar's text. */
function doesTagRead(params: {
  /** The tag, written out. @example "tag:yaml.org,2002:int" */
  tag: string;

  /** The scalar's text. @example "abc" */
  text: string;
}): boolean {
  const { tag, text } = params;

  switch (tag) {
    case CORE_TAGS.bool: {
      return BOOL_PATTERN.test(text);
    }
    case CORE_TAGS.float: {
      return isFloatText(text);
    }
    case CORE_TAGS.int: {
      return isIntText(text);
    }
    case CORE_TAGS.null: {
      return NULL_PATTERN.test(text);
    }
    case CORE_TAGS.str: {
      return true;
    }
    default: {
      return false;
    }
  }
}

/** Whether a tag is one the core schema defines, or the non-specific `!`. */
function isCoreTag(tag: string): boolean {
  return (
    tag === NON_SPECIFIC_TAG ||
    (Object.values(CORE_TAGS) as string[]).includes(tag)
  );
}

/** Whether text is a float under the core schema, an integer's digits too. */
function isFloatText(text: string): boolean {
  return (
    FLOAT_PATTERN.test(text) ||
    INFINITY_PATTERN.test(text) ||
    NAN_PATTERN.test(text)
  );
}

/** Whether text is an integer under the core schema. */
function isIntText(text: string): boolean {
  return (
    INT_PATTERN.test(text) ||
    INT_OCTAL_PATTERN.test(text) ||
    INT_HEX_PATTERN.test(text)
  );
}

/**
 * Read a scalar's canonical value under its tag, so two spellings of one
 * value match: `0x1F` and `31` both read `31`, `.NaN` and `.nan` both `nan`.
 */
function readCanonical(params: {
  /** The scalar's tag, resolved. @example "tag:yaml.org,2002:int" */
  tag: string;

  /** The scalar's text. @example "0x1F" */
  text: string;
}): string {
  const { tag, text } = params;

  switch (tag) {
    case CORE_TAGS.bool: {
      return text.toLowerCase();
    }
    case CORE_TAGS.float: {
      return readFloatCanonical(text);
    }
    case CORE_TAGS.int: {
      return isIntText(text) ? BigInt(text).toString() : text;
    }
    case CORE_TAGS.null: {
      return "null";
    }
    default: {
      return text;
    }
  }
}

/** Read a collection's child's identity, an empty one as null. */
function readChildIdentity(child: unknown): string {
  return isNode(child)
    ? readNodeIdentity(child)
    : readKeyIdentity({ type: "PLAIN", value: "" });
}

/** Read a collection's tag: as written, or its kind's for none or `!`. */
function readCollectionTag(params: {
  /** The tag its kind has. @example "tag:yaml.org,2002:seq" */
  kindTag: string;

  /** The collection. @example `new YAMLSeq()` */
  node: Node;
}): string {
  const { kindTag, node } = params;

  return node.tag === undefined || node.tag === NON_SPECIFIC_TAG
    ? kindTag
    : node.tag;
}

/**
 * Read a float's canonical value: `nan`, `inf` or `-inf`, or the number as
 * JavaScript writes it, so `1.0`, `1.` and `1e0` match; text no float reads,
 * such as `!!float abc`, stays as written.
 */
function readFloatCanonical(text: string): string {
  if (NAN_PATTERN.test(text)) {
    return "nan";
  }

  if (!isFloatText(text)) {
    return text;
  }

  const value = INFINITY_PATTERN.test(text)
    ? Number(text.startsWith("-") ? "-Infinity" : "Infinity")
    : Number(text);

  if (Number.isFinite(value)) {
    return String(value);
  }

  return value > 0 ? "inf" : "-inf";
}

/**
 * Read a node's identity under the core schema: a scalar's tag and canonical
 * value, or a collection's tag and its children's identities, a mapping's
 * pairs in any order.
 *
 * - An alias reads as the anchor it names, since the parser's `uniqueKeys`
 *   has no document to follow it in.
 */
function readNodeIdentity(node: Node): string {
  if (isScalar(node)) {
    return readKeyIdentity(node);
  }

  if (isAlias(node)) {
    return JSON.stringify(["*", node.source]);
  }

  if (isMap(node)) {
    const pairs = node.items
      .map(({ key, value }) =>
        JSON.stringify([readChildIdentity(key), readChildIdentity(value)])
      )
      .sort();

    return JSON.stringify([
      readCollectionTag({ kindTag: CORE_TAGS.map, node }),
      ...pairs,
    ]);
  }

  return JSON.stringify([
    readCollectionTag({ kindTag: CORE_TAGS.seq, node }),
    ...node.items.map((item) => readChildIdentity(item)),
  ]);
}

/**
 * Resolve a scalar's tag as the core schema does: an explicit tag as
 * written, the non-specific `!` and any quoted or block scalar as text, and
 * a plain scalar by the first of null, bool, int and float its text matches.
 */
function resolveScalarTag(params: {
  /** The tag written before it, if any. @example "!" */
  tag: string | undefined;

  /** The scalar's text. @example "True" */
  text: string;

  /** How it's written. @example "PLAIN" */
  type: string | undefined;
}): string {
  const { tag, text, type } = params;

  if (tag !== undefined) {
    return tag === NON_SPECIFIC_TAG ? CORE_TAGS.str : tag;
  }

  if (type !== "PLAIN") {
    return CORE_TAGS.str;
  }

  return (
    [
      { is: (value: string) => NULL_PATTERN.test(value), tag: CORE_TAGS.null },
      { is: (value: string) => BOOL_PATTERN.test(value), tag: CORE_TAGS.bool },
      { is: isIntText, tag: CORE_TAGS.int },
      { is: isFloatText, tag: CORE_TAGS.float },
    ].find(({ is }) => is(text))?.tag ?? CORE_TAGS.str
  );
}
