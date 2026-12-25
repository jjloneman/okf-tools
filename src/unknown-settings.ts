/*
 * Finds each key of the okf config that isn't a setting, which okf-tools
 * ignores, so `okf check` can warn about it (`C001`), as issue #546 chose
 * over ignoring it without a word.
 *
 * - The keys and their lines come from one walk of the file's tokens, each
 *   key decoded as JSON, so an escaped key reads as `readOkfBlock` reads it;
 *   in `package.json` the last `okf` member counts, as `JSON.parse` keeps it.
 *
 * - `$schema` in `okf.config.json` is no finding, since an editor reads it;
 *   under `package.json`'s `okf` key no editor does, so it's one there.
 *
 * - A key names the closest setting only when it's close enough to be a
 *   misspelling, since a wrong guess, such as `exclude` for `include`,
 *   would mislead.
 */

import type { CheckFinding } from "./check-report.ts";

import { quoteEscaped } from "./actor.ts";
import { isTrivia, tokenizeJsonc } from "./jsonc.ts";
import {
  CONFIG_FILE,
  type ConfigFiles,
  type ConfigSource,
  PACKAGE_JSON,
  readOkfBlock,
  SCHEMA_KEY,
} from "./okf-block.ts";
import { OKF_SETTINGS, type OkfSetting } from "./okf-settings.ts";

/** A key of the okf config that isn't a setting. */
export type UnknownSetting = {
  /**
   * The setting it most likely misspells, or `undefined` when none is close.
   *
   * @example "rules"
   */
  closest: OkfSetting | undefined;

  /** The key, as JSON reads it. @example "rulez" */
  key: string;

  /** The 1-based line of the key in the file that holds it. @example 3 */
  line: number;

  /** The file that holds the config. @example "okf.config.json" */
  source: ConfigSource;
};

/** The code of the finding for a key that isn't a setting. */
export const UNKNOWN_SETTING_CODE = "C001";

/** The name of the rule that finds a key that isn't a setting. */
export const UNKNOWN_SETTING_RULE = "unknown-setting";

/**
 * The most edits a key may be from a setting to name it as the closest, a
 * decimal count: two covers a doubled or swapped letter in a long name.
 */
const MAX_EDIT_DISTANCE = 2;

/**
 * The share of a setting's length a key may differ by, as a divisor in
 * decimal: one edit for each four characters, so a five-letter setting such
 * as `rules` allows one, and `include` never names `exclude`.
 */
const LENGTH_PER_EDIT = 4;

/** A line's end in any of its three forms, a lone carriage return too. */
const LINE_BREAK = /\r\n?|\n/u;

/** The key of `package.json` whose object holds the settings. */
const OKF_KEY = "okf";

/**
 * Say that a key isn't a setting and what that means, naming the closest
 * setting, as its file spells it, when one is close.
 */
export function describeUnknownSetting(setting: UnknownSetting): string {
  const { closest, key, source } = setting;
  const isNested = source === PACKAGE_JSON;
  const place = isNested ? ` in the \`${OKF_KEY}\` key` : "";
  const hint =
    closest === undefined
      ? ""
      : ` The closest setting is \`${isNested ? `${OKF_KEY}.` : ""}${closest}\`.`;

  return `${quoteEscaped(key)}${place} isn't an okf setting, so okf-tools ignores it.${hint}`;
}

/**
 * Say each key of the okf config that isn't a setting, to end a refusal a
 * misspelled setting may explain, such as one for naming no bundle, which
 * stops before `okf check` can warn about the key.
 *
 * @returns a sentence for each key, each after a space, or `""` with none.
 */
export function describeUnknownSettings(files: ConfigFiles): string {
  return findUnknownSettings(files)
    .map((setting) => ` ${describeUnknownSetting(setting)}`)
    .join("");
}

/**
 * Find the setting a key most likely misspells: the one the fewest edits
 * away, compared without case, when that's few enough for its length.
 *
 * @returns the setting, or `undefined` when none is close.
 */
export function findClosestSetting(key: string): OkfSetting | undefined {
  const typed = key.toLowerCase();
  let closest: OkfSetting | undefined;
  let fewest = Number.POSITIVE_INFINITY;

  for (const setting of OKF_SETTINGS) {
    const limit = Math.min(
      MAX_EDIT_DISTANCE,
      Math.max(1, Math.floor(setting.length / LENGTH_PER_EDIT))
    );

    // A key much longer or shorter can't be within the limit, so isn't
    // measured, which keeps a very long key cheap.
    if (Math.abs(typed.length - setting.length) > limit) {
      continue;
    }

    const distance = measureEditDistance({
      from: typed,
      to: setting.toLowerCase(),
    });

    if (distance <= limit && distance < fewest) {
      closest = setting;
      fewest = distance;
    }
  }

  return closest;
}

