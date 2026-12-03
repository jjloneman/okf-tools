/*
 * Takes a signer's own sign-off back out of a record, in place, as
 * `verifyRecord` puts it in.
 *
 * - Edits replace only the characters they change, at the positions the
 *   parser reports, and the result is checked to mean the original without
 *   the signer's entries, and `draft` for `stable`, before it's returned.
 *
 * - It never touches another signer's entry.
 *
 * - Nothing here touches the file system; the clock is read only through
 *   `read.ts`, to tell whether another signer's sign-off is still current.
 */
import type { Document, YAMLSeq } from "yaml";

import { isMap, isScalar, isSeq } from "yaml";

import type { RecordVerification, TextEdit } from "./edit.ts";
import type { Entry } from "./layout.ts";
import type { Frontmatter, Placed, TextParams } from "./shared.ts";

import { applyEdits, writeScalar } from "./edit.ts";
import { parseRecord, refuseLayout, removeLines } from "./fields.ts";
import { readEditableLayout, readEntries } from "./layout.ts";
import { compareMeaning, findAmbiguity } from "./meaning.ts";
import {
  isCurrentVerification,
  isVerifiedAhead,
  readLatestByActor,
  readTrustTimes,
} from "./read.ts";
import {
  findLineEnd,
  FRONTMATTER_KEYS,
  isPlaced,
  isSignersBy,
  parseFrontmatter,
  readContentEnd,
  readLineStart,
  readNodeEnd,
  readString,
  resolveAlias,
} from "./shared.ts";
import { RECORD_STATUSES, REFUSAL_KINDS } from "./types.ts";

/**
 * What starts the line a block list item's mapping starts on: its `-`, then
 * the mapping or a tag or anchor on its first key.
 */
const LIST_ITEM_PREFIX = /^[ \t]*-[ \t]/u;

/** The outcome of revoking a sign-off: the new text, or why there's none. */
export type RecordRevocation =
  | {
      /**
       * Whether the sign-off was revoked; `false` here.
       *
       * @example false
       */
      isOk: false;

      /**
       * Why: the record holds no entry of the signer's.
       *
       * @example "noSignOff"
       */
      kind: "noSignOff";

      /**
       * Why, in words.
       *
       * @example "no sign-off by human:jjloneman"
       */
      reason: string;
    }
  | RecordVerification;

/** What `revokeRecord` needs: the record, and whose sign-off to take out. */
export type RevokeRecordParams = {
  /**
   * The record's text, frontmatter included.
   *
   * @example `"---\nstatus: stable\nverified: { by: human:jj, at: 2026-10-02T13:30:00Z }\n---\n"`
   */
  text: string;

  /**
   * Whose entries to take out, as `<kind>:<name>`.
   *
   * @example "human:jjloneman"
   */
  verifiedBy: string;
};

/** The edits that take the signer's entries out, or why they can't. */
type EditPlan =
  | {
      /**
       * The edits to make, none overlapping another.
       *
       * @example `[{ end: 60, start: 14, text: "" }]`
       */
      edits: TextEdit[];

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
       * @example "a `verified` item doesn't start its line"
       */
      reason: string;
    };

/**
 * Take the signer's own sign-off out of a record: every `verified` entry
 * whose `by` is `verifiedBy`, and a `stable` status set back to `draft`.
 *
 * - A `stable` status stays while another signer's sign-off still holds,
 *   as `okf verify` would set it again, and as `okf check`'s `T002`
 *   expects.
 *
 * - The whole `verified` field goes when every entry in it is the signer's,
 *   so a record never keeps an empty list.
 *
 * - Another signer's entry is never touched, and a status other than
 *   `stable` is left as it is, as `okf touch --draft` leaves it.
 *
 * - A record with no entry of the signer's is refused as `noSignOff`, so the
 *   caller can report it and leave it alone.
 *
 * - The same refusals as `verifyRecord`'s guard it: no frontmatter, YAML
 *   that isn't valid or whose meaning is ambiguous, a lone carriage return,
 *   a `status` or `verified` layout outside the allowlist, and an edit that
 *   would mean more than intended; a `stable` status with an anchor, an
 *   alias or a tag is refused too, since setting it back could change
 *   another field.
 *
 * - Everything outside the edited characters, line endings included, is kept
 *   byte for byte.
 */
