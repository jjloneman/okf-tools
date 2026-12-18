/*
 * The block of agent instructions `okf init` keeps in a repo's instruction
 * files, and the pure logic that finds and rewrites it.
 *
 * - The block sits between two marker lines, and only the text between them
 *   is ever rewritten; everything else in the file is kept as written.
 *
 * - A marker is a whole line, with no indent, so a marker quoted in an
 *   indented code block is never taken for one.
 */

import { isSameButWhitespace } from "./whitespace.ts";

/** Where a file's block is, or why the file has none that can be rewritten. */
export type BlockSearch =
  | {
      /**
       * The file has neither marker.
       *
       * @example "absent"
       */
      kind: "absent";
    }
  | {
      /**
       * The markers can't bound one block.
       *
       * @example "malformed"
       */
      kind: "malformed";

      /**
       * Why, naming the markers by name, without the file's name.
       *
       * @example "has an okf:start marker but no okf:end"
       */
      problem: string;
    }
  | {
      /**
       * The offset just past the end marker's line, its line break included
       * when it has one.
       *
       * @example 812
       */
      end: number;

      /**
       * Both markers, once each, the start first.
       *
       * @example "found"
       */
      kind: "found";

      /**
       * The offset where the start marker's line begins.
       *
       * @example 120
       */
      start: number;
    };

/** A file's text with the block written in, or why it can't be. */
export type BlockUpdate =
  | {
      /**
       * Whether the block could be written; `false` here.
       *
       * @example false
       */
      isOk: false;

      /**
       * Why not, without the file's name.
       *
       * @example "has 2 okf:start markers"
       */
      problem: string;
    }
  | {
      /**
       * Whether the block could be written; `true` here.
       *
       * @example true
       */
      isOk: true;

      /**
       * The file's text with the current block in it, the same as the input
       * when it was already up to date.
       *
       * @example `"# Agents\n\n<!-- okf:start -->\n…\n<!-- okf:end -->\n"`
       */
      text: string;
    };

/** The line that opens the block. */
export const BLOCK_START = "<!-- okf:start -->";

/** The line that closes the block. */
export const BLOCK_END = "<!-- okf:end -->";

/** What opens a marker in a shell-style comment, such as `# okf:start`. */
const HASH_COMMENT_START = "#";

/** What closes a marker in an HTML comment, such as `<!-- okf:start -->`. */
const HTML_COMMENT_END = "-->";

/** What opens a marker in an HTML comment, such as `<!-- okf:start -->`. */
const HTML_COMMENT_START = "<!--";

/**
 * The lines between the markers, with `\n` line breaks.
 *
 * - It's short, since agents load the file that holds it on every task: the
 *   rules that must reach an agent that never runs `okf guide`, and a pointer
 *   to the guide for the rest. A test caps its size.
 *
 * - The README's Agents section quotes it, with a test keeping the two the
 *   same.
 *
 * - It's wrapped at 80 columns, where Prettier leaves it as it is.
 */
export const AGENT_BLOCK: string = [
  "<!-- Written by `okf init` from @jjloneman/okf-tools. Run it again to refresh",
  "this block, and keep the repo's own rules outside it. -->",
  "",
  "## OKF records",
  "",
  "The Markdown files in the folders that `bundles` lists in the okf config,",
  "`okf.config.json` or the `okf` key of `package.json`, are Open Knowledge Format",
  "records, whose sign-offs okf-tools tracks.",
  "",
  "- **Run `okf guide` before you add, edit, move or verify a record**, through the",
  "  repo's package manager, such as `pnpm exec okf guide`. It prints the full",
  "  rules for the installed version, such as which edits need no re-stamp.",
  "- **Start a record with `okf new`**, and re-stamp one you edit, its frontmatter",
  "  included, with `okf touch`. Never type `generated` by hand.",
  "- **When only a file a record cites changed, don't re-stamp it.** If the record",
  "  still holds, tell the person it needs signing off again.",
  "- **Never add or change a `verified` entry yourself.** Run `okf verify --yes`",
  "  only when the person asks, naming the records they approved, and never as a",
  "  side effect of an edit.",
  "- **Run `okf check` after editing records**, and fix the errors it reports in",
  "  them before you hand back.",
  "- **This repo's own rules on a record's `status` and `tags` win** over the",
  "  guide's.",
].join("\n");

