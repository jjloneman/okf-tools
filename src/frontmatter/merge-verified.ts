/*
 * Merges a record's `verified` events three ways for the merge driver, so a
 * merge keeps each side's sign-offs as history (OKF v0.3 §5.3) rather than
 * only the current side's.
 *
 * - An event is the same on every side when its `by` names the same actor
 *   and its `at` the same instant, however each is written.
 *
 * - An event the common ancestor had and one side took out, as a renewal or
 *   a revocation does, stays out; one only the other side added goes in.
 *
 * - The merged record's events keep their text, and an added one is written
 *   with every value double-quoted, on one line or as a block mapping as
 *   `okf.style: match` reads the record; nothing else in the record changes
 *   (§4).
 *
 * - `order-events.ts` places each added event by its time.
 *
 * - Nothing here touches the file system, git, or the clock.
 */

import { isMap, type YAMLSeq } from "yaml";

import type { Outcome } from "../outcome.ts";
import type { EditableLayout } from "./layout-types.ts";

import { type NewEvent, readEventLayout } from "./event-layout.ts";
import { parseRecord, removeLines } from "./fields.ts";
import { readEditableLayout, readEntries } from "./layout.ts";
import { findAmbiguity } from "./meaning.ts";
import { orderEvents, planEventOrder } from "./order-events.ts";
import { planItemRemoval } from "./revoke.ts";
import {
  ENTRY_KEYS,
  type Frontmatter,
  FRONTMATTER_KEYS,
  type Placed,
  readNodeEnd,
} from "./shared.ts";
import { applyEdits, type TextEdit } from "./text-edit.ts";
import { ENTRY_STYLES } from "./types.ts";
import { isFirstEventListed, planAppend } from "./verified-append.ts";
import {
  type Event,
  readFieldEvents,
  readSide,
  writeEventFields,
} from "./verified-events.ts";

/**
 * A signer no event names, so the layout check reads every event's `by`
 * and leaves its `at` alone, which the merge never edits.
 */
const NO_SIGNER = "";

/** What `mergeVerified` needs: the three sides and the merged record. */
export type MergeVerifiedParams = {
  /**
   * The common ancestor's record, empty for a file both sides added.
   *
   * @example
   * ```ts
   * "---\nverified: { by: human:a, at: 2026-10-01T00:00:00Z }\n---\n"
   * ```
   */
  base: string;

  /**
   * The current side's record.
   *
   * @example
   * ```ts
   * "---\nverified: { by: human:a, at: 2026-10-02T00:00:00Z }\n---\n"
   * ```
   */
  ours: string;

  /**
   * The merged record, with one side's `verified` back in place.
   *
   * @example
   * ```ts
   * "---\nverified: { by: human:a, at: 2026-10-02T00:00:00Z }\n---\n"
   * ```
   */
  text: string;

  /**
   * The other side's record.
   *
   * @example
   * ```ts
   * "---\nverified: { by: human:b, at: 2026-10-03T00:00:00Z }\n---\n"
   * ```
   */
  theirs: string;
};

/** A record read for one edit: its parse, layout and events. */
type Editable = {
  /**
   * The frontmatter's position in the record, its text and line break.
   *
   * @example `splitFrontmatter(text)`
   */
  block: {
    /** Where the frontmatter ends in the record. @example 120 */
    end: number;

    /** The opening fence's line break. @example `"\n"` */
    lineBreak: string;

    /** Where the frontmatter starts in the record. @example 4 */
    start: number;

    /** The frontmatter's text. @example `"verified: { … }\n"` */
    text: string;
  };

  /**
   * The frontmatter, parsed.
   *
   * @example `parseFrontmatter("verified: { … }")`
   */
  doc: Frontmatter;

  /**
   * The record's `verified` events, in the order written.
   *
   * @example `side.events`
   */
  events: readonly Event[];

  /**
   * The frontmatter's `status` and `verified`, checked editable.
   *
   * @example `readEditableLayout({ doc, text, verifiedBy: "" }).layout`
   */
  layout: EditableLayout;
};

