/*
 * Plans the edits that append the signer's `verified` event after any
 * others, in whichever layout `verified` is written.
 *
 * - A bare mapping, flow or block, becomes a `-` list holding it and the new
 *   event, and a null `verified` a one-item list, with no value rewritten
 *   (§4).
 *
 * - A new event in a `-` list is one line or a block mapping, as its layout
 *   and `event-layout.ts` decide; one in a flow list, or bare, is one line.
 *
 * - `verified-edit.ts` decides whether an event is appended at all, and the
 *   merge driver appends through it too.
 */

import type { Scalar, YAMLMap, YAMLSeq } from "yaml";

import type { EditableLayout } from "./layout-types.ts";

import {
  isBlockEvent,
  type NewEvent,
  writeListItem,
  writeOneLine,
} from "./event-layout.ts";
import {
  findLineEnd,
  LF,
  readContentEnd,
  readIndent,
  readLineBreak,
  readLineStart,
} from "./position.ts";
import {
  findPair,
  FRONTMATTER_KEYS,
  type Placed,
  readNodeEnd,
  type TextParams,
} from "./shared.ts";
import { type TextEdit, writeOverEmpty } from "./text-edit.ts";

/** How far a list written under `verified` is indented past its key. */
const LIST_INDENT = "  ";

/**
 * A line break that starts a line with something on it, so a shifted line
 * never gains spaces on a blank one.
 */
const LATER_LINE = /\n(?!\r?\n)/gu;

/** What starts a list item's line. */
const LIST_MARKER = "- ";

/** What an edit that writes the signer's new event needs. */
export type EventEditParams = {
  /**
   * The new event, laid out where it's written.
   *
   * @example `{ fields: [["by", '"human:jjloneman"']], layout: "fit" }`
   */
  event: NewEvent;
} & TextParams;

/** What the edits that turn a bare mapping into a list need. */
type ToListParams = {
  /**
   * Where the `verified` key starts, so the new list is indented past it.
   *
   * @example 0
   */
  keyStart: number;

  /**
   * The bare mapping, the `verified` value.
   *
   * @example `doc.get("verified", true)`
   */
  node: Placed<YAMLMap>;
} & EventEditParams;

/**
 * Whether a first event, one that `verified` absent or null gets, goes in a
 * `-` list rather than bare: when it's a block mapping at the bare event's
 * place, since a bare event is one line; any other layout appends to what
 * `verified` holds, so it says no.
 */
export function isFirstEventListed(
  params: {
    /**
     * The frontmatter's `status` and `verified`, checked editable.
     *
     * @example `readEditableLayout({ doc, text }).layout`
     */
    layout: EditableLayout;
  } & EventEditParams
): boolean {
  const { event, layout, text } = params;
  const { map, verified } = layout;
  const key = `${FRONTMATTER_KEYS.verified}: `;

  switch (verified.kind) {
    case "absent": {
      const indent =
        map === undefined ? "" : readIndent({ index: map.range[0], text });

      return isBlockEvent({ event, prefix: `${indent}${key}` });
    }

    case "null": {
      const indent = readIndent({ index: verified.key.range[0], text });

      return isBlockEvent({ event, prefix: `${indent}${key}` });
    }

    default: {
      return false;
    }
  }
}