/** The whole block, markers included, with `\n` line breaks. */
const FULL_BLOCK = `${BLOCK_START}\n${AGENT_BLOCK}\n\n${BLOCK_END}`;

/**
 * Find the block in a file's text.
 *
 * - Each marker must appear once, the start before the end; anything else is
 *   malformed, so a hand edit is never guessed at.
 */
export function findBlock(text: string): BlockSearch {
  return findMarkedBlock({
    endMarker: BLOCK_END,
    startMarker: BLOCK_START,
    text,
  });
}

/**
 * Find the text between two marker lines, such as `okf init`'s block or the
 * tag index `okf index` keeps.
 *
 * - Each marker must appear once, the start before the end; anything else is
 *   malformed, so a hand edit is never guessed at.
 *
 * - A problem names a marker by its text inside the comment, such as
 *   `okf:start`.
 */
export function findMarkedBlock(params: {
  /**
   * The line that closes the block.
   *
   * @example `"<!-- okf:end -->"`
   */
  endMarker: string;

  /**
   * The line that opens the block.
   *
   * @example `"<!-- okf:start -->"`
   */
  startMarker: string;

  /**
   * The file's text.
   *
   * @example `"# Agents\n\n<!-- okf:start -->\n…"`
   */
  text: string;
}): BlockSearch {
  const { endMarker, startMarker, text } = params;
  const starts = findMarkerLines({ marker: startMarker, text });
  const ends = findMarkerLines({ marker: endMarker, text });
  const startName = nameMarker(startMarker);
  const endName = nameMarker(endMarker);
  const [start] = starts;
  const [end] = ends;

  if (start === undefined && end === undefined) {
    return { kind: "absent" };
  }

  if (starts.length > 1) {
    return {
      kind: "malformed",
      problem: `has ${starts.length} ${startName} markers`,
    };
  }

  if (ends.length > 1) {
    return {
      kind: "malformed",
      problem: `has ${ends.length} ${endName} markers`,
    };
  }

  if (start === undefined) {
    return {
      kind: "malformed",
      problem: `has ${withArticle(endName)} marker but no ${startName}`,
    };
  }

  if (end === undefined) {
    return {
      kind: "malformed",
      problem: `has ${withArticle(startName)} marker but no ${endName}`,
    };
  }

  if (end.start < start.start) {
    return {
      kind: "malformed",
      problem: `has its ${endName} marker before ${startName}`,
    };
  }

  return { end: end.end, kind: "found", start: start.start };
}

/**
 * Write the agent block into a file's text, as `writeMarkedBlock` does.
 *
 * - A block that differs only in whitespace is kept as it is, so a repo whose
 *   formatter rewraps it never has the two undo each other.
 */
export function writeBlock(text: string): BlockUpdate {
  const search = findBlock(text);

  if (
    search.kind === "found" &&
    isSameButWhitespace({
      left: text.slice(search.start, search.end),
      right: FULL_BLOCK,
    })
  ) {
    return { isOk: true, text };
  }

  return writeMarkedBlock({
    block: FULL_BLOCK,
    endMarker: BLOCK_END,
    startMarker: BLOCK_START,
    text,
  });
}

/**
 * Write a block between two marker lines into a file's text, such as
 * `okf init`'s agent block or its `.gitattributes` lines.
 *
 * - An existing block is replaced in place; a file with none gets it at the
 *   end, after a blank line; an empty file gets the block alone.
 *
 * - The block takes the file's line breaks: CRLF when its first line break
 *   is one, else LF.
 */
