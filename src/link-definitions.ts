/*
 * The link reference definitions that end a record's body, such as the
 * `[#12]: <url>` lines `issue-links` writes, kept in order by label, for the
 * `link-definitions-sorted` house rule and its fix.
 *
 * - It reads only the trailing run: unindented definitions, each whole on
 *   one line, after the body's last other block, with blank lines between
 *   them allowed. A footnote definition isn't one, and isn't moved.
 *
 * - Labels sort as CommonMark matches them, case-folded with whitespace
 *   collapsed, a run of digits by its value and the rest by code unit, with
 *   no locale, so every machine sorts the same, `[#9]` before `[#10]`.
 *
 * - The fix refuses a run that defines a label twice, since CommonMark keeps
 *   the first, so the order would change the link; and a sort the
 *   trivial-edit check doesn't pass, such as one moving a definition's title,
 *   which is read as text, so a signed-off record stays signed off (§5.2).
 */
import type { Outcome } from "./outcome.ts";

import { findDefinitions, readBlockLines } from "./markdown-blocks.ts";
import { findBodyStart, maskCode, splitLines } from "./markdown.ts";
import { isTrivialEdit } from "./trivial-edit.ts";

/** A definition in the trailing run: its line, and the label it sorts by. */
type RunDefinition = {
  /** Its line's text, without its line break. @example "[#12]: https://x/12" */
  content: string;

  /** Its line break. @example `"\n"` */
  ending: string;

  /** Its label, matched as CommonMark matches labels. @example "#12" */
  key: string;

  /** Its label, as written. @example "#12" */
  label: string;

  /** Its line's index in the body. @example 7 */
  line: number;
};

/**
 * A whole link reference definition on one line, unindented, by its label.
 *
 * - The label, its brackets and the colon after them, never a footnote's.
 * - The destination, in angle brackets or bare.
 * - An optional title, in double or single quotes or parentheses.
 */
const DEFINITION_LINE = new RegExp(
  String.raw`^\[(?<label>(?!\^)(?:\\.|[^\\\]])+)\]:` +
    String.raw`[\t ]*(?:<[^<>]*>|[^\s<]\S*)` +
    String.raw`(?:[\t ]+(?:"(?:\\.|[^"\\])*"` +
    String.raw`|'(?:\\.|[^'\\])*'` +
    String.raw`|\((?:\\.|[^()\\])*\)))?[\t ]*$`,
  "u"
);

/** A run of digits, or of anything else, the pieces a label sorts by. */
const LABEL_PIECE = /\d+|\D+/gu;

/** Whitespace inside a label, which CommonMark collapses to one space. */
const LABEL_SPACE = /[\t\n\r ]+/gu;

/**
 * Compare two labels: piece by piece, a run of digits in both by its value,
 * anything else by code unit, as `tags-sorted` compares tags.
 *
 * @example `compareLabelKeys("#9", "#10")` // -1
 */
export function compareLabelKeys(left: string, right: string): number {
  const leftPieces = left.match(LABEL_PIECE) ?? [];
  const rightPieces = right.match(LABEL_PIECE) ?? [];

  for (const [index, leftPiece] of leftPieces.entries()) {
    const rightPiece = rightPieces[index];

    if (rightPiece === undefined) {
      return 1;
    }

    const order = comparePieces(leftPiece, rightPiece);

    if (order !== 0) {
      return order;
    }
  }

  return leftPieces.length < rightPieces.length ? -1 : 0;
}

/**
 * Find the first definition in a record's trailing run that sorts before
 * the one above it, by its line in the record.
 *
 * @returns it and the label above it, or `undefined` when they're in order.
 */
export function findUnsortedDefinition(text: string):
  | {
      /** Its label, as written. @example "#9" */
      label: string;

      /** Its 1-based line in the record. @example 42 */
      line: number;

      /** The label above it, as written. @example "#10" */
      previous: string;
    }
  | undefined {
  const bodyStart = findBodyStart(text);
  const found = findOutOfOrder(readTrailingRun(text.slice(bodyStart)));

  return found === undefined
    ? undefined
    : {
        label: found.definition.label,
        line:
          text.slice(0, bodyStart).split("\n").length + found.definition.line,
        previous: found.previous.label,
      };
}

