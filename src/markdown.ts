/*
 * Reading a record's Markdown body by position: its lines, where it starts,
 * and which of it is code, so a command that rewrites links or lines never
 * touches text quoted in code.
 *
 * - Masking keeps every offset, so a position found in the masked text is the
 *   same position in the original.
 * - A link's or path field's percent escapes decode here too, so the
 *   commands that resolve one read it as the same file; `okf review-comments`
 *   keeps its own, which refuses a bad escape in its marker's path.
 */
import { splitFrontmatter } from "./frontmatter/fence.ts";

/** A line of a body, apart from its line break. */
export type BodyLine = {
  /**
   * The line without its line break.
   *
   * @example "- [A](a.md) - The first."
   */
  content: string;

  /**
   * Its line break: `\n`, `\r\n`, or empty for a last line without one.
   *
   * @example `"\n"`
   */
  ending: string;
};

/** A line of a body, with the same line as its masked text holds it. */
export type MaskedLine = {
  /**
   * The line with its code blanked out, at the same offsets.
   *
   * @example "Records      keeps."
   */
  masked: string;
} & BodyLine;

/** A byte order mark, which belongs to the file and not its first line. */
const BYTE_ORDER_MARK = "﻿";

/** A code fence's opening line: three or more backticks or tildes. */
const FENCE_LINE = /^ {0,3}(?<fence>`{3,}|~{3,})/u;

/** A run of backticks, which opens or closes an inline code span. */
const BACKTICKS = /`+/gu;

/** A link target with a scheme, such as `https:` or `mailto:`. */
const SCHEME = /^[a-z][\d+.a-z-]*:/iu;

/**
 * The characters a path okf-tools writes can't hold as they are, outside
 * `<…>`: whitespace, which §6 says to percent-encode, `%`, `#` and `?`,
 * which a reader decodes or cuts at, `:`, which would read as a URL's
 * scheme in the first name (RFC 3986), and what ends a Markdown link target.
 */
const UNSAFE_BARE = /[\s"#%():<>?[\\\]`]/gu;

/**
 * The characters a link target can't hold as they are inside `<…>`, which
 * keeps the rest as written; `:` is one of them, as it is outside.
 */
const UNSAFE_ANGLED = /[\s#%:<>?]/gu;

/**
 * Decode a link's or path field's percent escapes, or keep it as written
 * when they're bad.
 */
export function decodePath(target: string): string {
  try {
    return decodeURIComponent(target);
  } catch {
    return target;
  }
}

/**
 * Percent-encode, as UTF-8 bytes, the characters a link target or path field
 * can't hold as they are, so `decodePath` reads the same path back (§6).
 */
export function encodePath(params: {
  /** Whether the target sits in `<…>`. @example false */
  isAngled?: boolean;

  /** The path to encode. @example "../a b.md" */
  value: string;
}): string {
  const { isAngled = false, value } = params;

  return value.replaceAll(isAngled ? UNSAFE_ANGLED : UNSAFE_BARE, (char) =>
    [...Buffer.from(char)]
      .map((byte) => `%${byte.toString(16).toUpperCase().padStart(2, "0")}`)
      .join("")
  );
}

/**
 * Find where the body starts: past the frontmatter's closing fence line, or
 * past a byte order mark, which belongs to the file and not its first line.
 */
export function findBodyStart(text: string): number {
  const block = splitFrontmatter(text);

  if (block === undefined) {
    return text.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK.length : 0;
  }

  const fenceEnd = text.indexOf("\n", block.end);

  return fenceEnd === -1 ? text.length : fenceEnd + 1;
}

/** Whether a link target opens with a scheme, such as `https:`. */
export function hasScheme(target: string): boolean {
  return SCHEME.test(target);
}

/**
 * Say of each line whether it's fenced code, its fence lines included, as
 * `maskFences` blanks it, a blank line inside a fence too.
 *
 * @example `listFencedLines(text)` // [false, true, true, true]
 */
export function listFencedLines(body: string): boolean[] {
  let fence: string | undefined;

  return splitLines(body).map((line) => {
    const fenceMark = FENCE_LINE.exec(line.content)?.groups?.fence;
    const isFenced = fence !== undefined || fenceMark !== undefined;

    fence = trackFence({ fence, fenceMark, line });

    return isFenced;
  });
}

/**
 * List the 0-based line each fenced code block opens on, as
 * `listFencedLines` reads the fences.
 *
 * @example `listFenceStarts(text)` // [0, 4]
 */
export function listFenceStarts(body: string): number[] {
  let fence: string | undefined;

  return splitLines(body).flatMap((line, index) => {
    const fenceMark = FENCE_LINE.exec(line.content)?.groups?.fence;
    const isStart = fence === undefined && fenceMark !== undefined;

    fence = trackFence({ fence, fenceMark, line });

    return isStart ? [index] : [];
  });
}

/**
 * Blank out fenced code and inline code spans, keeping every offset, so
 * nothing quoted in code is read as the body's own.
 *
 * - An inline span closes at the next run of as many backticks on the same
 *   line; one with no closing run is plain text, as CommonMark reads it.
 */
export function maskCode(body: string): string {
  return splitLines(maskFences(body))
    .map((line) => `${maskInlineCode(line.content)}${line.ending}`)
    .join("");
}

/**
 * Blank out the lines of fenced code, keeping every offset, so nothing
 * quoted in it is read as the body's own.
 */
export function maskFences(body: string): string {
  const fenced = listFencedLines(body);

  return splitLines(body)
    .map(
      (line, index) =>
        `${fenced[index] === true ? " ".repeat(line.content.length) : line.content}${line.ending}`
    )
    .join("");
}

/** Split text into lines, each with its own line break. */
export function splitLines(text: string): BodyLine[] {
  if (text === "") {
    return [];
  }

  return text.split(/(?<=\n)/u).map((line) => {
    const ending = /\r?\n$/u.exec(line)?.[0] ?? "";

    return { content: line.slice(0, line.length - ending.length), ending };
  });
}

/**
 * Split a body into lines, each with the same line of its masked text, read
 * by offset, so the mask must keep the body's length and line breaks, as
 * `maskCode` and `maskFences` do.
 */
export function splitMaskedLines(params: {
  /** The body as written. @example "Records `okf` keeps." */
  body: string;

  /**
   * The same body with its code blanked out.
   *
   * @example "Records      keeps."
   */
  masked: string;
}): MaskedLine[] {
  const { body, masked } = params;
  let offset = 0;

  return splitLines(body).map(({ content, ending }) => {
    const start = offset;

    offset += content.length + ending.length;

    return {
      content,
      ending,
      masked: masked.slice(start, start + content.length),
    };
  });
}

/** Split a path from its `#fragment` or `?query`, which resolve with it. */
export function splitSuffix(written: string): {
  /** The `#fragment` or `?query`, or `""` when there's none. @example "#top" */
  suffix: string;

  /** The path before it. @example "metrics/margin.md" */
  value: string;
} {
  const cut = written.search(/[#?]/u);

  return cut === -1
    ? { suffix: "", value: written }
    : { suffix: written.slice(cut), value: written.slice(0, cut) };
}

/** Blank out the inline code spans on one line, keeping every offset. */
function maskInlineCode(content: string): string {
  const runs = [...content.matchAll(BACKTICKS)];
  let masked = content;

  for (let open = 0; open < runs.length; open += 1) {
    const opening = runs[open];
    const closeAt = runs.findIndex(
      (run, index) => index > open && run[0].length === opening?.[0].length
    );
    const closing = runs[closeAt];

    if (opening !== undefined && closing !== undefined) {
      const end = closing.index + closing[0].length;

      masked = `${masked.slice(0, opening.index)}${" ".repeat(end - opening.index)}${masked.slice(end)}`;
      open = closeAt;
    }
  }

  return masked;
}

/**
 * Follow fenced code, so a line inside it is never read as the body's own.
 *
 * @returns the open fence after this line, or `undefined` once it closes.
 */
function trackFence(params: {
  /**
   * The fence still open before this line, or `undefined` outside one.
   *
   * @example "~~~"
   */
  fence: string | undefined;

  /** The fence this line opens, if it is one. @example "~~~" */
  fenceMark: string | undefined;

  /**
   * The line, split from its line break.
   *
   * @example `{ content: "~~~", ending: "" }`
   */
  line: BodyLine;
}): string | undefined {
  const { fence, fenceMark, line } = params;

  if (fence === undefined) {
    return fenceMark;
  }

  // A closing fence is the same character, at least as long, alone.
  const isClosing =
    fenceMark?.startsWith(fence.charAt(0)) === true &&
    fenceMark.length >= fence.length &&
    line.content.trim() === fenceMark;

  return isClosing ? undefined : fence;
}
