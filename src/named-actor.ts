/*
 * The old way of naming a signer, `<scheme>:<id> (<name>)`, which
 * `okf migrate-names` moves to the plain actor and `x-okf-display-name`, and
 * which the trust rules read as its plain actor when they pair a sign-off
 * across two copies of a record.
 *
 * - One parser serves both, so the pairing reads exactly what the command
 *   moves: a moved event pairs with the one it was, and nothing else does.
 *
 * - The same parser refuses the form wherever a person types a signer's
 *   actor, so the names the command moved never come back.
 */

import {
  describeBadActor,
  isActor,
  normalizeActor,
  quoteEscaped,
} from "./actor.ts";
import { checkDisplayName } from "./display-name-rule.ts";
import { quoteForShell } from "./merge-config.ts";

/** An actor written with a name after it, as `readNamedActor` reads one. */
export type NamedActor = {
  /** The plain actor, as written. @example "human:TrazomGnagflow1756" */
  actor: string;

  /** The name in the parentheses, as written. @example "Wolfgang Mozart" */
  name: string;
};

/**
 * The old form: an actor as `W103` reads one, `<scheme>:<id>` with an id of
 * no white space, then one space and a name in parentheses, ending the value.
 */
const NAMED_ACTOR = /^[A-Za-z][\d+.A-Za-z-]*:\S+ \(.+\)$/su;

/** How many characters, ` (`, sit between the actor and its name. */
const NAME_OPENING_LENGTH = 2;

/**
 * Say why `okf config displayNames set` refuses an actor in the old form,
 * which would become a key in it: the plain actor to pass instead, for the
 * name the person gave. `undefined` for an actor in any other form.
 */
export function checkDisplayNameActor(value: string): string | undefined {
  const named = readNamedActor(value);

  return named === undefined
    ? undefined
    : `${quoteEscaped(value)} writes a name after the actor, so it can't be a key in displayNames. Pass --actor ${quoteForShell(named.actor)} to name the plain actor. To move names already in records, run okf migrate-names.`;
}

/**
 * Say why a signer's actor a person typed is refused: one that isn't an
 * actor, or one in the old form; `undefined` when it can sign.
 */
export function checkSignerActor(value: string): string | undefined {
  return isActor(value) ? describeNamedActor(value) : describeBadActor(value);
}

/**
 * Read a `by` written in the old form, `<scheme>:<id> (<name>)`, as its
 * actor and name, or `undefined` for anything else.
 *
 * - The actor must be one `isActor` accepts, and the name one
 *   `checkDisplayName` accepts, whose parentheses each close an earlier one,
 *   so `human:a (b) (c)` isn't read as the name `b) (c`.
 */
export function readNamedActor(by: string): NamedActor | undefined {
  if (!NAMED_ACTOR.test(by)) {
    return undefined;
  }

  // The id holds no white space, so the first space ends the actor.
  const space = by.indexOf(" ");
  const actor = by.slice(0, space);
  const name = by.slice(space + NAME_OPENING_LENGTH, -1);

  return isActor(actor) &&
    checkDisplayName(name) === undefined &&
    hasBalancedParentheses(name)
    ? { actor, name }
    : undefined;
}

/**
 * Read the actor a `by` names, composed (NFC): the plain actor of one in the
 * old form, or the value as written.
 */
export function readPlainActor(by: string): string {
  return normalizeActor(readNamedActor(by)?.actor ?? by);
}

/**
 * Say why a signer's actor typed in the old form is refused, and how to name
 * the signer instead, or `undefined` for an actor in any other form.
 */
function describeNamedActor(value: string): string | undefined {
  const named = readNamedActor(value);

  if (named === undefined) {
    return undefined;
  }

  const { actor, name } = named;

  // `--` keeps a name that starts with `-` from being read as a flag.
  const end = name.startsWith("-") ? "-- " : "";

  return `${quoteEscaped(value)} writes a name after the actor, which okf check --strict fails in a record. Use ${quoteEscaped(actor)}, and save the name with: okf config displayNames set --actor ${quoteForShell(actor)} ${end}${quoteForShell(name)}. To move names already in records, run okf migrate-names.`;
}

/** Whether each `)` in a text closes an earlier `(`, and every `(` closes. */
function hasBalancedParentheses(text: string): boolean {
  let depth = 0;

  for (const character of text) {
    if (character === "(") {
      depth += 1;
    } else if (character === ")") {
      depth -= 1;

      if (depth < 0) {
        return false;
      }
    }
  }

  return depth === 0;
}
