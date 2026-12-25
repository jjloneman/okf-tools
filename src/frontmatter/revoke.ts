/*
 * Takes a signer's own sign-off back out of a record, in place, as
 * `verifyRecord` puts it in.
 *
 * - Edits replace only the characters they change, at the positions the
 *   parser reports, and the result is checked to mean the original without
 *   the signer's entries, and `draft` for `stable` or for no status, before
 *   it's returned.
 *
 * - It takes out only the signer's events that still count, and keeps the
 *   ones older than `generated.at` as the history OKF v0.3 keeps (§5.3).
 *
 * - It never touches another signer's entry.
 *
 * - Nothing here touches the file system; the clock is read only through
 *   `read.ts`, to tell whether another signer's sign-off is still current.
 */

import { type Document, isMap, isSeq, type YAMLSeq } from "yaml";

import type { RecordVerification } from "./edit.ts";
import type { Entry } from "./layout-types.ts";

import { isSameActor } from "../actor.ts";
import { planDraftStatus } from "./draft-status.ts";
import { type FieldsPlan, parseRecord, removeLines } from "./fields.ts";
import { readEditableLayout, readEntries } from "./layout.ts";
import { compareMeaning, findAmbiguity } from "./meaning.ts";
import {
  BLANKS,
  findLineEnd,
  findRunStart,
  readContentEnd,
  readLineStart,
} from "./position.ts";
import { isCurrentVerification, isHeldSignOff } from "./read.ts";
import { refuseLayout } from "./refuse.ts";
import {
  ENTRY_KEYS,
  type Frontmatter,
  FRONTMATTER_KEYS,
  isSignersBy,
  parseFrontmatter,
  type Placed,
  readField,
  readNodeEnd,
  resolveAlias,
  type TextParams,
} from "./shared.ts";
import { applyEdits, type TextEdit } from "./text-edit.ts";
import { readTime } from "./timestamps.ts";
import { readTrustTimes } from "./trust-times.ts";
import { RECORD_STATUSES, REFUSAL_KINDS, type Timestamp } from "./types.ts";
import { readTimestamp } from "./values.ts";

/**
 * What starts the line a block list item's mapping starts on: its `-`, then
 * the mapping or a tag or anchor on its first key.
 */
const LIST_ITEM_PREFIX = /^[ \t]*-[ \t]/u;

/**
 * What may follow an inline list's item to the end of its line for the
 * item to have the line to itself: its comma, blanks and a comment.
 */
