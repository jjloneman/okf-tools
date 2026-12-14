/*
 * The refusal every edit gives a layout it won't touch.
 *
 * - It imports only from `types.ts`, so each edit can use it, whichever of
 *   them it imports.
 */

import { REFUSAL_KINDS, type RefusalKind } from "./types.ts";

/** What a refusal asks for when its edit names nothing more specific. */
const HAND_EDIT_HINT = "edit the record by hand";

/** A refusal of a layout that needs a hand edit, as every edit returns it. */
export type LayoutRefusal = {
  /**
   * Whether the edit was made; `false` here.
   *
   * @example false
   */
  isOk: false;

  /**
   * Why the edit was refused, as a code to switch on.
   *
   * @example "unsupportedLayout"
   */
  kind: RefusalKind;

  /**
   * Why the edit was refused, in words, ending with what to do instead.
   *
   * @example "`verified` holds a single value; edit the record by hand"
   */
  reason: string;
};

/** Refuse a layout that needs a hand edit, saying so. */
export function refuseLayout(params: {
  /**
   * What to do instead, when not to edit the record by hand.
   *
   * @example "cite the new path by hand"
   */
  hint?: string;

  /**
   * What about the layout is refused.
   *
   * @example "`verified` holds a single value"
   */
  problem: string;
}): LayoutRefusal {
  const { hint = HAND_EDIT_HINT, problem } = params;

  return {
    isOk: false,
    kind: REFUSAL_KINDS.unsupportedLayout,
    reason: `${problem}; ${hint}`,
  };
}
