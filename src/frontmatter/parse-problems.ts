/*
 * What stops a frontmatter block loading as upstream's `validate.py` loads it
 * with PyYAML, which `okf check` reports as `E002` or `E007`.
 */

import { CST, type Document, Parser, type YAMLError } from "yaml";

import { findBuildProblem } from "./build-problems.ts";
import {
  describeRepeatedAnchor,
  describeUnresolvedAlias,
  findRepeatedAnchor,
  findUnresolvedAlias,
  isPlaced,
} from "./shared.ts";

/** What stops a frontmatter block loading, and where in it. */
export type ParseProblem = {
  /**
   * The position in the block it starts at.
   *
   * @example 16
   */
  index: number;

  /**
   * Whether it's a key given twice, which `E007` reports.
   *
   * @example false
   */
  isDuplicateKey: boolean;

  /**
   * Why the block can't be read, on one line.
   *
   * @example "the anchor `&t` is set a second time"
   */
  reason: string;
};

/**
 * The yaml package's code for a key given twice in one mapping, left to
 * `findBuildProblem`, which follows alias keys and PyYAML's order.
 */
const DUPLICATE_KEY = "DUPLICATE_KEY";

/**
 * Find what stops a frontmatter block loading as upstream's `validate.py`
 * loads it with PyYAML, or `undefined` when nothing does.
 *
 * - PyYAML reads the whole block before it builds a value, so a syntax
 *   error, an alias whose anchor isn't set before it, or an anchor set again
 *   is found there, whichever comes first in the text.
 *
 * - A key given twice, or a tag the core schema can't read, is found only
 *   while building, so it's the problem only when nothing else is wrong, in
 *   the order PyYAML builds the values (#382).
 */
export function findParseProblem(params: {
  /** The parsed frontmatter block. @example parseFrontmatter(block.text) */
  doc: Document;

  /** The frontmatter block's text. @example `"type: Decision\n"` */
  text: string;
}): ParseProblem | undefined {
  const { doc, text } = params;
  const alias = findUnresolvedAlias(doc);
  const problems = [
    ...doc.errors
      .filter(({ code }) => code !== DUPLICATE_KEY)
      .map((error) => readErrorProblem(error)),
    alias !== undefined && isPlaced(alias)
      ? {
          index: alias.range[0],
          isDuplicateKey: false,
          reason: describeUnresolvedAlias(alias),
        }
      : undefined,
    ...readAnchorProblem({ doc, text }),
  ].filter((problem) => problem !== undefined);

  return (
    problems.sort((left, right) => left.index - right.index)[0] ??
    findBuildProblem({ doc, text })
  );
}

/**
 * Find where each `&` token that sets an anchor starts, in text order.
 *
 * - The tokens are the yaml package's CST, so a comment or a quoted string
 *   that names the anchor is never one of them.
 *
 * - They're sorted, since `CST.visit` reads an item's own tokens before the
 *   items of a key that is itself a collection, such as `? - &t a`.
 */
function findAnchorOffsets(params: {
  /**
   * The anchor's name, without its `&`.
   *
   * @example "t"
   */
  anchor: string;

  /**
   * The frontmatter's text, parsed again into tokens.
   *
   * @example "title: &t A"
   */
  text: string;
}): number[] {
  const { anchor, text } = params;
  const offsets: number[] = [];

  for (const token of new Parser().parse(text)) {
    if (token.type === "document") {
      CST.visit(token, (item) => {
        for (const property of [...item.start, ...(item.sep ?? [])]) {
          if (property.type === "anchor" && property.source === `&${anchor}`) {
            offsets.push(property.offset);
          }
        }
      });
    }
  }

  return offsets.sort((left, right) => left - right);
}

/**
 * Read the first anchor set a second time as a problem, as a list of none or
 * one, for `findParseProblem` to spread.
 *
 * - It's placed at the second `&` token that sets the anchor, since a node's
 *   range starts after its anchor, past any comment for a block collection.
 *
 * - The tokens always hold that second `&`, since the parser read the anchor
 *   from them; taking it from a list leaves no branch for its absence.
 */
function readAnchorProblem(params: {
  /**
   * The parsed frontmatter, walked for an anchor set a second time.
   *
   * @example `parseDocument(text)`
   */
  doc: Document;

  /**
   * The frontmatter's text, parsed into tokens for the `&` that sets it again.
   *
   * @example "title: &t A"
   */
  text: string;
}): ParseProblem[] {
  const { doc, text } = params;
  const repeated = findRepeatedAnchor(doc);

  if (repeated === undefined) {
    return [];
  }

  const { anchor } = repeated;

  return findAnchorOffsets({ anchor, text })
    .slice(1, 2)
    .map((index) => ({
      index,
      isDuplicateKey: false,
      reason: describeRepeatedAnchor(anchor),
    }));
}

/** Read one of the yaml package's errors as a problem, on one line. */
function readErrorProblem(error: YAMLError): ParseProblem {
  return {
    index: error.pos[0],
    isDuplicateKey: false,
    reason: error.message
      .replace(/\n[\s\S]*/u, "")
      .replace(/ at line \d+, column \d+:?$/u, ""),
  };
}