export function writeMarkedBlock(params: {
  /**
   * The whole block, markers included, with `\n` line breaks.
   *
   * @example `"# okf:start\ndocs/a.md merge=okf\n# okf:end"`
   */
  block: string;

  /**
   * The line that closes the block.
   *
   * @example `"# okf:end"`
   */
  endMarker: string;

  /**
   * The line that opens the block.
   *
   * @example `"# okf:start"`
   */
  startMarker: string;

  /**
   * The file's text.
   *
   * @example `"*.png binary\n"`
   */
  text: string;
}): BlockUpdate {
  const { endMarker, startMarker, text } = params;
  const search = findMarkedBlock({ endMarker, startMarker, text });

  if (search.kind === "malformed") {
    return { isOk: false, problem: search.problem };
  }

  const lineBreak = /^[^\n]*\r\n/u.test(text) ? "\r\n" : "\n";
  const block = params.block.replaceAll("\n", lineBreak);

  if (search.kind === "found") {
    const before = text.slice(0, search.start);
    const after = text.slice(search.end);
    const hasLineBreak = /\r?\n$/u.test(text.slice(search.start, search.end));

    return {
      isOk: true,
      text: `${before}${block}${hasLineBreak ? lineBreak : ""}${after}`,
    };
  }

  // `trim` drops a byte order mark too, so keep one the file had.
  if (text.trim() === "") {
    const mark = text.startsWith("\uFEFF") ? "\uFEFF" : "";

    return { isOk: true, text: `${mark}${block}${lineBreak}` };
  }

  const separator = /\r?\n$/u.test(text)
    ? lineBreak
    : `${lineBreak}${lineBreak}`;

  return {
    isOk: true,
    text: `${text}${/(?:\r?\n){2}$/u.test(text) ? "" : separator}${block}${lineBreak}`,
  };
}

/**
 * Find every line that is exactly a marker, allowing trailing whitespace and
 * a CR before its line break.
 *
 * @returns each line's start offset, and the offset past its line break.
 */
function findMarkerLines(params: {
  /**
   * The marker the line must hold.
   *
   * @example `"<!-- okf:start -->"`
   */
  marker: string;

  /**
   * The file's text.
   *
   * @example `"<!-- okf:start -->\n…"`
   */
  text: string;
}): {
  /** The offset past the line's break, or the text's end. @example 19 */
  end: number;

  /** The offset of the line's first character. @example 0 */
  start: number;
}[] {
  const { marker, text } = params;
  const lines: {
    /** The offset past the line's break, or the text's end. @example 19 */
    end: number;

    /** The offset of the line's first character. @example 0 */
    start: number;
  }[] = [];
  let start = 0;

  while (start <= text.length) {
    const lineBreak = text.indexOf("\n", start);
    const end = lineBreak === -1 ? text.length : lineBreak + 1;

    // A byte order mark belongs to the file, not to its first line.
    const lineStart = start === 0 && text.startsWith("\uFEFF") ? 1 : start;

    if (text.slice(lineStart, end).trimEnd() === marker) {
      lines.push({ end, start: lineStart });
    }

    if (lineBreak === -1) {
      break;
    }

    start = end;
  }

  return lines;
}

/**
 * Name a marker by the text inside its comment: `okf:start` for
 * `<!-- okf:start -->` or `# okf:start`.
 *
 * - It slices the comment's ends off rather than matching them with a
 *   regex, which CodeQL's `js/bad-tag-filter` takes for an HTML filter.
 *
 * - Every marker is a constant that is either a whole HTML comment or opens
 *   with `#`, so one that opens with `<!--` always ends with `-->`.
 */
function nameMarker(marker: string): string {
  const inside = marker.startsWith(HTML_COMMENT_START)
    ? marker.slice(HTML_COMMENT_START.length, -HTML_COMMENT_END.length)
    : marker.slice(HASH_COMMENT_START.length);

  return inside.trim();
}

/** Put "a" or "an" before a marker's name, by the sound of its first letter. */
function withArticle(name: string): string {
  return `${/^[aeiou]/iu.test(name) ? "an" : "a"} ${name}`;
}
