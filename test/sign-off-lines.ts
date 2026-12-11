import { formatCheckboxLine } from "../src/sign-off-checkbox.ts";
import { formatDraftLine, formatHeadLine } from "../src/sign-off-lines.ts";

/** A fabricated head commit. */
export const HEAD = "e8da3644c0b1e8da3644c0b1e8da3644c0b1e8da";

/** A fabricated earlier commit. */
export const EARLIER = "0123456789abcdef0123456789abcdef01234567";

/** The head line for `HEAD`. */
export const HEAD_LINE: string = formatHeadLine(HEAD);

/** The line for `kb/a.md`, written for `EARLIER`. */
export const A_LINE: string = formatDraftLine({
  blob: "aaaa",
  commit: EARLIER,
  path: "kb/a.md",
});

/** A comment's text of the given lines, after a heading. */
export function bodyOf(lines: readonly string[]): string {
  return ["## 📝 Draft records", "", ...lines].join("\n");
}

/**
 * A comment's text holding the checkbox, ticked or not, then the given
 * lines, after a heading.
 */
export function checkboxBodyOf(params: {
  /** Whether the checkbox is ticked. @example true */
  isTicked: boolean;

  /** The lines after it. @example [A_LINE, HEAD_LINE] */
  lines: readonly string[];
}): string {
  const { isTicked, lines } = params;

  return bodyOf([formatCheckboxLine(isTicked), "", ...lines]);
}
