/*
 * The record half of `okf migrate-names`: reading each `verified` event
 * whose `by` is in the old form, `<scheme>:<id> (<name>)`, and planning the
 * edit that moves its name to `x-okf-display-name`.
 *
 * - The edit replaces only the characters it changes, as a sign-off's does:
 *   `by` rewritten double-quoted and composed, and the name added after the
 *   event's last pair, as a renewal adds one. `compareMeaning` then checks
 *   the record means just that.
 *
 * - Every `at` is kept, so the move renews no sign-off.
 */

import { isCollection, isMap, isScalar, isSeq } from "yaml";

import type { Entry } from "./frontmatter/layout-types.ts";
import type { Outcome } from "./outcome.ts";

import { quoteEscaped } from "./actor.ts";
import { DISPLAY_NAME_KEY } from "./display-name-rule.ts";
import {
  addFields,
  planDisplayNameEdit,
} from "./frontmatter/display-name-edit.ts";
import { splitFrontmatter } from "./frontmatter/fence.ts";
import { readEditableLayout, readEntries } from "./frontmatter/layout.ts";
import { compareMeaning, findAmbiguity } from "./frontmatter/meaning.ts";
import {
  describeYamlErrors,
  ENTRY_KEYS,
  findPair,
  type Frontmatter,
  FRONTMATTER_KEYS,
  parseFrontmatter,
  readField,
  resolveAlias,
} from "./frontmatter/shared.ts";
import {
  applyEdits,
  type TextEdit,
  writeScalar,
} from "./frontmatter/text-edit.ts";
import { readText } from "./frontmatter/values.ts";
import { NO_SIGNER } from "./index-command.ts";
import { readNamedActor } from "./named-actor.ts";
import { isSpecActor } from "./spec-checks.ts";

/** A `verified` event whose `by` is written in the old form. */
export type NamedEvent = {
  /** Its plain actor, composed (NFC). @example "human:ana-lima" */
  actor: string;

  /** Its `at`, as written, if it has one. @example "2026-12-02T10:00:00Z" */
  at: string | undefined;

  /**
   * The name its `x-okf-display-name` holds, composed, when it holds text;
   * `null` for any other value, such as `null`; absent when it has none.
   *
   * @example "Ana Lima"
   */
  heldName?: null | string;

  /** Its place in `verified`, from 0. @example 0 */
  index: number;

  /** The name in its parentheses, composed (NFC). @example "Ana Lima" */
  name: string;
};

/** What a record holds that `okf migrate-names` reads. */
export type RecordScan = {
  /** Its events in the old form, in order. @example `[{ actor, … }]` */
  events: NamedEvent[];

  /** Its path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /**
   * The JSON of each `[actor, at]` pair whose `by` is already plain,
   * composed, to find a move that would sign one off twice.
   *
   * @example `new Set(['["human:ana-lima","2026-12-02T10:00:00Z"]'])`
   */
  plainSignOffs: ReadonlySet<string>;

  /**
   * Why its events can't be edited by position, when it holds some in the
   * old form; absent when they can.
   *
   * @example "a `verified` item is an alias"
   */
  problem?: string;

  /**
   * Each `by` that's neither an actor `W103` accepts nor in the old form,
   * with its place, for the signer to fix by hand.
   *
   * @example `[{ by: "human:Ana Lima", index: 1 }]`
   */
  strays: {
    /**
     * The `by`, as written, or `undefined` when it isn't text, such as a
     * list.
     *
     * @example "human:Ana Lima"
     */
    by: string | undefined;

    /** Its place in `verified`, from 0. @example 1 */
    index: number;
  }[];

  /** Its text. @example `"---\ntype: Decision\n---\n"` */
  text: string;
};

/** A `by` as `readLooseBys` reads it, with its place in `verified`. */
type LooseBy = {
  /**
   * The `by`, as written, or `undefined` when it's a value that isn't text,
   * such as a list.
   *
   * @example "human:ana-lima (Ana Lima)"
   */
  by: string | undefined;

  /** Its place, from 0. @example 0 */
  index: number;
};

/** Say why a value can't be read as an actor, for a report. */
export function describeStray(by: string | undefined): string {
  return by === undefined
    ? "isn't text, so it isn't an actor okf check accepts, such as human:<id>"
    : `${quoteEscaped(by)} isn't an actor okf check accepts, such as human:<id>`;
}