/** One step's planner: the edits to make, or why it refuses. */
type Step = (editable: Editable) => Outcome<TextEdit[]>;

/** What a step's planner needs: the record, and the events it should hold. */
type StepParams = {
  /** The record, read. @example `readEditable(text)` */
  editable: Editable;

  /**
   * The events it should hold.
   *
   * @example `side.events`
   */
  intended: readonly Event[];
};

/**
 * Merge the `verified` events of a merged record from the three sides.
 *
 * - When every side writes `verified` the same, or none has one, the record
 *   is returned as it is, whatever its layout.
 *
 * - The events kept are the current side's, less any the ancestor had that
 *   the other side took out, and the other side's own, less any the
 *   ancestor had, each placed by its time, as `orderEvents` says: each
 *   side's additions go in, and each side's removals stay out.
 *
 * - The merged record is edited in a fixed number of steps, read again
 *   before each, so no input can keep it editing: one per intended event,
 *   which appends the first it lacks, if any, after the last one, a bare
 *   mapping becoming a `-` list first; then one that takes out every event
 *   it shouldn't hold, each with its line, or the whole field when none is
 *   left; then a check that it holds what was intended; then one that puts
 *   the events in order, checked again.
 *
 * - When the events can't be put in order, the added ones stay after the
 *   others, since §5.2 gives their order no meaning, so it's no reason to
 *   leave a conflict.
 *
 * @returns the record, or why its events can't be merged by these edits,
 * such as an anchor, alias, tag or comment in any version's `verified`, a
 * value that isn't text or null, an event written twice, one two versions write
 * with different fields, or a layout the edits refuse; the merge then keeps
 * git's conflict.
 */
export function mergeVerified(params: MergeVerifiedParams): Outcome<string> {
  const base = readSide(params.base);
  const ours = readSide(params.ours);
  const theirs = readSide(params.theirs);

  if (!base.isOk) {
    return base;
  }

  if (!ours.isOk) {
    return ours;
  }

  if (!theirs.isOk) {
    return theirs;
  }

  if (
    base.value.field === ours.value.field &&
    ours.value.field === theirs.value.field
  ) {
    return { isOk: true, value: params.text };
  }

  const baseEvents = base.value.events;
  const ourEvents = ours.value.events;
  const theirEvents = theirs.value.events;

  if (!baseEvents.isOk) {
    return baseEvents;
  }

  if (!ourEvents.isOk) {
    return ourEvents;
  }

  if (!theirEvents.isOk) {
    return theirEvents;
  }

  return mergeEvents({
    base: baseEvents.value,
    ours: ourEvents.value,
    text: params.text,
    theirs: theirEvents.value,
  });
}

/**
 * Read a record, plan one step's edits on it, and apply them.
 *
 * @returns the record, or why it can't be read for an edit or the step
 * refuses it.
 */
function applyStep(params: {
  /**
   * The step's planner.
   *
   * @example `(editable) => ({ isOk: true, value: [] })`
   */
  plan: Step;

  /** The record's text. @example `"---\nverified: { … }\n---\n"` */
  text: string;
}): Outcome<string> {
  const { plan, text } = params;
  const editable = readEditable(text);

  if (!editable.isOk) {
    return editable;
  }

  const edits = plan(editable.value);

  if (!edits.isOk) {
    return edits;
  }

  const { block } = editable.value;

  return {
    isOk: true,
    value: [
      text.slice(0, block.start),
      applyEdits({ edits: edits.value, text: block.text }),
      text.slice(block.end),
    ].join(""),
  };
}

/**
 * Apply each step in turn, each to what the one before it left.
 *
 * @returns the record, or why the first step that refused it did.
 */
function applySteps(params: {
  /**
   * The steps' planners, in order.
   *
   * @example `[(editable) => planRemoval({ editable, intended })]`
   */
  steps: readonly Step[];

  /** The record's text. @example `"---\nverified: { … }\n---\n"` */
  text: string;
}): Outcome<string> {
  const { steps, text } = params;

  return steps.reduce<Outcome<string>>(
    (applied, plan) =>
      applied.isOk ? applyStep({ plan, text: applied.value }) : applied,
    { isOk: true, value: text }
  );
}

