/*
 * Compare a text `okf init` wrote with the one it would write now, when a
 * formatter may have rewrapped the copy in between.
 *
 * - Prettier rewraps Markdown to a repo's own width, so two copies that
 *   differ only in spaces, tabs and line breaks say the same thing.
 */

/**
 * The whitespace a formatter moves.
 *
 * - It leaves out the non-breaking space, which a regex's own whitespace class
 *   matches: it breaks a command pasted into a shell, so a copy that holds
 *   one is out of date.
 */
const FORMATTER_WHITESPACE = /[\t\n\r ]+/gu;

/** Whether two texts are the same but for spaces, tabs and line breaks. */
export function isSameButWhitespace(params: {
  /**
   * One text, such as the installed copy.
   *
   * @example `"- Run it\n  first."`
   */
  left: string;

  /**
   * The other text, such as the one this version writes.
   *
   * @example "- Run it first."
   */
  right: string;
}): boolean {
  return collapse(params.left) === collapse(params.right);
}

/**
 * Turn each run of whitespace into one space, with one at each end.
 *
 * - It pads rather than trims, since `trim` drops a non-breaking space too.
 */
function collapse(text: string): string {
  return ` ${text} `.replaceAll(FORMATTER_WHITESPACE, " ");
}
