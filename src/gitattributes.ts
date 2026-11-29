/*
 * The lines `okf init` keeps in a repo's `.gitattributes`, which have git
 * merge each bundle's records with `okf merge-driver`, and the pure logic
 * that plans them.
 *
 * - They sit between two marker comments, as the agent block does (see
 *   `agent-block.ts`), so the repo's own attributes are never rewritten.
 *
 * - A pattern names every Markdown file under a bundle, at any depth, its
 *   `index.md` included, which the driver merges as git would, since it has
 *   no stamps.
 */
import type { BlockUpdate } from "./agent-block.ts";

import { findMarkedBlock, writeMarkedBlock } from "./agent-block.ts";

/** Why a repo's `.gitattributes` doesn't hold the current okf lines. */
export type GitattributesProblem =
  | {
      /**
       * `okf init` can't write the lines; `problem` says why.
       *
       * @example "refused"
       */
      kind: "refused";

      /**
       * Why, after the file's name, with no closing period.
       *
       * @example "has an okf:end marker but no okf:start; fix the markers by hand"
       */
      problem: string;
    }
  | {
      /**
       * The file's okf lines differ from the current ones.
       *
       * @example "stale"
       */
      kind: "stale";
    }
  | {
      /**
       * The file has no okf lines yet.
       *
       * @example "absent"
       */
      kind: "absent";
    };

/** How a repo's `.gitattributes` stands against the lines `okf init` keeps. */
export type GitattributesState =
  | {
      /**
       * The file has the current lines.
       *
       * @example "current"
       */
      kind: "current";
    }
  | GitattributesProblem;

/** The file `okf init` writes the lines to, from the repo root. */
export const GITATTRIBUTES_PATH = ".gitattributes";

/** The line that opens the okf lines. */
export const GITATTRIBUTES_START = "# okf:start";

/** The line that closes the okf lines. */
export const GITATTRIBUTES_END = "# okf:end";

/** The attribute that names `okf merge-driver`, as `merge.okf` configures. */
const MERGE_ATTRIBUTE = "merge=okf";

/** The comment that opens the lines, saying who wrote them. */
const INTRO =
  "# Written by `okf init` from @jjloneman/okf-tools, so git merges the records with `okf merge-driver`. Run it again to refresh these lines.";

