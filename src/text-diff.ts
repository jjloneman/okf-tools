/*
 * The diffs the commands print for a preview: `okf migrate`'s default run,
 * and every `--dry-run`.
 *
 * - Each is a unified diff with no context lines, which reads as the edit
 *   a real run makes, not as a patch to apply.
 */
import type { Output } from "./output.ts";

import { toTerminalLine } from "./output.ts";

/** A file a preview prints: its path, and its text before and after. */
export type PreviewedFile = {
  /**
   * The file's path from the repo root, for the diff's headers.
   *
   * @example "docs/decisions/a.md"
   */
  filePath: string;

  /**
   * Whether the run would create the file, so the diff starts from
   * `/dev/null`.
   *
   * @example true
   */
  isNew?: boolean;

  /**
   * The file's text before the change; empty for a new file.
   *
   * @example `"---\nstatus: draft\n---\n"`
   */
  originalText: string;

  /**
   * The file's text after the change.
   *
   * @example `"---\nstatus: stable\n---\n"`
   */
  text: string;
};

/** A line of a diff: kept, removed, or added. */
type DiffLine = {
  /**
   * The line's text, without its line break.
   *
   * @example `okf_version: "0.2"`
   */
  content: string;

  /**
   * Whether it's in both texts, only the old one, or only the new one.
   *
   * @example "-"
   */
  mark: "-" | " " | "+";
};

/** The line every `--dry-run` ends on, whatever it would have done. */
export const DRY_RUN_NOTE = "Dry run: nothing was written.";

/** How many header lines `formatDiff` writes before the first hunk. */
const HEADER_LINES = 2;

/**
 * Print the changes between two texts as a unified diff with no context
 * lines, under `--- a/<path>` and `+++ b/<path>` headers, or `--- /dev/null`
 * for a new file.
 */
export function formatDiff(params: {
  /** The text after the change. @example `"okf_version: \"0.3\"\n"` */
  after: string;

  /** The text before the change. @example `"okf_version: \"0.2\"\n"` */
  before: string;

  /**
   * The file's path from the repo root, for the diff's headers.
   *
   * @example "docs/decisions/index.md"
   */
  filePath: string;

  /** Whether the file is new, so it has no old side. @example false */
  isNew?: boolean;
}): string {
  const { after, before, filePath, isNew = false } = params;
  const lines = diffLines({ after: toLines(after), before: toLines(before) });
  const output = [
    isNew ? "--- /dev/null" : `--- a/${filePath}`,
    `+++ b/${filePath}`,
  ];
  let oldLine = 1;
  let newLine = 1;

  for (let index = 0; index < lines.length;) {
    const line = lines[index];

    if (line?.mark === " ") {
      oldLine += 1;
      newLine += 1;
      index += 1;
      continue;
    }

    let end = index;

    while (end < lines.length && lines[end]?.mark !== " ") {
      end += 1;
    }

    const hunk = lines.slice(index, end);
    const removed = hunk.filter((entry) => entry.mark === "-").length;
    const added = hunk.length - removed;

    output.push(
      `@@ -${formatRange({ count: removed, start: oldLine })} +${formatRange({ count: added, start: newLine })} @@`,
      ...hunk
        .filter((entry) => entry.mark === "-")
        .map((entry) => `-${entry.content}`),
      ...hunk
        .filter((entry) => entry.mark === "+")
        .map((entry) => `+${entry.content}`)
    );
    oldLine += removed;
    newLine += added;
    index = end;
  }

  return output.join("\n");
}

/**
 * Print each file a dry run would write as a diff, one message per file,
 * so every line takes the output's prefix.
 *
 * - A line can quote anything a file holds, escape sequences included, so
 *   each is made safe as one terminal line.
 *
 * - A change the hunks can't show, to line breaks alone, is said in words.
 */
export function printPreviews(params: {
  /** The files, in the order a real run writes them. @example [] */
  files: readonly PreviewedFile[];

  /**
   * Where the diffs go: stdout, or stderr beside a JSON report.
   *
   * @example `output.info`
   */
  say: Output["info"];
}): void {
  const { files, say } = params;

  for (const { filePath, isNew = false, originalText, text } of files) {
    const diff = formatDiff({
      after: text,
      before: originalText,
      filePath,
      isNew,
    }).split("\n");

    if (diff.length === HEADER_LINES) {
      diff.push(
        text === originalText ? "(no change)" : "(only line breaks change)"
      );
    }

    say(diff.map((line) => toTerminalLine(line)).join("\n"));
  }
}

/**
 * Diff two lists of lines: kept lines in step, and each run of changes ending
 * at the nearest line the two share again.
 *
 * - The edits replace lines in place and insert a few, so the nearest shared
 *   line is the right one; it isn't a minimal diff in general.
 *
 * - Within a run of changes, every removed line comes before every added one.
 */
function diffLines(params: {
  /** The lines after the change. @example ["okf_version: \"0.3\""] */
  after: readonly string[];

  /** The lines before the change. @example ["okf_version: \"0.2\""] */
  before: readonly string[];
}): DiffLine[] {
  const { after, before } = params;
  const lines: DiffLine[] = [];
  let left = 0;
  let right = 0;

  for (
    let kept = before[left];
    left < before.length || right < after.length;
    kept = before[left]
  ) {
    if (kept !== undefined && kept === after[right]) {
      lines.push({ content: kept, mark: " " });
      left += 1;
      right += 1;
      continue;
    }

    const next = findSharedLine({ after, before, left, right });

    lines.push(
      ...before
        .slice(left, next.left)
        .map((content): DiffLine => ({ content, mark: "-" })),
      ...after
        .slice(right, next.right)
        .map((content): DiffLine => ({ content, mark: "+" }))
    );
    left = next.left;
    right = next.right;
  }

  return lines;
}

/**
 * Find the nearest pair of positions, from `left` and `right` on, where the
 * two lists hold the same line, or their ends when there's none.
 */
function findSharedLine(params: {
  /** The lines after the change. @example ["a", "b"] */
  after: readonly string[];

  /** The lines before the change. @example ["a", "c"] */
  before: readonly string[];

  /** Where to start looking in `before`. @example 1 */
  left: number;

  /** Where to start looking in `after`. @example 1 */
  right: number;
}): {
  /** The shared line's position in `before`. @example 3 */
  left: number;

  /** The shared line's position in `after`. @example 4 */
  right: number;
} {
  const { after, before, left, right } = params;
  let best = { left: before.length, right: after.length };

  for (const [offset, line] of before.slice(left).entries()) {
    const match = after.indexOf(line, right);
    const candidate = { left: left + offset, right: match };

    if (
      match !== -1 &&
      candidate.left + candidate.right < best.left + best.right
    ) {
      best = candidate;
    }
  }

  return best;
}

/** Write a hunk range: its start line, and its line count unless it's one. */
function formatRange(params: {
  /** How many lines the range holds. @example 2 */
  count: number;

  /** The range's first line, counting from 1. @example 5 */
  start: number;
}): string {
  const { count, start } = params;

  if (count === 0) {
    return `${start - 1},0`;
  }

  return count === 1 ? `${start}` : `${start},${count}`;
}

/** Split a text into lines for a diff, dropping each line break. */
function toLines(text: string): string[] {
  return text === "" ? [] : text.replace(/\r?\n$/u, "").split(/\r?\n/u);
}