/** Write the JSON of a sign-off's `[actor, at]` pair, as a scan keys it. */
export function keySignOff(params: {
  /** The plain actor, composed. @example "human:ana-lima" */
  actor: string;

  /** The `at`, as written. @example "2026-12-02T10:00:00Z" */
  at: string | undefined;
}): string {
  return JSON.stringify([params.actor, params.at]);
}

/**
 * Plan a record's new text with the events of the given actors moved, its
 * text as it is when none of its events is theirs.
 *
 * @returns the new text, or why the edit can't be made as meant.
 */
export function planRecordMove(params: {
  /** The actors to move, plain and composed. @example `new Set(["human:a"])` */
  actors: ReadonlySet<string>;

  /** The record, as scanned. @example `scanRecord({ … })` */
  scan: RecordScan;
}): Outcome<string> {
  const { actors, scan } = params;
  const moved = scan.events.filter(({ actor }) => actors.has(actor));
  const block = splitFrontmatter(scan.text);

  if (moved.length === 0 || block === undefined) {
    return { isOk: true, value: scan.text };
  }

  const { text } = block;
  const doc = parseFrontmatter(text);
  const layout = readEditableLayout({ doc, text, verifiedBy: NO_SIGNER });
  const entries = layout.isOk ? readEntries(layout.layout.verified) : [];
  const isList = layout.isOk && layout.layout.verified.kind === "list";
  const intended = doc.clone();
  const edits: TextEdit[] = [];

  for (const event of moved) {
    const entry = entries[event.index];
    const planned =
      entry === undefined
        ? { isOk: false as const, reason: "its events can't be read" }
        : planEventMove({ entry, event, text });

    if (!planned.isOk) {
      return planned;
    }

    edits.push(...planned.value);

    const path = isList
      ? [FRONTMATTER_KEYS.verified, event.index]
      : [FRONTMATTER_KEYS.verified];

    intended.setIn([...path, ENTRY_KEYS.by], event.actor);
    intended.setIn([...path, DISPLAY_NAME_KEY], event.name);
  }

  const edited = applyEdits({ edits, text });
  const problem = compareMeaning({
    editedDoc: parseFrontmatter(edited),
    intended,
  });

  return problem === undefined
    ? {
        isOk: true,
        value: [
          scan.text.slice(0, block.start),
          edited,
          scan.text.slice(block.end),
        ].join(""),
      }
    : { isOk: false, reason: problem };
}

/**
 * Read a record's events in the old form, its plain sign-offs, and each
 * `by` the signer must fix by hand; one with no frontmatter that parses
 * has none of them.
 */
export function scanRecord(params: {
  /** Its path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /** Its text. @example `"---\ntype: Decision\n---\n"` */
  text: string;
}): RecordScan {
  const { filePath } = params;
  const events: NamedEvent[] = [];
  const plainSignOffs = new Set<string>();
  const strays: RecordScan["strays"] = [];
  const empty = { events, filePath, plainSignOffs, strays, text: params.text };
  const block = splitFrontmatter(params.text);
  const doc = block === undefined ? undefined : parseFrontmatter(block.text);

  if (block === undefined || doc === undefined) {
    return empty;
  }

  if (describeYamlErrors(doc) !== undefined) {
    return empty;
  }

  const { text } = block;
  const bys = readLooseBys(doc);

  for (const { by, index } of bys) {
    if (by === undefined) {
      strays.push({ by, index });
      continue;
    }

    const named = readNamedActor(by);
    const entry = readLooseEntry({ doc, index });
    const at = readText(readField({ doc, key: ENTRY_KEYS.at, map: entry }));

    if (named === undefined) {
      plainSignOffs.add(keySignOff({ actor: by.normalize("NFC"), at }));

      if (!isSpecActor(by)) {
        strays.push({ by, index });
      }

      continue;
    }

    events.push({
      actor: named.actor.normalize("NFC"),
      at,
      ...readHeldName({ doc, entry }),
      index,
      name: named.name.normalize("NFC"),
    });
  }

  const problem =
    events.length === 0 ? undefined : findLayoutProblem({ doc, text });

  return {
    events,
    filePath,
    plainSignOffs,
    ...(problem === undefined ? {} : { problem }),
    strays,
    text: params.text,
  };
}

