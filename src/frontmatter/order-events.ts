/*
 * Puts the `verified` events a merge adds where their time falls among the
 * current side's, for `merge-verified.ts`.
 *
 * - The order is for a person reading the list: OKF v0.3 §5.2 reads the
 *   latest event by its `at`, not its place.
 *
 * - The current side's events never change their order, the common
 *   ancestor's among them.
 *
 * - An item moves as the text it's written as, so no value is rewritten
 *   (§4).
 */

import type { YAMLMap, YAMLSeq } from "yaml";

import type { VerifiedLayout } from "./layout-types.ts";
import type { TextEdit } from "./text-edit.ts";
import type { Event } from "./verified-events.ts";

import { LF, readContentEnd, readLineStart } from "./position.ts";
import { type Placed, readNodeEnd, type TextParams } from "./shared.ts";

/** What `orderEvents` needs: the events kept, and the ones to place. */
export type OrderEventsParams = {
  /**
   * The other side's events the merge adds, in that side's order.
   *
   * @example `theirs.filter((event) => !hasEvent({ event, events: base }))`
   */
  added: readonly Event[];

  /**
   * The current side's events the merge keeps, in that side's order.
   *
   * @example `ours.filter((event) => hasEvent({ event, events: theirs }))`
   */
  kept: readonly Event[];

  /**
   * Every event the other side holds, in its order.
   *
   * @example `side.events`
   */
  theirs: readonly Event[];
};

/** Where one list item's text is. */
type Span = {
  /** Where it ends, exclusive. @example 52 */
  end: number;

  /** Where it starts. @example 10 */
  start: number;
};

/**
 * Order a merge's events: the kept ones as they are, with each added one
 * right after the last event that isn't later than it.
 *
 * - On a tie, the current side's event comes first.
 *
 * - An added event never goes before one that precedes it on its own side,
 *   so a side that wasn't in time order isn't re-sorted.
 *
 * - An event whose `at` can't be read is never later and never earlier, so
 *   an added one goes last, and no added event goes before one.
 */
export function orderEvents(params: OrderEventsParams): Event[] {
  const { added, kept, theirs } = params;
  const ordered = [...kept];

  for (const event of added) {
    const own = theirs.findIndex(({ identity }) => identity === event.identity);
    const earlier = new Set(
      theirs.slice(0, own).map(({ identity }) => identity)
    );
    const after = ordered
      .map((other) => earlier.has(other.identity) || !isLater({ event, other }))
      .lastIndexOf(true);

    ordered.splice(after + 1, 0, event);
  }

  return ordered;
}

/**
 * Plan the edits that put a record's `verified` events in the intended
 * order, none when it holds only a bare one, or none at all.
 *
 * - A block item moves as its whole lines, from its `-`, so it keeps its
 *   indent, however wide its marker is, and the line break that ends it.
 *
 * - An item in an inline list moves alone, so the commas, spaces and line
 *   breaks between items stay where they are.
 */
export function planEventOrder(
  params: {
    /** The record's events, in the order written. @example `side.events` */
    events: readonly Event[];

    /** The same events, in the order to write them. @example `side.events` */
    intended: readonly Event[];

    /**
     * The record's `verified`, checked editable.
     *
     * @example `readEditableLayout({ doc, text }).layout.verified`
     */
    verified: VerifiedLayout;
  } & TextParams
): TextEdit[] {
  const { events, intended, text, verified } = params;

  if (verified.kind !== "list") {
    return [];
  }

  const spans = readItemSpans({ sequence: verified.node, text });

  // Each place takes the event that goes there; `slice` pairs them up with
  // no index that could miss.
  return intended.flatMap(({ identity }, place) => {
    const from = events.findIndex((event) => event.identity === identity);

    return spans.slice(from, from + 1).flatMap(({ end, start }) =>
      spans.slice(place, place + 1).map((span) => ({
        ...span,
        text: text.slice(start, end),
      }))
    );
  });
}

/** Whether an event is later than the added one, when both times read. */
function isLater(params: {
  /** The added event. @example `readEvent(node)` */
  event: Event;

  /** The event it's compared with. @example `readEvent(node)` */
  other: Event;
}): boolean {
  const { event, other } = params;

  return (
    event.millis !== undefined &&
    other.millis !== undefined &&
    other.millis > event.millis
  );
}

/**
 * Read where each item of a list is: alone in an inline list, or its whole
 * lines in a block one.
 *
 * - A block item runs to the next one's first line, so it takes along any
 *   blank lines a block scalar ending it may hold.
 *
 * - Its `-` is the last thing before its mapping, on that line or one
 *   above, since a list that holds a comment, tag or anchor isn't merged.
 */
function readItemSpans(
  params: {
    /** The `verified` list. @example `doc.get("verified", true)` */
    sequence: Placed<YAMLSeq>;
  } & TextParams
): Span[] {
  const { sequence, text } = params;
  const nodes = sequence.items as Placed<YAMLMap>[];

  if (sequence.flow === true) {
    return nodes.map((node) => ({
      end: readNodeEnd(node),
      start: node.range[0],
    }));
  }

  const starts = nodes.map(({ range }) =>
    readLineStart({
      index: readContentEnd({ index: range[0], text }) - 1,
      text,
    })
  );

  // A block scalar's range may end after its line break, not before it.
  const listEnd = text.indexOf(LF, readNodeEnd(sequence) - 1) + LF.length;

  return starts.map((start, place) => ({
    end: starts[place + 1] ?? listEnd,
    start,
  }));
}
