/*
 * What stops PyYAML building a frontmatter's values, judged by YAML 1.2's
 * core schema (§4): a key given twice, or a tag the schema can't read.
 *
 * - `okf check` reports the first as `E007` or `E002`, in the order PyYAML
 *   builds the values, and the edits refuse a tag before any edit.
 */

import {
  CST,
  type Document,
  isAlias,
  isMap,
  isSeq,
  type Node,
  Parser,
  visit,
  type YAMLSeq,
} from "yaml";

import type { Placed } from "./shared.ts";

import {
  describeTagProblem,
  hasCollectionTag,
  isSameKey,
} from "./core-schema.ts";

/** Why a key given twice can't be built, as the yaml package words it. */
export const DUPLICATE_KEY_REASON = "Map keys must be unique";

/** What stops PyYAML building a value, and where it starts in the text. */
export type BuildProblem = {
  /**
   * The position it starts at: a tag's `!`, or a repeated key.
   *
   * @example 3
   */
  index: number;

  /**
   * Whether it's a key given twice, rather than a tag.
   *
   * @example false
   */
  isDuplicateKey: boolean;

  /**
   * Why the value can't be built, on one line.
   *
   * @example "the tag `!foo` isn't in YAML 1.2's core schema"
   */
  reason: string;
};

/**
 * Find the first problem PyYAML would meet building the values: a tag the
 * core schema can't read, or a key given twice, aliases followed.
 *
 * - PyYAML builds a level at a time: each mapping's keys, checking each for
 *   a repeat as it goes, then its values; a value that is itself a mapping
 *   or a list waits until every node above it is built.
 *
 * - A node tagged `!!map` or `!!seq` waits too, even when it isn't one, since
 *   PyYAML checks its kind only once it builds it.
 */
export function findBuildProblem(params: {
  /** The parsed frontmatter. @example `parseFrontmatter("x: !foo bar")` */
  doc: Document;

  /**
   * The frontmatter's text, parsed again into tokens for each tag's `!`.
   *
   * @example "x: !foo bar"
   */
  text: string;
}): BuildProblem | undefined {
  const { doc } = params;
  const tagProblems = readTagProblems(params);
  const waiting: unknown[] = [];

  /** Build one node: its tag's problem, or a collection left to build. */
  function build(node: unknown): BuildProblem | undefined {
    const problem = tagProblems.get(node);
    const isCollection = problem === undefined && (isMap(node) || isSeq(node));

    if (isCollection || hasCollectionTag(node)) {
      waiting.push(node);

      return undefined;
    }

    return problem;
  }

  let found = build(doc.contents);

  for (let at = 0; found === undefined && at < waiting.length; at += 1) {
    const node = waiting[at];

    found =
      tagProblems.get(node) ??
      buildCollection({ build, doc, node, tagProblems });
  }

  return found;
}

/**
 * Find why the first tag the core schema can't read can't be, such as
 * `!foo bar` or `!!int abc`, for the edits, which need no position.
 */
export function findUnreadableTag(doc: Document): string | undefined {
  let found: string | undefined;

  visit(doc, {
    Node(_key, node) {
      found =
        node.tag === undefined
          ? undefined
          : describeTagProblem({ node, tag: node.tag });

      return found === undefined ? undefined : visit.BREAK;
    },
  });

  return found;
}

/**
 * Build one mapping's or list's children as PyYAML does: a mapping's keys in
 * order, each checked against the keys before it, then its values.
 */
function buildCollection(params: {
  /** Builds one child. @example `(node) => undefined` */
  build: (node: unknown) => BuildProblem | undefined;

  /** The parsed frontmatter, to follow an alias key. @example `doc` */
  doc: Document;

  /** The mapping or list. @example `doc.contents` */
  node: unknown;

  /** Each node's tag problem. @example `new Map()` */
  tagProblems: Map<unknown, BuildProblem>;
}): BuildProblem | undefined {
  const { build, doc, node, tagProblems } = params;

  if (!isMap(node)) {
    // Only a mapping or a list waits to be built.
    return firstOf({ build, items: (node as YAMLSeq).items });
  }

  const keys: unknown[] = [];

  /**
   * Build one key, then check it against the keys before it.
   *
   * - A key's tag problem is met at once, even on `!!map` or `!!seq`, since
   *   PyYAML stops at any collection key, which it can't hash.
   */
  function buildKey(key: unknown): BuildProblem | undefined {
    const problem = tagProblems.get(key) ?? build(key);
    const resolved = isAlias(key) ? key.resolve(doc) : key;

    if (problem !== undefined) {
      return problem;
    }

    if (keys.some((other) => isSameKey({ key: resolved, other }))) {
      return {
        // A parsed key always carries where it starts.
        index: (key as Placed<Node>).range[0],
        isDuplicateKey: true,
        reason: DUPLICATE_KEY_REASON,
      };
    }

    keys.push(resolved);

    return undefined;
  }

  return (
    firstOf({ build: buildKey, items: node.items.map(({ key }) => key) }) ??
    firstOf({ build, items: node.items.map(({ value }) => value) })
  );
}

/**
 * Find where each tag's `!` starts in a frontmatter's text, from the yaml
 * package's tokens, sorted, so a comment or a quoted string is never one.
 *
 * - `CST.visit` reads the document's own tokens too, so a tag on the whole
 *   document, such as `--- !!map`, is counted once.
 */
function findTagOffsets(text: string): number[] {
  const offsets: number[] = [];

  for (const token of new Parser().parse(text)) {
    if (token.type === "document") {
      CST.visit(token, (item) => {
        for (const property of [...item.start, ...(item.sep ?? [])]) {
          if (property.type === "tag") {
            offsets.push(property.offset);
          }
        }
      });
    }
  }

  return offsets.sort((left, right) => left - right);
}

/** Find the first item's problem, building the items in order. */
function firstOf(params: {
  /** Builds one item. @example `(node) => undefined` */
  build: (node: unknown) => BuildProblem | undefined;

  /** The items, in the order they're built. @example `map.items` */
  items: readonly unknown[];
}): BuildProblem | undefined {
  const { build, items } = params;

  for (const item of items) {
    const problem = build(item);

    if (problem !== undefined) {
      return problem;
    }
  }

  return undefined;
}

/**
 * Read each node whose tag the core schema can't read, with that problem,
 * placed at the tag's own `!`.
 *
 * - The tagged nodes, in the order `visit` reads them, are the tag tokens in
 *   the order they're written, so the k-th tagged node's tag is the k-th.
 */
function readTagProblems(params: {
  /** The parsed frontmatter. @example `parseFrontmatter("x: !foo bar")` */
  doc: Document;

  /** The frontmatter's text. @example "x: !foo bar" */
  text: string;
}): Map<unknown, BuildProblem> {
  const { doc, text } = params;
  const offsets = findTagOffsets(text);
  const problems = new Map<unknown, BuildProblem>();
  let ordinal = 0;

  visit(doc, {
    Node(_key, node) {
      if (node.tag === undefined) {
        return;
      }

      const reason = describeTagProblem({ node, tag: node.tag });

      for (const index of offsets.slice(ordinal, ordinal + 1)) {
        if (reason !== undefined) {
          problems.set(node, { index, isDuplicateKey: false, reason });
        }
      }

      ordinal += 1;
    },
  });

  return problems;
}