/** The characters a pattern must quote, or git splits or misreads it. */
const NEEDS_QUOTES = /[\s"\\\p{Cc}]/u;

/** The escapes git's C-style quoting reads, for the characters it names. */
const QUOTED_ESCAPES: Readonly<Record<string, string>> = {
  "\t": String.raw`\t`,
  "\n": String.raw`\n`,
  '"': String.raw`\"`,
  "\\": String.raw`\\`,
};

/**
 * Judge a repo's `.gitattributes` against the lines for its bundles.
 *
 * @returns the file's state; a missing file reads as `absent`.
 */
export function judgeGitattributes(params: {
  /**
   * The bundles' folders, from the repo root, with `/` separators.
   *
   * @example `["docs/decisions"]`
   */
  bundleDirs: readonly string[];

  /**
   * The file's text, or `undefined` when it doesn't exist.
   *
   * @example `"*.png binary\n"`
   */
  text: string | undefined;
}): GitattributesState {
  const { bundleDirs, text } = params;
  const update = writeGitattributes({ bundleDirs, text: text ?? "" });

  if (!update.isOk) {
    return { kind: "refused", problem: update.problem };
  }

  if (
    text === undefined ||
    findMarkedBlock({
      endMarker: GITATTRIBUTES_END,
      startMarker: GITATTRIBUTES_START,
      text,
    }).kind === "absent"
  ) {
    return { kind: "absent" };
  }

  return update.text === text ? { kind: "current" } : { kind: "stale" };
}

/**
 * Write the current okf lines for the bundles into a `.gitattributes`.
 *
 * - The lines are rewritten in place, or added at the end, so they come
 *   after, and win over, the repo's own lines for other patterns.
 *
 * - A line outside them that sets `merge` for one of their patterns, or for
 *   `<bundle>/*.md`, to anything but `merge=okf` is refused rather than
 *   overridden, since someone chose it.
 */
export function writeGitattributes(params: {
  /**
   * The bundles' folders, from the repo root, with `/` separators.
   *
   * @example `["docs/decisions"]`
   */
  bundleDirs: readonly string[];

  /**
   * The file's text, empty when it doesn't exist.
   *
   * @example `"*.png binary\n"`
   */
  text: string;
}): BlockUpdate {
  const { bundleDirs, text } = params;
  const dirs = [...new Set(bundleDirs.map(normalizeDir))].sort();
  const search = findMarkedBlock({
    endMarker: GITATTRIBUTES_END,
    startMarker: GITATTRIBUTES_START,
    text,
  });

  if (search.kind === "malformed") {
    return {
      isOk: false,
      problem: `${search.problem}; fix the markers by hand`,
    };
  }

  const patterns = dirs.map(toPattern);
  const watched = new Set([...patterns, ...dirs.map(toLegacyPattern)]);
  const skipped =
    search.kind === "found"
      ? { end: search.end, start: search.start }
      : { end: 0, start: 0 };
  const clash = findMergeLine({ skipped, text, watched });

  if (clash !== undefined) {
    return {
      isOk: false,
      problem: `sets merge for ${clash.pattern} on line ${clash.lineNumber}, outside the okf lines; take that line out, so git merges the records with okf merge-driver`,
    };
  }

  const lines = patterns.map(
    (pattern) => `${quote(pattern)} ${MERGE_ATTRIBUTE}`
  );

  return writeMarkedBlock({
    block: [GITATTRIBUTES_START, INTRO, ...lines, GITATTRIBUTES_END].join("\n"),
    endMarker: GITATTRIBUTES_END,
    startMarker: GITATTRIBUTES_START,
    text,
  });
}

/**
 * Escape a folder for a pattern, so git matches it as written: a wildcard,
 * a backslash, and a leading `!`, which git reads as negation.
 */
function escapeDir(dir: string): string {
  return dir.replaceAll(/[*?[\\]/gu, String.raw`\$&`).replace(/^!/u, "\\!");
}

/**
 * Find the end of a quoted pattern: the offset just past its closing quote,
 * skipping a quote a backslash escapes.
 *
 * - An unclosed quote runs to the line's end, as if closed there.
 */
function findClosingQuote(text: string): number {
  for (let index = 1; index < text.length; index += 1) {
    if (text[index] === "\\") {
      index += 1;
    } else if (text[index] === '"') {
      return index + 1;
    }
  }

  return text.length + 1;
}

/**
 * Find a line outside the okf lines that sets `merge` for a watched
 * pattern to anything but `merge=okf`.
 *
 * @returns the pattern and its 1-based line number, or `undefined`.
 */
function findMergeLine(params: {
  /**
   * The okf lines' span, which isn't searched; empty when there are none.
   *
   * @example `{ end: 120, start: 40 }`
   */
  skipped: {
    /** The offset just past the span. @example 120 */
    end: number;

    /** The offset where the span begins. @example 40 */
    start: number;
  };

  /**
   * The file's text.
   *
   * @example `"docs/decisions/*.md merge=union\n"`
   */
  text: string;

  /**
   * The patterns to look for, unquoted, with no leading `/`.
   *
   * @example `new Set(["docs/decisions/**\/*.md"])`
   */
  watched: ReadonlySet<string>;
}):
  | {
      /** The line's number, from 1. @example 3 */
      lineNumber: number;

      /** The pattern it sets `merge` for. @example "docs/decisions/*.md" */
      pattern: string;
    }
  | undefined {
  const { skipped, text, watched } = params;
  let offset = 0;

  for (const [index, line] of text.split("\n").entries()) {
    const start = offset;

    offset += line.length + 1;

    if (start >= skipped.start && start < skipped.end) {
      continue;
    }

    const parsed = parseLine(line);
    const isClash =
      parsed !== undefined &&
      watched.has(parsed.pattern.replace(/^\//u, "")) &&
      parsed.attributes.some(
        (attribute) =>
          /^[-!]?merge(?:=|$)/u.test(attribute) && attribute !== MERGE_ATTRIBUTE
      );

    if (isClash) {
      return { lineNumber: index + 1, pattern: parsed.pattern };
    }
  }

  return undefined;
}

/** Spell a bundle folder one way: no `./` or trailing `/`, `.` for the root. */
function normalizeDir(dir: string): string {
  const parts = dir.split("/").filter((part) => part !== "" && part !== ".");

  return parts.length === 0 ? "." : parts.join("/");
}

/**
 * Read a `.gitattributes` line's pattern and attributes.
 *
 * - A pattern in double quotes is unquoted, as git reads it; a blank line or
 *   a comment has none.
 *
 * @returns the pattern and attributes, or `undefined` for a line with none.
 */
function parseLine(line: string):
  | {
      /** The line's attributes. @example `["merge=union"]` */
      attributes: string[];

      /** Its pattern, unquoted. @example "docs/decisions/*.md" */
      pattern: string;
    }
  | undefined {
  const trimmed = line.trim();

  if (trimmed === "" || trimmed.startsWith("#")) {
    return undefined;
  }

  const isQuoted = trimmed.startsWith('"');
  const end = isQuoted ? findClosingQuote(trimmed) : trimmed.search(/\s|$/u);
  const pattern = isQuoted
    ? trimmed
        .slice(1, end - 1)
        .replaceAll(/\\(?<character>.)/gu, "$<character>")
    : trimmed.slice(0, end);
  const rest = trimmed.slice(end);

  return { attributes: rest.trim().split(/\s+/u), pattern };
}

/**
 * Quote a pattern git would split at a space, read as a comment, or unquote,
 * in the C style git reads: `\\`, `\"`, `\t` and `\n`, and an octal escape
 * for any other control character.
 */
function quote(pattern: string): string {
  if (!NEEDS_QUOTES.test(pattern) && !pattern.startsWith("#")) {
    return pattern;
  }

  const escaped = pattern.replaceAll(
    /[\p{Cc}"\\]/gu,
    (character) =>
      QUOTED_ESCAPES[character] ??
      `\\${character.charCodeAt(0).toString(8).padStart(3, "0")}`
  );

  return `"${escaped}"`;
}

/** The pattern the README named before `okf init` wrote these lines. */
function toLegacyPattern(dir: string): string {
  return dir === "." ? "*.md" : `${escapeDir(dir)}/*.md`;
}

/** The pattern for every Markdown file in a bundle, at any depth. */
function toPattern(dir: string): string {
  return dir === "." ? "*.md" : `${escapeDir(dir)}/**/*.md`;
}
