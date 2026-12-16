/*
 * Plans the edit that sets a record back to `status: draft`, for
 * `okf touch --draft`, the merge driver's re-stamp and
 * `okf verify --revoke`, so the three never disagree on what a record with
 * no `status` becomes.
 *
 * - Nothing here touches the file system or the clock.
 */

import { isScalar, isSeq, type YAMLMap } from "yaml";

import type { FieldsPlan } from "./fields.ts";

import {
  findLineEnd,
  readIndent,
  readLineBreak,
  readLineStart,
} from "./position.ts";
import {
  findPair,
  type Frontmatter,
  FRONTMATTER_KEYS,
  isPlaced,
  type Placed,
  readNodeEnd,
  resolveAlias,
  type TextParams,
} from "./shared.ts";
import { writeOverEmpty, writeScalar } from "./text-edit.ts";
import { RECORD_STATUSES } from "./types.ts";
import { isBlank, isEmptyScalar, readString } from "./values.ts";

/** The line a record with no `status` gains. */
export const DRAFT_LINE = "status: draft";

/**
 * Plan the edit that sets a record back to `draft`: over a `stable` status,
 * keeping its quotes, or where it has none, which OKF reads as `stable`
 * (§5.4); no edit for any other status.
 *
 * - A null or empty status counts as none (§11.2), and is written over.
 *
 * - A new line goes right before `generated`, or before `verified` without
 *   one, so the merge driver masks it with the stamps it sits beside; with
 *   neither, it goes at the end.
 *
 * - A status it can't write over safely, and frontmatter it can't add a line
 *   to, are refused, since the record would stay `stable`.
 *
 * - The caller checks the result means only what it intended.
 */
export function planDraftStatus(
  params: {
    /**
     * The frontmatter, parsed.
     *
     * @example `parseFrontmatter("status: stable")`
     */
    doc: Frontmatter;

    /** The frontmatter's mapping. @example `doc.contents` */
    map: Placed<YAMLMap>;
  } & TextParams
): FieldsPlan {
  const { doc, map, text } = params;
  const pair = findPair({ key: FRONTMATTER_KEYS.status, map });

  if (pair === undefined) {
    return planDraftLine({ map, text });
  }

  const node = pair.value;

  // A `? status` with no `:` reads as none, but holds nothing to write over.
  if (node === null) {
    return { isOk: false, reason: "`status` has no value to write over" };
  }

  const status = resolveAlias({ doc, node });
  const isStable = readString(status) === RECORD_STATUSES.stable;

  if (!isStable && !isBlank(status)) {
    return { edits: [], isOk: true };
  }

  if (
    (!isScalar(node) && !isSeq(node)) ||
    !isPlaced(node) ||
    node.anchor !== undefined ||
    node.tag !== undefined
  ) {
    return {
      isOk: false,
      reason: "`status` has an anchor, an alias or a tag",
    };
  }

  const value = RECORD_STATUSES.draft;

  if (isSeq(node)) {
    const [start, end] = node.range;

    return { edits: [{ end, start, text: value }], isOk: true };
  }

  if (isStable) {
    return { edits: [writeScalar({ node, text, value })], isOk: true };
  }

  return isEmptyScalar(node)
    ? { edits: [writeOverEmpty({ node, text, value })], isOk: true }
    : { isOk: false, reason: "`status` is an empty block of text" };
}

/** Plan the line that adds `status: draft` to a record with no `status`. */
function planDraftLine(
  params: {
    /** The frontmatter's mapping. @example `doc.contents` */
    map: Placed<YAMLMap>;
  } & TextParams
): FieldsPlan {
  const { map, text } = params;

  if (map.flow === true) {
    return {
      isOk: false,
      reason:
        "the frontmatter isn't a block mapping, so `status: draft` can't be added to it",
    };
  }

  const stamp =
    findPair({ key: FRONTMATTER_KEYS.generated, map }) ??
    findPair({ key: FRONTMATTER_KEYS.verified, map });

  if (stamp === undefined) {
    const insertAt = findLineEnd({ index: readNodeEnd(map), text });
    const lineBreak = readLineBreak({ index: insertAt, text });
    const indent = readIndent({ index: map.range[0], text });

    return {
      edits: [
        {
          end: insertAt,
          start: insertAt,
          text: `${lineBreak}${indent}${DRAFT_LINE}`,
        },
      ],
      isOk: true,
    };
  }

  // Before the whole line, since an anchor or a `?` may sit before the key.
  const [keyStart] = stamp.key.range;
  const start = readLineStart({ index: keyStart, text });
  const beforeKey = text.slice(start, keyStart);
  const indent = beforeKey.slice(
    0,
    beforeKey.length - beforeKey.trimStart().length
  );
  const lineBreak = readLineBreak({
    index: findLineEnd({ index: keyStart, text }),
    text,
  });

  return {
    edits: [{ end: start, start, text: `${indent}${DRAFT_LINE}${lineBreak}` }],
    isOk: true,
  };
}
