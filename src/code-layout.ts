/*
 * Whether two versions of a JavaScript or TypeScript module differ only in
 * layout, so a formatter's change to a cited module doesn't make `T007`
 * warn.
 *
 * - Layout is the whitespace between tokens: indentation, spaces, blank
 *   lines and trailing whitespace, and the whitespace inside a comment.
 *
 * - Whether a line break stands between two tokens still counts, since
 *   automatic semicolon insertion reads it: `return\nx` returns nothing.
 *   A block comment holding a line break counts as one, as ASI reads it.
 *
 * - Strings, template literal text and regexes are compared exactly, since
 *   their whitespace is part of what the code holds.
 *
 * - The tokens are read by js-tokens, which never fails, and reads
 *   JavaScript, not TypeScript: a version holding a token it couldn't
 *   close, or a regex it read where TypeScript may have a division, after a
 *   non-null `!` or a type's closing `}`, `>`, `>>` or `>>>`, is compared
 *   exactly.
 */

import jsTokens, { type Token } from "js-tokens";

/** What stands for a line break, or a run of them, between two tokens. */
const LINE_BREAK = "\n";

/** A run of whitespace in a comment, read as one space. */
const COMMENT_WHITESPACE = /\s+/gu;

/** A line terminator, as ECMAScript defines them. */
const LINE_TERMINATOR = /[\n\r\u2028\u2029]/u;

/**
 * The words after which a `!` is a logical not, never a non-null
 * assertion, since each one starts an expression or ends a statement.
 */
const EXPRESSION_KEYWORDS: ReadonlySet<string> = new Set([
  "await",
  "case",
  "delete",
  "do",
  "else",
  "in",
  "instanceof",
  "new",
  "of",
  "return",
  "throw",
  "typeof",
  "void",
  "yield",
]);

/**
 * The token types after which a `!` is TypeScript's non-null assertion,
 * not a logical not, so a `/` after it divides.
 */
const OPERAND_TYPES: ReadonlySet<Token["type"]> = new Set([
  "IdentifierName",
  "NoSubstitutionTemplate",
  "NumericLiteral",
  "PrivateIdentifier",
  "StringLiteral",
  "TemplateTail",
]);

/** The punctuators that close an operand, so a `!` after one asserts. */
const OPERAND_CLOSERS: ReadonlySet<string> = new Set([")", "]"]);

/**
 * The punctuators that can close a TypeScript type, as in `x as A<1> / n`,
 * `x as A<B<1>> / n` or `x satisfies {} / n`, where js-tokens reads the `/`
 * as a regex; it reads a nested generic's end as one `>>` or `>>>`.
 */
const TYPE_CLOSERS: ReadonlySet<string> = new Set(["}", ">", ">>", ">>>"]);

/** The punctuators before a property name, which may be a keyword. */
const PROPERTY_ACCESSORS: ReadonlySet<string> = new Set(["?.", "."]);

/**
 * Say whether two versions of a module differ only in layout, or are the
 * same text.
 *
 * @example `isLayoutOnlyChange({ after: "a( 1 );", before: "a(1);" })`
 */
export function isLayoutOnlyChange(params: {
  /** The later version. @example "a( 1 );" */
  after: string;

  /** The earlier version. @example "a(1);" */
  before: string;
}): boolean {
  const { after, before } = params;

  if (after === before) {
    return true;
  }

  const was = readLayoutTokens(before);
  const is = readLayoutTokens(after);

  if (was === undefined || is === undefined) {
    return false;
  }

  return (
    was.length === is.length && was.every((token, index) => token === is[index])
  );
}

/**
 * Read a module's tokens without their layout, each as `<type> <value>`, a
 * comment with each run of whitespace as one space, and each run of line
 * breaks as one `LINE_BREAK`, none at the start or the end, or say
 * `undefined` when the tokens can't be trusted.
 *
 * @param text - The module's text.
 * @example `readLayoutTokens("a(1);")`
 */
export function readLayoutTokens(text: string): string[] | undefined {
  const tokens: string[] = [];
  let beforeBangs: Token | undefined;
  let isBeforeBangsProperty = false;
  let hasBreak = false;
  let last: Token | undefined;

  for (const token of jsTokens(text)) {
    if ("closed" in token && !token.closed) {
      return undefined;
    }

    if (token.type === "WhiteSpace") {
      continue;
    }

    if (token.type === "LineTerminatorSequence") {
      hasBreak = true;

      continue;
    }

    if (
      token.type === "RegularExpressionLiteral" &&
      isMaybeDivision({ beforeBangs, isBeforeBangsProperty, last })
    ) {
      return undefined;
    }

    if (hasBreak && tokens.length > 0) {
      tokens.push(LINE_BREAK);
    }

    hasBreak = false;

    const isComment =
      token.type === "MultiLineComment" || token.type === "SingleLineComment";

    if (isComment) {
      const text = token.value.replaceAll(COMMENT_WHITESPACE, " ").trimEnd();

      tokens.push(`${token.type} ${text}`);

      hasBreak =
        token.type === "MultiLineComment" && LINE_TERMINATOR.test(token.value);

      continue;
    }

    tokens.push(`${token.type} ${token.value}`);

    if (!isBang(token)) {
      isBeforeBangsProperty =
        last?.type === "Punctuator" && PROPERTY_ACCESSORS.has(last.value);

      beforeBangs = token;
    }

    last = token;
  }

  return tokens;
}

/** Say whether a token is a `!`. @param token - The token. */
function isBang(token: Token): boolean {
  return token.type === "Punctuator" && token.value === "!";
}

/**
 * Say whether a regex js-tokens read after these code tokens may be a
 * TypeScript division: after a type's closing `}`, `>`, `>>` or `>>>`, or
 * after a run of `!` that follows an operand, TypeScript's non-null
 * assertion.
 */
function isMaybeDivision(params: {
  /**
   * The last code token that isn't a `!`, or `undefined` when none is.
   *
   * @example `{ type: "IdentifierName", value: "total" }`
   */
  beforeBangs: Token | undefined;

  /**
   * Whether `beforeBangs` follows a `.` or `?.`, so it's a property's name,
   * an operand even when it's a keyword such as `in`.
   *
   * @example false
   */
  isBeforeBangsProperty: boolean;

  /**
   * The last code token, or `undefined` when none is.
   *
   * @example `{ type: "Punctuator", value: "!" }`
   */
  last: Token | undefined;
}): boolean {
  const { beforeBangs, isBeforeBangsProperty, last } = params;

  if (last?.type !== "Punctuator") {
    return false;
  }

  if (TYPE_CLOSERS.has(last.value)) {
    return true;
  }

  if (last.value !== "!" || beforeBangs === undefined) {
    return false;
  }

  return beforeBangs.type === "Punctuator"
    ? OPERAND_CLOSERS.has(beforeBangs.value)
    : OPERAND_TYPES.has(beforeBangs.type) &&
        (isBeforeBangsProperty || !EXPRESSION_KEYWORDS.has(beforeBangs.value));
}
