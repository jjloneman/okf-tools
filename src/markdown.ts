/*
 * Reading a record's Markdown body by position: its lines, where it starts,
 * and each line beside its masked text, which `src/markdown-code.ts` blanks
 * the code out of, so a command that rewrites links or lines never touches
 * text quoted in code.
 *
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
