/*
 * The rule a display name is held to before it's written into a record,
 * which `okf.displayNames` and `verifyRecord` share.
 *
 * - It's written as given, so white space at either end is refused rather
 *   than trimmed, and it holds no character an actor can't (see
 *   `actor.ts`), since a reader couldn't check one.
 */

import { hasUnwritableCharacter } from "./actor.ts";
import { ENTRY_KEYS } from "./frontmatter/shared.ts";

/** The key a `verified` event holds its signer's display name under. */
export const DISPLAY_NAME_KEY: typeof ENTRY_KEYS.displayName =
  ENTRY_KEYS.displayName;

/**
 * Say why a display name can't be written, or nothing when it can: it isn't
 * blank, has no white space at either end, and holds no character an actor
 * can't.
 */
export function checkDisplayName(name: string): string | undefined {
  if (name.trim() === "") {
    return "is blank; use null for an actor shown by username only";
  }

  if (name.trim() !== name) {
    return "starts or ends with white space";
  }

  return hasUnwritableCharacter(name)
    ? "holds a character a name can't, such as a line break"
    : undefined;
}

/**
 * Read a display name a record's event holds: a name `checkDisplayName`
 * accepts, composed (NFC), or nothing for anything else, since a record may
 * hold any value under the key.
 */
export function readDisplayName(value: unknown): string | undefined {
  return typeof value === "string" && checkDisplayName(value) === undefined
    ? value.normalize("NFC")
    : undefined;
}