/**
 * Find an event two versions write with different fields, such as one side
 * adding a note to it, which keeping either side's copy would lose.
 */
function findChangedEvent(
  versions: readonly (readonly Event[])[]
): Event | undefined {
  const written = new Map<string, string>();
  const identityKeys = new Set<string>([ENTRY_KEYS.at, ENTRY_KEYS.by]);

  // `by` and `at` already match by identity, however each is written.
  return versions.flat().find((event) => {
    const fields = JSON.stringify(
      event.fields
        .filter(([key]) => !identityKeys.has(key))
        .sort(([first], [second]) => first.localeCompare(second))
    );
    const earlier = written.get(event.identity);

    written.set(event.identity, fields);

    return earlier !== undefined && earlier !== fields;
  });
}

/** Whether a list holds an event, by its identity. */
function hasEvent(params: {
  /** The event to look for. @example `readEvent(node)` */
  event: Event;

  /** The list to look in. @example `side.events` */
  events: readonly Event[];
}): boolean {
  const { event, events } = params;

  return events.some(({ identity }) => identity === event.identity);
}

/**
 * Whether the record holds exactly the intended events, each as written,
 * every other field as the original held it, and no ambiguous meaning.
 */
function isMergedAsIntended(params: {
  /** The record as edited. @example `readEditable(text)` */
  editable: Editable;

  /**
   * The events it should hold.
   *
   * @example `side.events`
   */
  intended: readonly Event[];

  /**
   * The merged record before any edit.
   *
   * @example `"---\nverified: { … }\n---\n"`
   */
  original: string;
}): boolean {
  const { editable, intended, original } = params;
  const parsed = parseRecord(original);
  const toSorted = (events: readonly Event[]): string =>
    JSON.stringify(
      events
        .map(({ fields }) => JSON.stringify(fields))
        .sort((first, second) => first.localeCompare(second))
    );

  return (
    toSorted(editable.events) === toSorted(intended) &&
    parsed.isOk &&
    JSON.stringify(readOtherFields(editable.doc)) ===
      JSON.stringify(readOtherFields(parsed.doc)) &&
    findAmbiguity(editable.doc) === undefined
  );
}

/**
 * Merge the three sides' events into the record, as `mergeVerified` says.
 *
 * @returns the record, or why the edits can't merge them.
 */
function mergeEvents(params: {
  /** The common ancestor's events. @example [] */
  base: readonly Event[];

  /** The current side's events. @example `side.events` */
  ours: readonly Event[];

  /** The merged record. @example `"---\nverified: { … }\n---\n"` */
  text: string;

  /** The other side's events. @example `side.events` */
  theirs: readonly Event[];
}): Outcome<string> {
  const { base, ours, text, theirs } = params;

  if (findChangedEvent([base, ours, theirs]) !== undefined) {
    return {
      isOk: false,
      reason: "two versions write one `verified` event with different fields",
    };
  }

  const intended = orderEvents({
    added: theirs.filter(
      (event) =>
        !hasEvent({ event, events: ours }) && !hasEvent({ event, events: base })
    ),
    kept: ours.filter(
      (event) =>
        !hasEvent({ event, events: base }) ||
        hasEvent({ event, events: theirs })
    ),
    theirs,
  });
  const check: Step = (editable) =>
    isMergedAsIntended({ editable, intended, original: text })
      ? { isOk: true, value: [] }
      : {
          isOk: false,
          reason: "the edits wouldn't leave exactly both sides' events",
        };
  const merged = applySteps({
    steps: [
      ...intended.map(
        () => (editable: Editable) => planNextAppend({ editable, intended })
      ),
      (editable) => planRemoval({ editable, intended }),
      check,
    ],
    text,
  });

  if (!merged.isOk) {
    return merged;
  }

  const ordered = applySteps({
    steps: [
      ({ block, events, layout: { verified } }) => ({
        isOk: true,
        value: planEventOrder({ events, intended, text: block.text, verified }),
      }),
      check,
    ],
    text: merged.value,
  });

  return ordered.isOk ? ordered : merged;
}

