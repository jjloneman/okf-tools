/*
 * The old way of naming a signer, `<scheme>:<id> (<name>)`, which
 * `okf migrate-names` moves to the plain actor and `x-okf-display-name`, and
 * which the trust rules read as its plain actor when they pair a sign-off
 * across two copies of a record.
 *
 * - One parser serves both, so the pairing reads exactly what the command
 *   moves: a moved event pairs with the one it was, and nothing else does.
 */

import { isActor, normalizeActor } from "./actor.ts";
import { checkDisplayName } from "./display-name-rule.ts";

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
