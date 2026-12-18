/*
 * The display names `okf.displayNames` gives actors, which a sign-off
 * writes beside the actor as `x-okf-display-name` (OKF v0.3 §4.1), and how
 * okf-tools shows one.
 *
 * - The map is the only place a name comes from, so a local sign-off and a
 *   GitHub one, which reads the default branch's map, write the same name.
 *
 * - A name is unauthenticated text anyone can write into a record, so it's
 *   only ever shown after the actor, never in its place.
 */

import type { Verification } from "./frontmatter/types.ts";
import type { Outcome } from "./outcome.ts";

import {
  describeBadActor,
  isActor,
  isSameActor,
  normalizeActor,
} from "./actor.ts";
import { checkDisplayName } from "./display-name-rule.ts";
import { isPlainObject } from "./json.ts";
import {
  type ConfigFiles,
  type ConfigSource,
  describeSetting,
  readOkfBlock,
} from "./okf-block.ts";
import { toTerminalLine } from "./output.ts";

/**
 * A display name for each actor: a name, or `null` for an actor decided to
 * have none; an actor not listed hasn't been decided. Keys and names are
 * composed (NFC).
 */
export type DisplayNames = Readonly<Record<string, null | string>>;

/** What a signer is shown as: the actor, and the name beside it. */
export type Signer = {
  /** The actor. @example "human:TrazomGnagflow1756" */
  by: string;

  /**
   * The display name beside it, if any.
   *
   * @example "Wolfgang Amadeus Mozart"
   */
  displayName?: string | undefined;
};

/**
 * A control or format character but for the joiners, which hold an emoji or
 * a script's letters together and can't reorder text, or a line or
 * paragraph separator: each is shown as a space.
 */
const HIDDEN_IN_NAME =
  /[^\P{Cc}\n\r\t]|[^\P{Cf}\u{200C}\u{200D}]|[\p{Zl}\p{Zp}]/gu;

/** Splits text into what a reader sees as one character each. */
const GRAPHEMES = new Intl.Segmenter("en-US", { granularity: "grapheme" });

/**
 * The most UTF-16 code units of a name that is shown, as `draft-wording.ts`
 * caps a record's title, so one long name can't push a report's other lines
 * out of view.
 */
const MAX_SHOWN_LENGTH = 200;

/** An example of the map, for its messages. */
const EXAMPLE = '`{ "human:TrazomGnagflow1756": "Wolfgang Amadeus Mozart" }`';

/**
 * Check a parsed `okf.displayNames`: an object whose every key is an actor,
 * no two the same once composed, and whose every value is a name
 * `checkDisplayName` accepts, or `null`.
 *
 * @returns the map, its keys and names composed (NFC), or why it's refused,
 * naming the actor whose entry is wrong.
 */
export function checkDisplayNames(params: {
  /** The file the settings came from, if any. @example "package.json" */
  source: ConfigSource | undefined;

  /** The value, unchecked. @example `{ "human:a": "A" }` */
  value: unknown;
}): Outcome<DisplayNames> {
  const { source, value } = params;
  const setting = describeSetting({ key: "displayNames", source });

  if (!isPlainObject(value)) {
    return {
      isOk: false,
      reason: `${setting} must map each actor to a display name, or to null for an actor shown by username only, such as ${EXAMPLE}.`,
    };
  }

  const names: Record<string, null | string> = {};

  for (const [actor, name] of Object.entries(value)) {
    const reason = checkEntry({ actor, name, setting });

    if (reason !== undefined) {
      return { isOk: false, reason };
    }

    const key = normalizeActor(actor);

    if (Object.hasOwn(names, key)) {
      return {
        isOk: false,
        reason: `${setting} names ${JSON.stringify(key)} twice, typed two ways; keep one.`,
      };
    }

    names[key] = typeof name === "string" ? name.normalize("NFC") : null;
  }

  return { isOk: true, value: names };
}

/**
 * Say who signed, for a terminal: the actor, then the display name in
 * parentheses, each on one line, so a name can't break the line it's on
 * or reorder it.
 */
export function describeSigner(signer: Signer): string {
  const { by, displayName } = signer;
  const actor = toTerminalLine(by);
  const name = displayName === undefined ? undefined : toNameLine(displayName);

  return name === undefined ? actor : `${actor} (${name})`;
}