/**
 * Plan the edit that appends the first intended event the record lacks,
 * after its last one, or none when it lacks none.
 */
function planNextAppend(params: StepParams): Outcome<TextEdit[]> {
  const { editable, intended } = params;
  const { block, doc, events, layout } = editable;
  const added = intended.find((event) => !hasEvent({ event, events }));

  if (added === undefined) {
    return { isOk: true, value: [] };
  }

  // The merge reads no config, which may be mid-merge too, so the record's
  // own text decides the layout, as `match` reads it.
  const event: NewEvent = {
    fields: writeEventFields(added),
    layout: readEventLayout({
      events: readEntries(layout.verified).map(({ node }) => node),
      generated: doc.get(FRONTMATTER_KEYS.generated, true),
      style: ENTRY_STYLES.match,
    }),
  };
  const { text } = block;

  return {
    isOk: true,
    value: planAppend({
      event,
      isList: isFirstEventListed({ event, layout, text }),
      layout,
      lineBreak: block.lineBreak,
      text,
    }),
  };
}

/**
 * Plan the edits that take out every event the record shouldn't hold, or
 * none when it holds none.
 *
 * @returns the edits, or why the layout refuses them.
 */
function planRemoval(params: StepParams): Outcome<TextEdit[]> {
  const { editable, intended } = params;
  const { block, doc, events, layout } = editable;
  const { text } = block;
  const isRemoved = (event: Event): boolean =>
    !hasEvent({ event, events: intended });

  if (!events.some(isRemoved)) {
    return { isOk: true, value: [] };
  }

  const value = doc.get(FRONTMATTER_KEYS.verified, true);

  /*
   * Every event goes only when none is intended, and an added one always
   * turns a bare mapping into a list first, so a partial removal is from a
   * list.
   */
  if (intended.length === 0) {
    const field = layout.verified as Exclude<
      EditableLayout["verified"],
      {
        /** The layout with no key to remove from. @example "absent" */
        kind: "absent";
      }
    >;

    return {
      isOk: true,
      value: [
        removeLines({
          from: field.key.range[0],
          text,
          to: readNodeEnd(value),
        }),
      ],
    };
  }

  const plan = planItemRemoval({
    entries: readEntries(layout.verified),
    ownIndexes: new Set(
      events.flatMap((event, index) => (isRemoved(event) ? [index] : []))
    ),
    sequence: value as Placed<YAMLSeq>,
    text,
  });

  return plan.isOk
    ? { isOk: true, value: plan.edits }
    : { isOk: false, reason: plan.reason };
}

/**
 * Read a record for one edit, or why it can't be: it isn't a record, its
 * layout can't be edited, or its events can't be carried across.
 */
function readEditable(recordText: string): Outcome<Editable> {
  const parsed = parseRecord(recordText);

  if (!parsed.isOk) {
    return { isOk: false, reason: parsed.reason };
  }

  const { block, doc } = parsed;
  const layout = readEditableLayout({
    doc,
    text: block.text,
    verifiedBy: NO_SIGNER,
  });

  if (!layout.isOk) {
    return { isOk: false, reason: layout.reason };
  }

  const events = readFieldEvents(doc);

  return events.isOk
    ? {
        isOk: true,
        value: { block, doc, events: events.value, layout: layout.layout },
      }
    : events;
}

/** Read every field but `verified`, as plain data, to compare two parses. */
function readOtherFields(doc: Frontmatter): unknown {
  const copy = doc.clone();

  // Frontmatter the edits emptied holds no mapping, so it reads as `null`,
  // unlike any frontmatter that held one, and the merge is refused.
  if (isMap(copy.contents)) {
    copy.delete(FRONTMATTER_KEYS.verified);
  }

  return copy.toJSON();
}
