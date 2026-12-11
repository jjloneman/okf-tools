/*
 * The sign-off comment's checkbox, which a signer ticks in a browser to sign
 * off every record the comment lists as ready, as `/okf verify all` does:
 * the one line a person may change without the comment losing its trust.
 *
 * - The OKF check always writes it unticked, while `/okf leave-draft` keeps
 *   it as it was; GitHub's web page ticks it by rewriting that line alone,
 *   `[ ]` to `[x]`, as probed on 2026-12-11.
 *
 * - `[X]` reads as ticked too, as `contains()` in the workflow's `if`
 *   ignores case.
 */

/** What the checkbox says, after its box. */
export const CHECKBOX_LABEL = "**Sign off every record listed as ready**";

/** Each way the checkbox line reads, and whether it's ticked. */
const CHECKBOX_LINES: ReadonlyMap<string, boolean> = new Map([
  [`- [ ] ${CHECKBOX_LABEL}`, false],
  [`- [X] ${CHECKBOX_LABEL}`, true],
  [`- [x] ${CHECKBOX_LABEL}`, true],
]);

/** Write the checkbox line, ticked or not. */
export function formatCheckboxLine(isTicked: boolean): string {
  return `- [${isTicked ? "x" : " "}] ${CHECKBOX_LABEL}`;
}

/**
 * Whether one text ticks the checkbox another holds unticked, changing
 * nothing else.
 */
export function isCheckboxTick(params: {
  /** The text after the edit. @example "## 📝 Draft records…" */
  after: string;

  /** The text before it. @example "## 📝 Draft records…" */
  before: string;
}): boolean {
  return (
    isCheckboxToggle(params) &&
    readTicked(params.before) === false &&
    readTicked(params.after) === true
  );
}

/**
 * Whether one text is another with nothing changed but the checkbox, ticked
 * or unticked, or with nothing changed at all, as an edit that only saved
 * the comment again makes.
 */
export function isCheckboxToggle(params: {
  /** The text after the edit. @example "## 📝 Draft records…" */
  after: string;

  /** The text before it. @example "## 📝 Draft records…" */
  before: string;
}): boolean {
  return untick(params.after) === untick(params.before);
}

/**
 * Whether a text's checkbox is ticked, or `undefined` when it holds none.
 *
 * @example readTicked("- [x] **Sign off every record listed as ready**")
 */
export function readTicked(text: string): boolean | undefined {
  for (const line of text.split("\n")) {
    const isTicked = readCheckbox(line);

    if (isTicked !== undefined) {
      return isTicked;
    }
  }

  return undefined;
}

/** Whether a line is the checkbox ticked, or `undefined` when it isn't it. */
function readCheckbox(line: string): boolean | undefined {
  return CHECKBOX_LINES.get(line);
}

/** A text with its checkbox unticked, so two that differ only there match. */
function untick(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      readCheckbox(line) === undefined ? line : formatCheckboxLine(false)
    )
    .join("\n");
}
