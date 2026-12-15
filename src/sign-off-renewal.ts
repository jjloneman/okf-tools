/*
 * Whether `okf sign-off` signs a record off again that its signer already
 * signed off, as `okf verify` renews one a cited file changed for since
 * #366: the one place the GitHub path decides it, so a change to how a
 * renewal is made, such as keeping each sign-off as history, changes it
 * here alone.
 */

import type { RecordState } from "./frontmatter/read.ts";

/**
 * Decide whether a record may be signed off from GitHub, by the signer's
 * state and its line in the sign-off comment.
 *
 * - A record the signer hasn't signed off, or whose sign-off no longer
 *   covers it, is signed as any draft is.
 *
 * - One the signer already signed off is signed again only when its line
 *   is a renewal's, which okf-check writes for a signed-off record a cited
 *   file changed for, so the run renews the signer's `at` as `okf verify`
 *   does, keeping `generated` and `status`; any other is refused as already
 *   verified.
 */
export function canRenew(params: {
  /**
   * Whether the record's line lists it to sign off again.
   *
   * @example true
   */
  isRenewal: boolean;

  /** The record's state for the signer. @example "verified" */
  state: RecordState;
}): boolean {
  const { isRenewal, state } = params;

  return state !== "verified" || isRenewal;
}