/** Plan the edits that add the signer's event after any others. */
export function planAppend(
  params: {
    /** Whether a first event goes in a `-` list. @example false */
    isList: boolean;

    /**
     * The frontmatter's `status` and `verified`, checked editable.
     *
     * @example `readEditableLayout({ doc, text }).layout`
     */
    layout: EditableLayout;

    /**
     * The opening fence's line break, for a line added to empty frontmatter.
     *
     * @example `"\n"`
     */
    lineBreak: string;
  } & EventEditParams
): TextEdit[] {
  const { isList, layout, text } = params;
  const { map, verified } = layout;

  switch (verified.kind) {
    case "absent": {
      return [
        map === undefined
          ? appendVerifiedField(params)
          : addVerifiedField({ ...params, map }),
      ];
    }

    case "entry": {
      const { node } = verified.entry;
      const toList = {
        ...params,
        keyStart: verified.key.range[0],
        node,
      };

      return node.flow === true
        ? convertFlowMapping(toList)
        : convertBlockMapping(toList);
    }

    case "list": {
      return [appendToSequence({ ...params, sequence: verified.node })];
    }

    case "null": {
      return isList
        ? replaceNull({
            keyStart: verified.key.range[0],
            node: verified.node,
            text,
            writeLines: ({ indent, lineBreak }) =>
              writeListItem({ event: params.event, indent, lineBreak }),
          })
        : [
            writeOverEmpty({
              node: verified.node,
              text,
              value: writeOneLine(params.event.fields),
            }),
          ];
    }
  }
}

/**
 * Plan the edits that replace a null value with lines after its key, such as
 * a `-` list of the signer's event under `verified`, or a block `generated`.
 *
 * - An empty null has no characters, so the key's line is left as it is.
 *
 * - A null on the key's line goes with the spaces before it, so a comment
 *   after it stays on the key's line.
 *
 * - A null on a later line goes with its whole line when nothing else is on
 *   it, or alone when a comment follows it, so that comment keeps its line.
 */
export function replaceNull(
  params: {
    /**
     * Where the key starts, so the new lines are indented past it.
     *
     * @example 0
     */
    keyStart: number;

    /**
     * The null value.
     *
     * @example `doc.get("verified", true)`
     */
    node: Placed<Scalar>;

    /**
     * Write the new lines, each starting with the line break given, at the
     * indent given, two spaces past the key's.
     *
     * @example `({ indent, lineBreak }) => lineBreak + indent + "- a"`
     */
    writeLines: (params: {
      /** The indent past the key's. @example "  " */
      indent: string;

      /** The line break each new line starts with. @example `"\n"` */
      lineBreak: string;
    }) => string;
  } & TextParams
): TextEdit[] {
  const { keyStart, node, text, writeLines } = params;
  const [start, end] = node.range;
  const keyEnd = readContentEnd({ index: start, text });
  const insertAt = findLineEnd({
    index: start === end ? keyEnd : end,
    text,
  });

  const lineBreak = readLineBreak({ index: insertAt, text });
  const indent = `${readIndent({ index: keyStart, text })}${LIST_INDENT}`;
  const item = {
    end: insertAt,
    start: insertAt,
    text: writeLines({ indent, lineBreak }),
  };

  if (start === end) {
    return [item];
  }

  if (!text.slice(keyEnd, start).includes(LF)) {
    return [{ end, start: keyEnd, text: "" }, item];
  }

  const hasComment = text.slice(end, insertAt).trim() !== "";
  const previousLineEnd = findLineEnd({
    index: readLineStart({ index: start, text }) - 1,
    text,
  });

  return [
    hasComment
      ? { end, start, text: "" }
      : { end: insertAt, start: previousLineEnd, text: "" },
    item,
  ];
}

/**
 * Plan the edit that adds a `verified` field to a mapping that has none, after
 * `generated`, else after `status`, else at the end.
 */
function addVerifiedField(
  params: {
    /** Whether the event goes in a `-` list. @example false */
    isList: boolean;

    /**
     * The frontmatter's top-level mapping.
     *
     * @example `doc.contents`
     */
    map: Placed<YAMLMap>;
  } & EventEditParams
): TextEdit {
  const { map, text } = params;
  const anchor =
    findPair({ key: FRONTMATTER_KEYS.generated, map }) ??
    findPair({ key: FRONTMATTER_KEYS.status, map });

  const indent = readIndent({ index: map.range[0], text });

  const insertAt = findLineEnd({
    index:
      anchor === undefined
        ? readNodeEnd(map)
        : Math.max(readNodeEnd(anchor.key), readNodeEnd(anchor.value)),
    text,
  });

  const lineBreak = readLineBreak({ index: insertAt, text });

  return {
    end: insertAt,
    start: insertAt,
    text: `${lineBreak}${indent}${writeField({ ...params, indent, lineBreak })}`,
  };
}