export function revokeRecord(params: RevokeRecordParams): RecordRevocation {
  const { text: recordText, verifiedBy } = params;

  if (/[\n\r]/u.test(verifiedBy)) {
    return {
      isOk: false,
      kind: REFUSAL_KINDS.invalidParams,
      reason: "the signer's name holds a line break",
    };
  }

  const parsed = parseRecord(recordText);

  if (!parsed.isOk) {
    return parsed;
  }

  const { block, doc } = parsed;
  const { text } = block;
  const layout = readEditableLayout({ doc, text, verifiedBy });

  if (!layout.isOk) {
    return refuseLayout(layout.reason);
  }

  const { verified } = layout.layout;

  if (verified.kind === "absent" || verified.kind === "null") {
    return refuseNoSignOff(verifiedBy);
  }

  const entries = readEntries(verified);
  const ownIndexes = new Set(
    entries.flatMap(({ by }, index) =>
      by !== undefined && isSignersBy({ by, verifiedBy }) ? [index] : []
    )
  );

  if (ownIndexes.size === 0) {
    return refuseNoSignOff(verifiedBy);
  }

  // One entry on its own is the signer's here, so it goes with its field.
  const isWholeField =
    verified.kind === "entry" || ownIndexes.size === entries.length;
  const value = verified.kind === "entry" ? verified.entry.node : verified.node;

  const verifiedPlan = isWholeField
    ? {
        edits: [
          removeLines({
            from: verified.key.range[0],
            text,
            to: readTrailingEnd({
              from: readNodeEnd(value),
              text,
              to: readContentEnd({ index: value.range[2], text }),
            }),
          }),
        ],
        isOk: true as const,
      }
    : planItemRemoval({ entries, ownIndexes, sequence: verified.node, text });

  if (!verifiedPlan.isOk) {
    return refuseLayout(verifiedPlan.reason);
  }

  const statusPlan = isSignedOffByOthers({ doc, verifiedBy })
    ? { edits: [], isOk: true as const }
    : planStatusEdit({ doc, text });

  if (!statusPlan.isOk) {
    return refuseLayout(statusPlan.reason);
  }

  const edited = applyEdits({
    edits: [...verifiedPlan.edits, ...statusPlan.edits],
    text,
  });
  const editedDoc = parseFrontmatter(edited);
  const ambiguity = findAmbiguity(editedDoc);

  // The original's aliases all resolve, so an alias left without one points
  // at an anchor inside the entry taken out.
  const problem =
    ambiguity === undefined
      ? compareMeaning({
          editedDoc,
          intended: buildIntended({
            doc,
            isDrafted: statusPlan.edits.length > 0,
            isWholeField,
            ownIndexes,
          }),
        })
      : `taking the sign-off out would break an alias: ${ambiguity}`;

  if (problem !== undefined) {
    return refuseLayout(problem);
  }

  return {
    isOk: true,
    text: [
      recordText.slice(0, block.start),
      edited,
      recordText.slice(block.end),
    ].join(""),
  };
}

/**
 * Build a parsed copy of the frontmatter as the edits intend it: the
 * signer's entries taken out, and `draft` for `stable` when it was set back.
 */
function buildIntended(params: {
  /** The frontmatter, parsed. @example `parseFrontmatter("status: stable")` */
  doc: Document;

  /** Whether the status was set back to `draft`. @example true */
  isDrafted: boolean;

  /** Whether the whole `verified` field goes. @example false */
  isWholeField: boolean;

  /** The positions of the signer's entries in the list. @example new Set([0]) */
  ownIndexes: ReadonlySet<number>;
}): Document {
  const { doc, isDrafted, isWholeField, ownIndexes } = params;
  const intended = doc.clone();

  if (isDrafted) {
    intended.set(FRONTMATTER_KEYS.status, RECORD_STATUSES.draft);
  }

  const verified = intended.get(FRONTMATTER_KEYS.verified, true);

  if (isWholeField || !isSeq(verified)) {
    intended.delete(FRONTMATTER_KEYS.verified);

    // Frontmatter left with no field parses as nothing, not an empty mapping.
    if (isMap(intended.contents) && intended.contents.items.length === 0) {
      intended.contents = null;
    }
  } else {
    verified.items = verified.items.filter(
      (_item, index) => !ownIndexes.has(index)
    );
  }

  return intended;
}

/**
 * Whether someone other than the signer has a sign-off that keeps the record
 * `stable`, as `okf check`'s `T002` reads one: each actor's latest, current
 * or dated ahead of the clock, which `T004` flags instead.
 */
function isSignedOffByOthers(params: {
  /** The frontmatter, parsed. @example `parseFrontmatter("status: stable")` */
  doc: Frontmatter;

  /** Whose sign-off comes out. @example "human:jjloneman" */
  verifiedBy: string;
}): boolean {
  const { doc, verifiedBy } = params;
  const { generatedAt, verifications } = readTrustTimes(doc);

  return readLatestByActor(
    verifications.filter(({ by }) => by !== verifiedBy)
  ).some(
    ({ at }) =>
      isCurrentVerification({ at, generatedAt }) ||
      isVerifiedAhead({ generatedAt: undefined, verifiedAt: at })
  );
}