/**
 * Sort the definitions that end a record's body by label, dropping the
 * blank lines between them, each line keeping the line break its place had.
 *
 * - A run already in order, with no blank lines inside it, is left as it is.
 *
 * - A body whose last line has no line break gains one, as a formatter adds.
 */
export function sortLinkDefinitions(text: string): Outcome<string> {
  const bodyStart = findBodyStart(text);
  const body = text.slice(bodyStart);
  const run = readTrailingRun(body);
  const first = run[0];
  const last = run.at(-1);

  if (
    first === undefined ||
    last === undefined ||
    (findOutOfOrder(run) === undefined &&
      last.line - first.line + 1 === run.length)
  ) {
    return { isOk: true, value: text };
  }

  if (new Set(run.map(({ key }) => key)).size < run.length) {
    return {
      isOk: false,
      reason:
        "a label is defined twice at the end of the body, and CommonMark keeps the first, so sorting would change a link; remove one by hand",
    };
  }

  const lines = splitLines(body).map(
    ({ content, ending }) => `${content}${ending}`
  );

  /*
   * Each line moves with its own line break; the body's last line may have
   * none, so a line moved off the end takes the first's.
   *
   * - The run has two lines or more here, so the first has a line break.
   */
  const lineBreak = first.ending;
  const sorted = [...run]
    .sort((left, right) => compareLabelKeys(left.key, right.key))
    .map(
      ({ content, ending }) => `${content}${ending === "" ? lineBreak : ending}`
    );
  const sortedBody = [
    ...lines.slice(0, first.line),
    ...sorted,
    ...lines.slice(last.line + 1),
  ].join("");

  if (!isTrivialEdit({ after: sortedBody, before: body })) {
    return {
      isOk: false,
      reason:
        "sorting the definitions at the end of the body would move a title, which counts as text, so the record would need signing off again; sort them by hand",
    };
  }

  return { isOk: true, value: `${text.slice(0, bodyStart)}${sortedBody}` };
}

/** Compare two pieces of a label: digits by value, the rest by code unit. */
function comparePieces(left: string, right: string): number {
  if (/^\d/u.test(left) && /^\d/u.test(right)) {
    const difference = BigInt(left) - BigInt(right);

    return Number(difference > 0n) - Number(difference < 0n);
  }

  return Number(left > right) - Number(left < right);
}

/** Find the first definition in a run that sorts before the one above it. */
function findOutOfOrder(run: readonly RunDefinition[]):
  | {
      /** The definition out of order. @example `{ label: "#9", … }` */
      definition: RunDefinition;

      /** The one above it. @example `{ label: "#10", … }` */
      previous: RunDefinition;
    }
  | undefined {
  let previous: RunDefinition | undefined;

  for (const definition of run) {
    if (
      previous !== undefined &&
      compareLabelKeys(previous.key, definition.key) > 0
    ) {
      return { definition, previous };
    }

    previous = definition;
  }

  return undefined;
}

/**
 * Read the run of definitions that ends a body: each whole on one line and
 * starting a block, after the last line that's neither one nor blank.
 */
function readTrailingRun(body: string): RunDefinition[] {
  const lines = splitLines(body);

  // The block readers read LF line breaks, so each line keeps its index.
  const normalized = lines.map(({ content }) => `${content}\n`).join("");
  const starts = new Set(
    findDefinitions({
      lines: readBlockLines(normalized),
      masked: maskCode(normalized),
    }).map(({ start }) => start)
  );
  const run: RunDefinition[] = [];
  let offset = normalized.length;

  for (const [line, { content, ending }] of [...lines.entries()].reverse()) {
    offset -= content.length + 1;

    if (content.trim() === "") {
      continue;
    }

    const label = DEFINITION_LINE.exec(content)?.groups?.label;

    if (label === undefined || !starts.has(offset)) {
      break;
    }

    run.unshift({ content, ending, key: toLabelKey(label), label, line });
  }

  return run;
}

/**
 * Match a label as CommonMark does, case-folded with whitespace collapsed,
 * folding as commonmark.js does.
 */
function toLabelKey(label: string): string {
  return label.trim().replaceAll(LABEL_SPACE, " ").toLowerCase().toUpperCase();
}