/** Plan the edit that appends the signer's event to the `verified` list. */
function appendToSequence(
  params: {
    /**
     * The `verified` list, in flow or block style.
     *
     * @example `doc.get("verified", true)`
     */
    sequence: Placed<YAMLSeq>;
  } & EventEditParams
): TextEdit {
  const { event, sequence, text } = params;

  if (sequence.flow === true) {
    const line = writeOneLine(event.fields);
    const [open, close] = sequence.range;

    if (sequence.items.length === 0) {
      const inside = text.slice(open + 1, close - 1);

      // Spaces inside `[ ]` are kept on both sides of the event.
      return {
        end: close - 1,
        start: open + 1,
        text: inside === "" ? line : ` ${line} `,
      };
    }

    const insertAt = Math.max(...sequence.items.map(readNodeEnd));

    /*
     * A list that spans lines, as Prettier wraps one, gets the event on a
     * line of its own, before any trailing comma, at the indent of the line
     * its last item ends on, which Prettier gives every item.
     */
    if (text.slice(open, close).includes(LF)) {
      const lineBreak = readLineBreak({
        index: findLineEnd({ index: open, text }),
        text,
      });
      const lastLine = text.slice(
        readLineStart({ index: insertAt, text }),
        insertAt
      );
      const indent = " ".repeat(lastLine.length - lastLine.trimStart().length);

      return {
        end: insertAt,
        start: insertAt,
        text: `,${lineBreak}${indent}${line}`,
      };
    }

    return { end: insertAt, start: insertAt, text: `, ${line}` };
  }

  const insertAt = findLineEnd({ index: readNodeEnd(sequence), text });
  const lineBreak = readLineBreak({ index: insertAt, text });
  const indent = readIndent({ index: sequence.range[0], text });

  return {
    end: insertAt,
    start: insertAt,
    text: writeListItem({ event, indent, lineBreak }),
  };
}

/**
 * Plan the edit that adds a `verified` field to frontmatter with no mapping,
 * only comments or nothing at all.
 */
function appendVerifiedField(
  params: {
    /** Whether the event goes in a `-` list. @example false */
    isList: boolean;

    /**
     * The opening fence's line break, for empty frontmatter.
     *
     * @example `"\n"`
     */
    lineBreak: string;
  } & EventEditParams
): TextEdit {
  const { text } = params;
  const lineBreak =
    text === ""
      ? params.lineBreak
      : readLineBreak({
          index: findLineEnd({ index: text.length, text }),
          text,
        });

  return {
    end: text.length,
    start: text.length,
    text: `${writeField({ ...params, indent: "", lineBreak })}${lineBreak}`,
  };
}

/**
 * Plan the edits that turn a bare block mapping into the first item of a
 * block list, then append the signer's event after it.
 *
 * - The mapping's first line gains the list marker at its indent, before
 *   any tag or anchor on the first key, which the parser starts the mapping
 *   after, and each later line of it that isn't blank gains as many spaces,
 *   so its keys stay aligned under the first; no value is rewritten (§4).
 *
 * - Only lines up to the mapping's last value move: its range runs on past
 *   the line break that ends it, to where the next line starts, which may be
 *   the next key or the closing fence.
 *
 * - The signer's event goes after the comment lines the parser reads as
 *   trailing the mapping, at the mapping's own indent.
 */