/**
 * Say why a record's events can't be edited by position, as a sign-off
 * would refuse them, or nothing when they can.
 */
function findLayoutProblem(params: {
  /** The frontmatter, parsed. @example `parseFrontmatter(text)` */
  doc: Frontmatter;

  /** The frontmatter's text. @example `"type: Decision\n"` */
  text: string;
}): string | undefined {
  const { doc, text } = params;

  // YAML 1.2 ends a line at a lone carriage return, though the parser reads
  // it as text, so other tools could read the edited record differently.
  if (/\r(?!\n)/u.test(text)) {
    return "the frontmatter holds a carriage return that doesn't end a line";
  }

  const ambiguity = findAmbiguity(doc);

  if (ambiguity !== undefined) {
    return ambiguity;
  }

  const layout = readEditableLayout({ doc, text, verifiedBy: NO_SIGNER });

  return layout.isOk ? undefined : layout.reason;
}

/**
 * Plan the edits that move one event's name: its `by` rewritten as the
 * plain actor, and its name added, or kept when it holds it already.
 */
function planEventMove(params: {
  /** The event, as the layout reads it. @example `readEntries(…)[0]` */
  entry: Entry;

  /** The event, as the scan reads it. @example `{ actor, name, … }` */
  event: NamedEvent;

  /** The frontmatter's text. @example `"verified: …\n"` */
  text: string;
}): Outcome<TextEdit[]> {
  const { entry, event, text } = params;

  if (entry.by === undefined) {
    return { isOk: false, reason: "its events can't be read" };
  }

  const name = planDisplayNameEdit({ displayName: event.name, entry, text });

  if (!name.isOk) {
    return name;
  }

  return {
    isOk: true,
    value: [
      writeScalar({ isQuoted: true, node: entry.by, text, value: event.actor }),
      ...(name.edit === undefined ? [] : [name.edit]),
      ...(name.field === undefined
        ? []
        : [addFields({ entry, fields: [name.field], text })]),
    ],
  };
}

/**
 * Read the display name an event holds: its text, composed; `null` for any
 * other value; or nothing when it holds no `x-okf-display-name`.
 */
function readHeldName(params: {
  /** The frontmatter, parsed. @example `parseFrontmatter(text)` */
  doc: Frontmatter;

  /** The event's mapping. @example `doc.getIn(["verified", 0], true)` */
  entry: unknown;
}): Pick<NamedEvent, "heldName"> {
  const { doc, entry } = params;

  if (
    !isMap(entry) ||
    findPair({ key: DISPLAY_NAME_KEY, map: entry }) === undefined
  ) {
    return {};
  }

  const held = readText(readField({ doc, key: DISPLAY_NAME_KEY, map: entry }));

  return { heldName: held?.normalize("NFC") ?? null };
}

/**
 * Read each `verified` entry's `by`, whatever the layout, with its place, as
 * `W103` reads every event, history included: its text, or `undefined` for
 * a list or mapping, which `W103` fails too.
 */
function readLooseBys(doc: Frontmatter): LooseBy[] {
  const verified = readField({
    doc,
    key: FRONTMATTER_KEYS.verified,
    map: doc.contents,
  });
  const entries: unknown[] = isSeq(verified) ? verified.items : [verified];

  return entries.flatMap((item, index): LooseBy[] => {
    const entry = resolveAlias({ doc, node: item });
    const by = isMap(entry)
      ? readField({ doc, key: ENTRY_KEYS.by, map: entry })
      : undefined;
    if (isCollection(by)) {
      return [{ by: undefined, index }];
    }

    const value = isScalar(by) ? readText(by) : undefined;

    return value === undefined ? [] : [{ by: value, index }];
  });
}

/**
 * Read the `verified` entry at a place: an item of the list, or the bare
 * mapping at 0, aliases resolved.
 */
function readLooseEntry(params: {
  /** The frontmatter, parsed. @example `parseFrontmatter(text)` */
  doc: Frontmatter;

  /** The entry's place, from 0. @example 0 */
  index: number;
}): unknown {
  const { doc, index } = params;
  const verified = readField({
    doc,
    key: FRONTMATTER_KEYS.verified,
    map: doc.contents,
  });
  const entries: unknown[] = isSeq(verified) ? verified.items : [verified];

  return resolveAlias({ doc, node: entries[index] });
}