/**
 * Find each key of the okf config that isn't a setting, in the file's order,
 * a key given twice once, at its first line.
 *
 * @returns the keys, none when the config can't be read or there's none.
 */
export function findUnknownSettings(files: ConfigFiles): UnknownSetting[] {
  const read = readOkfBlock(files);

  if (!read.isOk) {
    return [];
  }

  const { source, text } = read.value;

  if (source === undefined || text === undefined) {
    return [];
  }

  const known: ReadonlySet<string> = new Set(OKF_SETTINGS);
  const lines = readMemberLines({
    text,
    under: source === PACKAGE_JSON ? OKF_KEY : undefined,
  });

  return [...lines]
    .filter(
      ([key]) =>
        !known.has(key) && !(source === CONFIG_FILE && key === SCHEMA_KEY)
    )
    .map(([key, line]) => ({
      closest: findClosestSetting(key),
      key,
      line,
      source,
    }));
}

/**
 * List `okf check`'s findings about the okf config itself: a warning for
 * each key that isn't a setting, on the key's line in the file that holds
 * it.
 */
export function listConfigFindings(files: ConfigFiles): CheckFinding[] {
  return findUnknownSettings(files).map((setting) => ({
    code: UNKNOWN_SETTING_CODE,
    line: setting.line,
    message: describeUnknownSetting(setting),
    path: setting.source,
    rule: UNKNOWN_SETTING_RULE,
    severity: "warning",
  }));
}

/**
 * Count the single-character edits, an insert, a delete or a swap of one
 * for another, that turn one text into the other (Levenshtein's distance).
 */
function measureEditDistance(params: {
  /** The text as typed. @example "rulez" */
  from: string;

  /** The text to reach. @example "rules" */
  to: string;
}): number {
  const { from, to } = params;
  let row = Array.from({ length: to.length + 1 }, (_cell, index) => index);
  let distance = to.length;

  for (const [fromIndex, typed] of Array.from(from).entries()) {
    // The cell to the left of the one being filled, and the one above that.
    let left = fromIndex + 1;
    let diagonal = fromIndex;
    const next = [left];

    for (const [toIndex, above] of row.slice(1).entries()) {
      left = Math.min(
        left + 1,
        above + 1,
        diagonal + (typed === to.charAt(toIndex) ? 0 : 1)
      );

      diagonal = above;
      next.push(left);
    }

    row = next;
    distance = left;
  }

  return distance;
}

/** Decode a key's token, a JSON string, as the reader does. */
function readKey(token: string): string {
  return String(JSON.parse(token));
}

/**
 * Read the keys of the object that holds the settings, each with the line
 * of its first use: the file's top-level object, or the object under a
 * top-level key, the last one of that name.
 */
function readMemberLines(params: {
  /** The file's text, which already parsed. @example `'{ "okf": {} }'` */
  text: string;

  /**
   * The top-level key whose object holds the settings, or `undefined` when
   * the top-level object does.
   *
   * @example "okf"
   */
  under: string | undefined;
}): Map<string, number> {
  const { text, under } = params;
  const tokens = tokenizeJsonc(text).filter((token) => !isTrivia(token));
  const wanted = under === undefined ? 1 : 2;
  let lines = new Map<string, number>();
  let depth = 0;
  let isUnder = under === undefined;

  // A key is the string before a `:`, so each one is read at its colon.
  let previous = { slice: "", start: 0 };

  for (const token of tokens) {
    const slice = text.slice(token.start, token.end);

    if (slice === "{" || slice === "[") {
      depth += 1;
    } else if (slice === "}" || slice === "]") {
      depth -= 1;
    } else if (slice === ":" && depth === 1 && under !== undefined) {
      isUnder = readKey(previous.slice) === under;

      // A key given twice keeps its last value, so an earlier one's keys go.
      lines = isUnder ? new Map<string, number>() : lines;
    } else if (slice === ":" && depth === wanted && isUnder) {
      const key = readKey(previous.slice);

      lines.set(
        key,
        lines.get(key) ?? text.slice(0, previous.start).split(LINE_BREAK).length
      );
    }

    previous = { slice, start: token.start };
  }

  return lines;
}