const ALONE_AFTER_ITEM = /^[ \t]*,?[ \t]*(?:#.*)?\r?$/u;

/** One of the signer's `verified` events, as a revocation judges it. */
export type OwnEvent = {
  /**
   * Its `at`, if it has one that's text.
   *
   * @example "2026-10-02T13:30:00Z"
   */
  at: Timestamp | undefined;

  /**
   * Whether `revokeRecord` would take it out.
   *
   * @example true
   */
  isRevocable: boolean;
};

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

/** What `readOwnEvents` reads: the parse, and whose events. */
type OwnEventsParams = {
  /** The frontmatter, parsed. @example `parseFrontmatter("verified: …")` */
  doc: Frontmatter;

  /** Whose events to read. @example "human:jjloneman" */
  verifiedBy: string;
};

/**
 * Whether an event of the signer's is taken out by a revocation: current as
 * OKF v0.3 counts one, or with no `at`, or one that can't be read, which
 * `okf verify` would renew rather than keep.
 *
 * - The merge driver judges by it too, whoever's the event is, to tell a
 *   revocation from a sign-off pruned out of the history.
 */
export function isRevocable(params: {
  /** The event's `at`, if it has one. @example "2026-10-02T13:30:00Z" */
  at: Timestamp | undefined;

  /**
   * The record's `generated.at`, if it says.
   *
   * @example "2026-10-01T15:00:00Z"
   */
  generatedAt: Timestamp | undefined;
}): boolean {
  const { at, generatedAt } = params;

  return (
    at === undefined ||
    !readTime(at).isValid ||
    isCurrentVerification({ at, generatedAt })
  );
}

/**
 * Plan the edits that take the signer's items out of a `verified` list that
 * keeps someone else's.
 *
 * - An inline list on one line is written again from the items it keeps,
 *   joined by `, `, keeping any space inside its brackets.
 *
 * - An inline list that spans lines, as Prettier wraps one, loses each of
 *   the signer's items with its whole line or lines, so the others keep
 *   their lines and any trailing comma (see `planWrappedItemRemoval`).
 *
 * - A block list loses each of the signer's items with its whole line or
 *   lines, so comments on lines of their own are kept.
 */
export function planItemRemoval(
  params: {
    /** The list's entries, in order. @example `readEntries(layout.verified)` */
    entries: readonly Entry[];

    /** The positions of the signer's entries. @example new Set([0]) */
    ownIndexes: ReadonlySet<number>;

    /** The `verified` list. @example `doc.get("verified", true)` */
    sequence: Placed<YAMLSeq>;
  } & TextParams
): FieldsPlan {
  const { entries, ownIndexes, sequence, text } = params;
  const kept = entries.filter((_entry, index) => !ownIndexes.has(index));
  const own = entries.filter((_entry, index) => ownIndexes.has(index));
  const [open, close] = sequence.range;

  if (
    sequence.flow === true &&
    kept.length > 0 &&
    text.slice(open, close).includes("\n")
  ) {
    return planWrappedItemRemoval({ own, text });
  }

  if (sequence.flow === true) {
    const inside = text.slice(open + 1, close - 1);
    const before = inside.slice(
      0,
      inside.length - inside.replace(/^[ \t]*/u, "").length
    );
    const after = inside.slice(
      findRunStart({ characters: BLANKS, index: inside.length, text: inside })
    );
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
 * Read the signer's `verified` events, by meaning, aliases resolved, in any
 * layout, each with whether `revokeRecord` would take it out.
 *
 * - `okf verify --revoke` reads them on `HEAD`'s copy, through
 *   `staged-sign-offs.ts`, so a record left with only the signer's history
 *   isn't taken for a revocation still to commit.
 */
export function readOwnEvents(params: OwnEventsParams): OwnEvent[] {
  const { doc, verifiedBy } = params;
  const { generatedAt } = readTrustTimes(doc);
  const verified = readField({
    doc,
    key: FRONTMATTER_KEYS.verified,
    map: doc.contents,
  });
  const entries: unknown[] = isSeq(verified) ? verified.items : [verified];

  return entries.flatMap((item) => {
    const entry = resolveAlias({ doc, node: item });

    if (
      !isMap(entry) ||
      !isSignersBy({
        by: readField({ doc, key: ENTRY_KEYS.by, map: entry }),
        verifiedBy,
      })
    ) {
      return [];
    }

    const at = readTimestamp(
      readField({ doc, key: ENTRY_KEYS.at, map: entry })
    );

    return [{ at, isRevocable: isRevocable({ at, generatedAt }) }];
  });
}

/**
 * Take the signer's own sign-off out of a record: each of its `verified`
 * events that still counts, and a `stable` status, or none, set back to
 * `draft`, as `planDraftStatus` plans.
 *
 * - An event counts when it's current as OKF v0.3 counts one, at or after
 *   `generated.at` (§5.3), or can't be dated, with no `at` or one that can't
 *   be read; older ones stay as history.
 *
 * - The status stays as it is while another signer's sign-off still holds,
 *   as `okf verify` would set it again, and as `okf check`'s `T002`
 *   expects.
 *
 * - The whole `verified` field goes when every entry in it is the signer's,
 *   so a record never keeps an empty list.
 *
 * - Another signer's entry is never touched, and any other status is left
 *   as it is, as `okf touch --draft` leaves it.
 *
 * - A record with no such event of the signer's is refused as `noSignOff`,
 *   so the caller can report it and leave it alone.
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
    return refuseLayout({ problem: layout.reason });
  }

  const { map, verified } = layout.layout;

  if (
    map === undefined ||
    verified.kind === "absent" ||
    verified.kind === "null"
  ) {
    return refuseNoSignOff(verifiedBy);
  }

  const { generatedAt } = readTrustTimes(doc);
  const entries = readEntries(verified);
  const ownIndexes = new Set(
    entries.flatMap(({ at, by }, index) =>
      by !== undefined &&
      isSignersBy({ by, verifiedBy }) &&
      isRevocable({ at: readTimestamp(at), generatedAt })
        ? [index]
        : []
    )
  );

  if (ownIndexes.size === 0) {
    const hasHistory = entries.some(
      ({ by }) => by !== undefined && isSignersBy({ by, verifiedBy })
    );

    return hasHistory
      ? {
          isOk: false,
          kind: "noSignOff",
          reason: `no current sign-off by ${verifiedBy}; earlier ones stay as history`,
        }
      : refuseNoSignOff(verifiedBy);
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
    return refuseLayout({ problem: verifiedPlan.reason });
  }

  const statusPlan = isSignedOffByOthers({ doc, verifiedBy })
    ? { edits: [], isOk: true as const }
    : planDraftStatus({ doc, map, text });

  if (!statusPlan.isOk) {
    return refuseLayout({ problem: statusPlan.reason });
  }

  // The status comes last: where both start together, `applyEdits` applies
  // them in this order, so a new status line isn't taken out with `verified`.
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
    return refuseLayout({ problem });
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
 * signer's entries taken out, and `status: draft` when it was set back.
 */
function buildIntended(params: {
  /** The frontmatter, parsed. @example `parseFrontmatter("status: stable")` */
  doc: Document;

  /** Whether the status was set back to `draft`. @example true */
  isDrafted: boolean;

  /** Whether the whole `verified` field goes. @example false */
  isWholeField: boolean;

  /**
   * The positions of the signer's entries in the list.
   *
   * @example new Set([0])
   */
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
  } else {
    verified.items = verified.items.filter(
      (_item, index) => !ownIndexes.has(index)
    );
  }

  return intended;
}

/**
 * Whether someone other than the signer has a sign-off that keeps the record
 * `stable`: any of their events that `isHeldSignOff` holds, history read
 * too, so `okf check`'s `T002` never flags the record as a draft.
 */
function isSignedOffByOthers(params: {
  /** The frontmatter, parsed. @example `parseFrontmatter("status: stable")` */
  doc: Frontmatter;

  /** Whose sign-off comes out. @example "human:jjloneman" */
  verifiedBy: string;
}): boolean {
  const { doc, verifiedBy } = params;
  const { generatedAt, verifications } = readTrustTimes(doc);

  return verifications.some(
    ({ at, by }) =>
      !isSameActor({ actor: by, other: verifiedBy }) &&
      isHeldSignOff({ at, generatedAt })
  );
}

/**
 * Plan the edits that take the signer's items out of an inline list that
 * spans lines, each with its whole line or lines, its comma and any comment
 * after it included.
 *
 * - An item that shares a line with another item or a bracket is refused,
 *   since taking out its lines would take the other with it.
 */
function planWrappedItemRemoval(
  params: {
    /** The signer's entries. @example `readEntries(layout.verified)` */
    own: readonly Entry[];
  } & TextParams
): FieldsPlan {
  const { own, text } = params;
  const edits: TextEdit[] = [];

  for (const { node } of own) {
    const [start] = node.range;
    const end = readNodeEnd(node);
    const before = text.slice(readLineStart({ index: start, text }), start);
    const after = text.slice(end, findLineEnd({ index: end, text }));

    if (before.trim() !== "" || !ALONE_AFTER_ITEM.test(after)) {
      return {
        isOk: false,
        reason: "a `verified` item shares its line with another",
      };
    }

    edits.push(removeLines({ from: start, text, to: end }));
  }

  return { edits, isOk: true };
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