function convertBlockMapping(params: ToListParams): TextEdit[] {
  const { event, node, text } = params;
  const [start, end, nodeEnd] = node.range;
  const indent = readIndent({ index: start, text });
  const markerAt = readLineStart({ index: start, text }) + indent.length;
  const shift = " ".repeat(LIST_MARKER.length);
  const contentEnd = readContentEnd({ index: end, text });
  const lineStarts = [...text.slice(start, contentEnd).matchAll(/\n/gu)]
    .map(({ index }) => start + index + 1)
    .filter((lineStart) => !/^\r?\n/u.test(text.slice(lineStart)));
  const insertAt = findLineEnd({
    index: readContentEnd({ index: nodeEnd, text }),
    text,
  });

  return [
    { end: markerAt, start: markerAt, text: LIST_MARKER },
    ...lineStarts.map((lineStart) => ({
      end: lineStart,
      start: lineStart,
      text: shift,
    })),
    {
      end: insertAt,
      start: insertAt,
      text: writeListItem({
        event,
        indent,
        lineBreak: readLineBreak({ index: insertAt, text }),
      }),
    },
  ];
}

/**
 * Plan the edits that turn a bare flow mapping into a block list of that
 * mapping and the signer's event, keeping every line break and comment.
 *
 * - A mapping on a later line than the key gains its list marker where it
 *   stands, so the key's line, with its comment and line break, is untouched;
 *   each later line of one that spans lines, as Prettier wraps one, gains as
 *   many spaces, so it stays under the marker.
 *
 * - A mapping on the key's line moves to the line after it, behind the key
 *   line's own line break, and any comment after it stays on the key's line;
 *   each later line of one that spans lines moves as far as its first.
 *
 * - The signer's event goes after the comment lines the parser reads as
 *   trailing the mapping, so it never comes between the mapping and them.
 */
function convertFlowMapping(params: ToListParams): TextEdit[] {
  const { event, keyStart, node, text } = params;
  const [start, end, nodeEnd] = node.range;
  const keyEnd = readContentEnd({ index: start, text });
  const insertAt = findLineEnd({
    index: readContentEnd({ index: nodeEnd, text }),
    text,
  });
  const lineBreak = readLineBreak({ index: insertAt, text });

  if (text.slice(keyEnd, start).includes(LF)) {
    const indent = readIndent({ index: start, text });
    const shift = " ".repeat(LIST_MARKER.length);

    // A mapping Prettier wrapped keeps its later lines under the marker.
    const lineStarts = [...text.slice(start, end).matchAll(LATER_LINE)].map(
      ({ index }) => start + index + 1
    );

    return [
      { end: start, start, text: LIST_MARKER },
      ...lineStarts.map((lineStart) => ({
        end: lineStart,
        start: lineStart,
        text: shift,
      })),
      {
        end: insertAt,
        start: insertAt,
        text: writeListItem({ event, indent, lineBreak }),
      },
    ];
  }

  const lineEnd = findLineEnd({ index: end, text });
  const comment = text.slice(end, lineEnd);
  const indent = `${readIndent({ index: keyStart, text })}${LIST_INDENT}`;

  // A mapping wrapped by hand gives its later lines the marker's width too.
  const shift = " ".repeat(LIST_INDENT.length + LIST_MARKER.length);
  const value = text.slice(start, end).replaceAll(LATER_LINE, `${LF}${shift}`);

  return [
    {
      end: lineEnd,
      start: keyEnd,
      text: `${comment}${readLineBreak({ index: lineEnd, text })}${indent}${LIST_MARKER}${value}`,
    },
    {
      end: insertAt,
      start: insertAt,
      text: writeListItem({ event, indent, lineBreak }),
    },
  ];
}

/**
 * Write a new `verified` field holding the event, from the key on: bare on
 * the key's line, or as a one-item list on the line after it.
 */
function writeField(
  params: {
    /** The indent the field's key starts at. @example "" */
    indent: string;

    /** Whether the event goes in a `-` list. @example false */
    isList: boolean;

    /** The line break a list item starts with. @example `"\n"` */
    lineBreak: string;
  } & EventEditParams
): string {
  const { event, indent, isList, lineBreak } = params;
  const key = `${FRONTMATTER_KEYS.verified}:`;

  return isList
    ? `${key}${writeListItem({ event, indent: `${indent}${LIST_INDENT}`, lineBreak })}`
    : `${key} ${writeOneLine(event.fields)}`;
}