/**
 * Find the display name the map gives an actor, compared composed.
 *
 * @returns the name, or `undefined` for an actor the map gives none, by
 * `null` or by leaving it out.
 */
export function findDisplayName(params: {
  /** The actor. @example "human:TrazomGnagflow1756" */
  actor: string;

  /**
   * The map, checked.
   *
   * @example `{ "human:TrazomGnagflow1756": "Wolfgang Amadeus Mozart" }`
   */
  displayNames: DisplayNames;
}): string | undefined {
  const { actor, displayNames } = params;
  const key = normalizeActor(actor);

  return hasDisplayNameEntry({ actor, displayNames })
    ? (displayNames[key] ?? undefined)
    : undefined;
}

/**
 * Find the display name an actor's sign-off at a time holds, from a
 * record's events, so the name shown is the one that was signed.
 *
 * @returns the name, or `undefined` when no such event holds one.
 */
export function findEventDisplayName(params: {
  /** When the sign-off was made. @example "2026-10-02T13:30:00Z" */
  at: string;

  /** Who made it. @example "human:TrazomGnagflow1756" */
  by: string;

  /**
   * The record's events, as `readRecordSummary` reads them.
   *
   * @example `[{ at: "2026-10-02T13:30:00Z", by: "human:jj" }]`
   */
  verifications: readonly Verification[] | undefined;
}): string | undefined {
  const { at, by, verifications = [] } = params;

  return verifications.find(
    (event) => event.at === at && isSameActor({ actor: event.by, other: by })
  )?.displayName;
}

/**
 * Whether the map has a key for an actor, compared composed, even one that
 * maps to `null`: a decision made, which `okf verify` doesn't ask again.
 */
export function hasDisplayNameEntry(params: {
  /** The actor. @example "human:TrazomGnagflow1756" */
  actor: string;

  /**
   * The map, checked, its keys composed.
   *
   * @example `{ "human:TrazomGnagflow1756": null }`
   */
  displayNames: DisplayNames;
}): boolean {
  const { actor, displayNames } = params;

  return Object.hasOwn(displayNames, normalizeActor(actor));
}

/**
 * Read `okf.displayNames`, reading only that key, so another key can't stop
 * a sign-off from GitHub; none when it's missing.
 */
export function readDisplayNames(files: ConfigFiles): Outcome<DisplayNames> {
  const read = readOkfBlock(files);

  if (!read.isOk) {
    return read;
  }

  const { block, source } = read.value;
  const value = block?.displayNames;

  return value === undefined
    ? { isOk: true, value: {} }
    : checkDisplayNames({ source, value });
}

/**
 * Write a name on one line to show it: each control or format character but
 * a joiner as a space, each run of white space as one, and past 200 UTF-16
 * code units, cut before the character, as a reader sees one, that would
 * take it past them, with an ellipsis.
 *
 * @returns the line, or `undefined` when nothing is left to show.
 */
export function toNameLine(name: string): string | undefined {
  const line = name
    .replaceAll(HIDDEN_IN_NAME, " ")
    .replaceAll(/\s+/gu, " ")
    .trim();
  let kept = "";

  for (const { segment } of GRAPHEMES.segment(line)) {
    if (kept.length + segment.length > MAX_SHOWN_LENGTH) {
      kept = kept === "" ? "" : `${kept.trimEnd()}…`;

      break;
    }

    kept += segment;
  }

  return kept === "" ? undefined : kept;
}

/**
 * Say why one entry of `okf.displayNames` is refused, or nothing when it's
 * accepted.
 */
function checkEntry(params: {
  /** The key. @example "human:TrazomGnagflow1756" */
  actor: string;

  /** The value, unchecked. @example "Wolfgang Amadeus Mozart" */
  name: unknown;

  /**
   * The setting, named as its file spells it.
   *
   * @example "`okf.displayNames` in package.json"
   */
  setting: string;
}): string | undefined {
  const { actor, name, setting } = params;

  if (!isActor(actor)) {
    return `${setting} must map actors: ${describeBadActor(actor)}`;
  }

  const shown = JSON.stringify(actor);

  if (name === null) {
    return undefined;
  }

  if (typeof name !== "string") {
    return `${setting} gives ${shown} a value that isn't a name or null.`;
  }

  const reason = checkDisplayName(name);

  return reason === undefined
    ? undefined
    : `${setting} gives ${shown} a display name that ${reason}.`;
}
