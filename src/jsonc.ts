/*
 * JSON with comments, as `okf.config.json` holds it: `//` and `/* … *\/`
 * comments and trailing commas, read by one tokenizer that `parseJsonc` and
 * `writeJsonMember` share, so the reader and the writer agree on every byte.
 *
 * - `parseJsonc` blanks each comment and trailing comma to spaces, keeping
 *   every offset, then calls `JSON.parse`, so duplicate keys, escapes and
 *   numbers read exactly as they do in `package.json`.
 *
 * - A leading byte order mark is accepted, as editors on Windows may write
 *   one, and is no part of the value.
 */

import type { Outcome } from "./outcome.ts";

import { describeError } from "./output.ts";

/** A run of the text that reads as one thing. */
export type JsoncToken = {
  /** The offset just past the token. @example 7 */
  end: number;

  /**
   * What the token is: a comment, white space, a string, one of `{}[]:,`, or
   * another value, such as a number, `true`, `false` or `null`.
   *
   * @example "string"
   */
  kind: "comment" | "punctuation" | "space" | "string" | "value";

  /** The offset of the token's first character. @example 2 */
  start: number;
};

/** The byte order mark an editor may write at the start of a file. */
const BYTE_ORDER_MARK = "\u{FEFF}";

/** The shortest block comment that ends, `/**\/`: its opener and closer. */
const BLOCK_COMMENT_MIN_LENGTH = 4;

/** The characters that each make a token of their own. */
const PUNCTUATION = new Set([",", ":", "[", "]", "{", "}"]);

/** The characters that end a value token, besides white space. */
const VALUE_END = /[\s"',/:[\]{}]/u;

/** Whether a token is a comment or white space, which carry no value. */
export function isTrivia(token: JsoncToken): boolean {
  return token.kind === "comment" || token.kind === "space";
}

/**
 * Read JSON with comments: comments and trailing commas are allowed, and a
 * leading byte order mark is skipped.
 *
 * @returns the value, or why the text isn't JSON with comments.
 */
export function parseJsonc(text: string): Outcome<unknown> {
  const body = text.startsWith(BYTE_ORDER_MARK) ? text.slice(1) : text;
  const tokens = tokenizeJsonc(body);
  const open = tokens.find((token) => {
    const slice = body.slice(token.start, token.end);

    return (
      token.kind === "comment" &&
      slice.startsWith("/*") &&
      (slice.length < BLOCK_COMMENT_MIN_LENGTH || !slice.endsWith("*/"))
    );
  });

  if (open !== undefined) {
    return {
      isOk: false,
      reason: `a comment at offset ${String(open.start)} never ends`,
    };
  }

  const trailing = new Set(findTrailingCommas({ text: body, tokens }));

  const plain = tokens
    .map((token, index) => {
      const slice = body.slice(token.start, token.end);

      // A space for each UTF-16 unit, so an emoji keeps its two offsets.
      return token.kind === "comment" || trailing.has(index)
        ? slice.replaceAll(/[^\n\r]/gu, (char) => " ".repeat(char.length))
        : slice;
    })
    .join("");

  try {
    return { isOk: true, value: JSON.parse(plain) as unknown };
  } catch (error) {
    return { isOk: false, reason: describeError(error) };
  }
}

/**
 * Split JSON with comments into tokens, which together cover the whole text.
 *
 * - It judges nothing: a string or a block comment that never ends runs to
 *   the end of the text, and `parseJsonc` refuses it.
 */
export function tokenizeJsonc(text: string): JsoncToken[] {
  const tokens: JsoncToken[] = [];
  let index = 0;

  while (index < text.length) {
    const start = index;
    const char = text.charAt(index);
    const pair = text.slice(index, index + 2);
    let kind: JsoncToken["kind"];

    if (/\s/u.test(char)) {
      kind = "space";
      index += text.slice(index).search(/\S|$/u);
    } else if (char === '"') {
      kind = "string";
      index = findStringEnd({ start: index, text });
    } else if (pair === "//") {
      kind = "comment";
      index += text.slice(index).search(/[\n\r]|$/u);
    } else if (pair === "/*") {
      kind = "comment";
      const close = text.indexOf("*/", index + 2);
      index = close === -1 ? text.length : close + 2;
    } else if (PUNCTUATION.has(char)) {
      kind = "punctuation";
      index += 1;
    } else {
      kind = "value";
      const length = text.slice(index + 1).search(VALUE_END);
      index = length === -1 ? text.length : index + 1 + length;
    }

    tokens.push({ end: index, kind, start });
  }

  return tokens;
}

/**
 * The offset just past the string literal that opens at `start`, or the
 * text's end when it never closes.
 */
function findStringEnd(params: {
  /** The index of the opening quote. @example 12 */
  start: number;

  /** The text. @example `{ "name": "a" }` */
  text: string;
}): number {
  const { start, text } = params;
  let index = start + 1;

  while (index < text.length && text.charAt(index) !== '"') {
    index += text.charAt(index) === "\\" ? 2 : 1;
  }

  return Math.min(index + 1, text.length);
}

/**
 * Find the comma tokens that end a value and that a `}` or `]` follows, past
 * any comments, so a comma with no value before it, as in `[,]`, stays and
 * `JSON.parse` refuses it.
 *
 * @returns their indexes in `tokens`.
 */
function findTrailingCommas(params: {
  /** The text the tokens cover. @example `[1, ]` */
  text: string;

  /** The text's tokens, from `tokenizeJsonc`. @example [] */
  tokens: readonly JsoncToken[];
}): number[] {
  const { text, tokens } = params;
  const meaningful = tokens
    .map((token, index) => ({ char: text.charAt(token.start), index, token }))
    .filter(({ token }) => !isTrivia(token));

  return meaningful.flatMap(({ char, index, token }, position) => {
    const before = meaningful[position - 1];
    const next = meaningful[position + 1];
    const isAfterValue =
      before !== undefined &&
      (before.token.kind !== "punctuation" ||
        before.char === "}" ||
        before.char === "]");

    return token.kind === "punctuation" &&
      char === "," &&
      isAfterValue &&
      next?.token.kind === "punctuation" &&
      (next.char === "}" || next.char === "]")
      ? [index]
      : [];
  });
}