/**
 * Plan the edits that take the signer's items out of a `verified` list that
 * keeps someone else's.
 *
 * - An inline list is written again from the items it keeps, joined by
 *   `, `, keeping any space inside its brackets.
 *
 * - A block list loses each of the signer's items with its whole line or
 *   lines, so comments on lines of their own are kept.
 */
function planItemRemoval(
  params: {
    /** The list's entries, in order. @example `readEntries(layout.verified)` */
    entries: readonly Entry[];

    /** The positions of the signer's entries. @example new Set([0]) */
    ownIndexes: ReadonlySet<number>;

    /** The `verified` list. @example `doc.get("verified", true)` */
    sequence: Placed<YAMLSeq>;
  } & TextParams
): EditPlan {
  const { entries, ownIndexes, sequence, text } = params;
  const kept = entries.filter((_entry, index) => !ownIndexes.has(index));
  const own = entries.filter((_entry, index) => ownIndexes.has(index));

  if (sequence.flow === true) {
    const [open, close] = sequence.range;
    const inside = text.slice(open + 1, close - 1);
    const before = inside.slice(
      0,
      inside.length - inside.replace(/^[ \t]*/u, "").length
    );
    const after = inside.slice(inside.replace(/[ \t]*$/u, "").length);
    const items = kept
      .map(({ node }) => text.slice(node.range[0], readNodeEnd(node)))
      .join(", ");

    return {
      edits: [
        { end: close - 1, start: open + 1, text: `${before}${items}${after}` },
      ],
      isOk: true,
    };
  }

  const edits: TextEdit[] = [];

  for (const { node } of own) {
    const start = readLineStart({ index: node.range[0], text });

    // A mapping that starts on the line after its `-` would leave the `-`
    // behind, holding a null.
    if (!LIST_ITEM_PREFIX.test(text.slice(start, node.range[0]))) {
      return {
        isOk: false,
        reason: "a `verified` item doesn't start on its `-` line",
      };
    }

    edits.push(removeLines({ from: start, text, to: readNodeEnd(node) }));
  }

  return { edits, isOk: true };
}

/**
 * Plan the edit that sets a `stable` status back to `draft`, keeping its
 * quotes, or none for any other status.
 */
function planStatusEdit(
  params: {
    /** The frontmatter, parsed. @example `parseFrontmatter("status: stable")` */
    doc: Document;
  } & TextParams
): EditPlan {
  const { doc, text } = params;
  const value: unknown = doc.get(FRONTMATTER_KEYS.status, true);

  if (
    readString(resolveAlias({ doc, node: value })) !== RECORD_STATUSES.stable
  ) {
    return { edits: [], isOk: true };
  }

  if (
    !isScalar(value) ||
    !isPlaced(value) ||
    value.anchor !== undefined ||
    value.tag !== undefined
  ) {
    return {
      isOk: false,
      reason: "`status` has an anchor, an alias or a tag",
    };
  }

  return {
    edits: [writeScalar({ node: value, text, value: RECORD_STATUSES.draft })],
    isOk: true,
  };
}

/**
 * Find the last comment line trailing a value that's indented, so it goes
 * with the value, or a block scalar above would read it as its own text.
 *
 * - A comment at the start of its line stops it, since such a comment
 *   belongs to what follows, and no block scalar can take it in.
 *
 * @returns a position on that line, or `from` when there's none.
 */
function readTrailingEnd(
  params: {
    /** Where the value ends. @example 42 */
    from: number;

    /** Where the comments the parser reads as trailing it end. @example 60 */
    to: number;
  } & TextParams
): number {
  const { from, text, to } = params;
  const restStart = text.indexOf("\n", findLineEnd({ index: from, text })) + 1;
  let end = from;
  let lineStart = restStart;

  for (const line of text.slice(restStart, to).split("\n")) {
    if (line.startsWith("#")) {
      break;
    }

    if (line.trimStart().startsWith("#")) {
      end = lineStart + 1;
    }

    lineStart += line.length + 1;
  }

  return end;
}

/** Refuse a record that holds no entry of the signer's. */
function refuseNoSignOff(verifiedBy: string): RecordRevocation {
  return {
    isOk: false,
    kind: "noSignOff",
    reason: `no sign-off by ${verifiedBy}`,
  };
}
