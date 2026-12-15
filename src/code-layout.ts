/*
 * Whether two versions of a JavaScript or TypeScript module differ only in
 * layout, so a formatter's change to a cited module doesn't make `T007`
 * warn.
 *
 * - Layout is the whitespace between tokens: indentation, spaces, blank
 *   lines and trailing whitespace.
 *
 * - A comment is compared by its words, so one wrapped onto more lines is
 *   layout: its whitespace and line breaks drop out, and so do the `*` that
 *   opens each line of a block comment and the `//` of each line after the
 *   first in a run of line comments. Two keep their line breaks: a comment
 *   a tool may read as a directive, since a wrap can change what it applies
 *   to, and the code in a comment's code block.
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

/** A line terminator, as ECMAScript defines them, `\r\n` as one. */
const LINE_TERMINATOR = /\r\n|[\n\r\u2028\u2029]/u;

/** What closes a block comment. */
const BLOCK_CLOSER = "*/";

/** What opens each line of a block comment but the first, as a frame. */
const BLOCK_FRAME = "*";

/** What a block comment's token starts with. */
const BLOCK_COMMENT_START = "MultiLineComment ";

/**
 * What the comment that stands for a module's imports reads as, whose line
 * the code after them starts on: `IMPORTS_STAND_IN` in `import-split.ts`.
 */
const IMPORTS_COMMENT = `${BLOCK_COMMENT_START}/*\u0000*/`;

/** What a line comment's token starts with. */
const LINE_COMMENT_START = "SingleLineComment ";

/** The slashes that open a line comment, and the space after them. */
const LINE_COMMENT_OPENER = /^\/+\s*/u;

/**
 * A line that opens a code block in a comment, maybe the comment's first or
 * a list item's, never one with a code span in three backticks.
 */
const CODE_FENCE =
  /^(?:\/[*/]+\s)?(?:(?:[-*+]|\d+[.)])\s)*(?<fence>`{3,})[^`]*$/u;

/** A line that may close a code block in a comment: backticks alone. */
const CODE_FENCE_CLOSER = /^`+$/u;

/**
 * An `@example` whose value is a code block of one line, which reads as the
 * same line in a code span, since a long one is wrapped that way.
 */
const FENCED_EXAMPLE =
  /^(?<tag>(?:\/\*\* )?@example)\n```ts\n(?<code>.+)\n```$/gmu;

/**
 * A directive a tool reads from its line anywhere in a comment, a doc
 * comment included: TypeScript's, its JSX pragmas, and a test runner's
 * environment, as in `@vitest-environment jsdom`.
 */
const LINE_DIRECTIVE =
  /@(?:jsx\w*|ts-(?:check|expect-error|ignore|nocheck)|[a-z]+-environment)\b/u;

/**
 * How a comment a tool may read as a directive starts, by its words, so a
 * wrap that makes the tool miss it reads the same here and still counts.
 *
 * - `///`, then an XML tag, as in `/// <reference types="node" />`.
 *
 * - `#` or `@` outside a doc comment, as in `#region`, `#__PURE__`,
 *   `# sourceMappingURL=` and `@vite-ignore`.
 *
 * - A tool's word, as in `eslint-disable-next-line`, `prettier-ignore`,
 *   `v8 ignore next`, `webpackChunkName:`, `$FlowFixMe` and `NOSONAR`.
 *
 * - ESLint's and JSHint's block comments, as in `global a`.
 */
