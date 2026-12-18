/*
 * The OKF actor rule okf-tools holds `--by`, `okf.verifiedBy` and
 * `okf.signers` to, and how two actors are compared (§7).
 *
 * - An actor's id is an opaque string, so any script, spaces, quotes and
 *   punctuation are kept; every writer double-quotes it, so YAML reads it
 *   back as written.
 *
 * - Actors are compared, and written, in Unicode's composed form (NFC), so
 *   an accent typed as one character or as two names the same actor.
 */

/**
 * A character no actor may hold: a control character, C0 or C1, which a
 * writer would have to escape; half of a surrogate pair, which UTF-8 can't
 * hold; a line or paragraph separator, U+2028 or U+2029, which a writer
 * leaves as it is and a YAML 1.1 reader reads as a line break; or a
 * bidirectional override or isolate, which shows a name in another order
 * than it's stored.
 *
 * - The zero-width joiner and non-joiner aren't here, since Hindi, Persian
 *   and other scripts need them.
 */
const UNWRITABLE = /[\p{Cc}\p{Cs}\u2028\u2029\u202A-\u202E\u2066-\u2069]/u;

/** The base a `\u` escape writes a code point in. */
const HEX = 16;

/**
 * An actor's shape, as §7 gives it: `<producer>/<version>`, or
 * `<scheme>:<id>` with a scheme that starts with a letter, then an id that
 * isn't empty and may hold anything.
 */
const ACTOR = /^(?:[^\s/:]+\/|\p{Letter}[^\s/:]*:).+$/su;

/** Why an actor `hasUnwritableCharacter` refuses can't be written. */
export const UNWRITABLE_ACTOR =
  "holds a character an actor can't, such as a line break";

/** Say why a value can't be a `verified` entry's actor, quoted escaped. */
export function describeBadActor(value: string): string {
  return `${quoteEscaped(value)} isn't an actor a record can hold, such as human:jjloneman.`;
}

/**
 * Write each character `hasUnwritableCharacter` refuses in a text as a `\u`
 * escape, such as in JSON shown on a terminal, so none reaches it raw.
 */
export function escapeUnwritable(text: string): string {
  return text.replaceAll(
    new RegExp(UNWRITABLE, "gu"),
    (character) =>
      `\\u${character.charCodeAt(0).toString(HEX).padStart(4, "0")}`
  );
}

/** Whether a value holds a character no actor may (see `UNWRITABLE`). */
export function hasUnwritableCharacter(value: string): boolean {
  return UNWRITABLE.test(value);
}

/**
 * Whether a value is an actor a record can name: §7's shape (see `ACTOR`),
 * with no character `hasUnwritableCharacter` refuses.
 */
export function isActor(value: string): boolean {
  return ACTOR.test(value) && !hasUnwritableCharacter(value);
}

/** Whether two actors are the same once both are composed (NFC). */
export function isSameActor(params: {
  /** One actor. @example "human:José" */
  actor: string;

  /**
   * The other, perhaps with its accent typed as two characters.
   *
   * @example `"human:Jose\u0301"`
   */
  other: string;
}): boolean {
  const { actor, other } = params;

  return normalizeActor(actor) === normalizeActor(other);
}

/** Write an actor in Unicode's composed form (NFC). */
export function normalizeActor(actor: string): string {
  return actor.normalize("NFC");
}

/**
 * Quote a value for a message, as JSON does, with each character
 * `hasUnwritableCharacter` refuses written as an escape, so none reaches the
 * terminal.
 */
export function quoteEscaped(value: string): string {
  return escapeUnwritable(JSON.stringify(value));
}