const DIRECTIVE_STARTS: readonly RegExp[] = [
  /^\/\/\/\s*</u,
  /^\/[*/]\s*[#@]\s*[_a-z]/u,
  /^\/(?:\*\*?|\/)\s*[\w-]+-(?:disable|enable|env|ignore)\b/u,
  /^\/(?:\*\*?|\/)\s*(?:c8|istanbul|node:coverage|v8)\s/u,
  /^\/(?:\*\*?|\/)\s*(?:c[Ss]pell|jshint|jslint|spell-checker|tslint)\s*:/u,
  /^\/(?:\*\*?|\/)\s*(?:\$Flow|NOSONAR|Stryker\s|noinspection\s|nosemgrep)/u,
  /^\/(?:\*\*?|\/)\s*webpack\w*\s*:/u,
  /^\/\*\s*(?:eslint|exported|globals?|jshint|jslint)\s/u,
];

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
 * comment by its words, with a run of line comments as one, and each run of
 * line breaks as one `LINE_BREAK`, none at the start or the end, or say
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

    if (token.type === "MultiLineComment") {
      tokens.push(`${BLOCK_COMMENT_START}${readBlockComment(token.value)}`);
      hasBreak = LINE_TERMINATOR.test(token.value);

      continue;
    }

    if (token.type === "SingleLineComment") {
      const words = token.value.replaceAll(COMMENT_WHITESPACE, " ").trimEnd();

      tokens.push(`${LINE_COMMENT_START}${words}`);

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

  return joinLineComments(tokens);
}

/** Say whether a token is a `!`. @param token - The token. */
function isBang(token: Token): boolean {
  return token.type === "Punctuator" && token.value === "!";
}

/** Say whether a token is a comment. @param token - The token. */
function isComment(token: string): boolean {
  return (
    token.startsWith(BLOCK_COMMENT_START) ||
    token.startsWith(LINE_COMMENT_START)
  );
}

/**
 * Say whether a tool may read a comment as a directive.
 *
 * @param words - The comment's words, its opener included.
 */
function isDirective(words: string): boolean {
  return (
    LINE_DIRECTIVE.test(words) ||
    DIRECTIVE_STARTS.some((start) => start.test(words))
  );
}

/**
 * Say whether a token is a line comment that may be one line of a wrapped
 * one, so not a directive, which applies by its line.
 *
 * @param token - The token, as `<type> <value>`.
 */
function isJoinable(token: string): boolean {
  return (
    token.startsWith(LINE_COMMENT_START) &&
    !isDirective(token.slice(LINE_COMMENT_START.length))
  );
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

/**
 * Join each run of line comments into one, as a comment wrapped onto more
 * lines, by the words after each one's slashes.
 *
 * - One after code on its line isn't joined to the next line's, which may
 *   describe the code below.
 *
 * @param tokens - The module's tokens, each line comment as one.
 */
function joinLineComments(tokens: readonly string[]): string[] {
  const joined: string[] = [];
  let isAfterCode = false;
  let run: string[] = [];

  for (const token of tokens) {
    if (!isAfterCode && isJoinable(token)) {
      run.push(token);

      continue;
    }

    if (run.length > 0 && token === LINE_BREAK) {
      continue;
    }

    if (run.length > 0) {
      joined.push(...readRun(run), LINE_BREAK);
      run = [];
    }

    joined.push(token);

    if (token === LINE_BREAK || token === IMPORTS_COMMENT) {
      isAfterCode = false;
    } else if (!isComment(token)) {
      isAfterCode = true;
    }
  }

  return run.length > 0 ? [...joined, ...readRun(run)] : joined;
}

/**
 * Join the lines of a comment by one space, and those of a code block in it
 * by `LINE_BREAK`, since a line break there may be code's.
 *
 * - A block ends at a bare fence at least as long as the one that opened it,
 *   as in Markdown, so a block in four backticks may hold one in three.
 *
 * @param lines - The comment's lines, none of them blank.
 */
function joinWords(lines: readonly string[]): string {
  let opener = "";
  let words = "";

  const read = lines
    .join(LINE_BREAK)
    .replaceAll(FENCED_EXAMPLE, "$<tag> `$<code>`")
    .split(LINE_BREAK);

  for (const [index, line] of read.entries()) {
    const separator = opener === "" ? " " : LINE_BREAK;

    words += index === 0 ? line : `${separator}${line}`;

    if (opener === "") {
      opener = CODE_FENCE.exec(line)?.groups?.fence ?? "";
    } else if (line.length >= opener.length && CODE_FENCE_CLOSER.test(line)) {
      opener = "";
    }
  }

  return words;
}

/**
 * Read a block comment's words: its lines joined, without the `*` that
 * opens each one when all of them have it, or, for a directive, each line
 * as it stands apart from its whitespace.
 *
 * @param comment - The comment's text, its opener and closer included.
 */
function readBlockComment(comment: string): string {
  const body = comment.slice(0, -BLOCK_CLOSER.length);
  const closer = body.trimEnd() === body ? BLOCK_CLOSER : ` ${BLOCK_CLOSER}`;
  const lines = body
    .split(LINE_TERMINATOR)
    .map((line) => line.replaceAll(COMMENT_WHITESPACE, " ").trim());

  const isFramed = lines.every(
    (line, index) =>
      index === 0 ||
      line.startsWith(BLOCK_FRAME) ||
      (line === "" && index === lines.length - 1)
  );

  const words = joinWords(
    lines
      .map((line, index) =>
        isFramed && index > 0 ? line.slice(BLOCK_FRAME.length).trim() : line
      )
      .filter((line) => line !== "")
  );

  return `${isDirective(words) ? lines.join(LINE_BREAK) : words}${closer}`;
}

/**
 * Read a run of line comments as one token, or as they stand when joining
 * them makes what a tool may read as a directive.
 *
 * @param run - The tokens, one or more, with no line break between them.
 */
function readRun(run: readonly string[]): string[] {
  const lines = run
    .map((token) => token.slice(LINE_COMMENT_START.length))
    .map((line, index) =>
      index === 0 ? line : line.replace(LINE_COMMENT_OPENER, "")
    )
    .filter((line) => line !== "");

  const words = joinWords(lines);

  return isDirective(words)
    ? run.flatMap((token, index) =>
        index === 0 ? [token] : [LINE_BREAK, token]
      )
    : [`${LINE_COMMENT_START}${words}`];
}
