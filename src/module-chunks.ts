/*
 * A module's top-level declarations, each with the comments before it, read
 * from its tokens, so a split can be judged by where each one went.
 *
 * - A declaration starts at a line's start outside brackets, with `export`,
 *   `async`, `function`, `const`, `let`, `class`, `type`, `interface` or
 *   `enum`, after any comments, and ends at its first `;` outside brackets,
 *   or, for a function, class, interface or enum, at a `}` outside brackets
 *   that ends its line; anything else in the module fails it.
 *
 * - A `const` or `let` must declare one name, so each name is read.
 *
 * - With `isInertRequired`, each declaration must run no code as the module
 *   loads, by `load-effects.ts`, so loading the module runs nothing but its
 *   imports.
 *
 * - Only the module's first comment is left out, when it's a block comment
 *   with no pragma, and its imports follow it or the module has none and it
 *   isn't a doc comment, since a new module gets its own header.
 */

import { readLayoutTokens } from "./code-layout.ts";
import {
  IMPORTS_PLACEHOLDER,
  IMPORTS_STAND_IN,
  readBinding,
  SPECIFIER_PLACEHOLDER,
  splitImports,
} from "./import-split.ts";
import { declaresSeveral, isInert } from "./load-effects.ts";

/** A top-level declaration, with the comments before it. */
export type Chunk = {
  /** Whether it starts with `export`. @example true */
  isExported: boolean;

  /**
   * Its tokens, without its `export`, joined, which finds it at the other
   * commit.
   *
   * @example "IdentifierName function␃IdentifierName run…"
   */
  key: string;

  /** The name it declares, or `undefined` for comments alone. @example "run" */
  name: string | undefined;

  /**
   * Each name its code uses, other than a property's after `.` or `?.`.
   *
   * @example `["run", "helper"]`
   */
  uses: readonly string[];
};

/** A module's top-level declarations and the names it imports. */
export type Declarations = {
  /** Its declarations, in order. @example `[{ key, name: "run", … }]` */
  chunks: readonly Chunk[];

  /**
   * Each name its named imports bind, with the name imported and the
   * module it comes from.
   *
   * @example
   * ```ts
   * new Map([["helper", { imported: "helper", specifier: "./b.ts" }]])
   * ```
   */
  imports: ReadonlyMap<string, NamedImport>;

  /**
   * The module every import that loads one names, in the order they run.
   *
   * @example `["./b.ts"]`
   */
  order: readonly string[];
};

/** A name a module's named import binds. */
export type NamedImport = {
  /** The name it imports. @example "helper" */
  imported: string;

  /** The module it comes from, as the import names it. @example "./b.ts" */
  specifier: string;
};

/**
 * Read a module's top-level declarations, each with the comments before it,
 * and the names its named imports bind, or say `undefined` when it holds
 * anything else, such as a statement or a side-effect import, or can't be
 * read.
 *
 * @example `readDeclarations({ isInertRequired: true, text: "const a = 1;" })`
 */
export function readDeclarations(params: {
  /**
   * Whether a declaration that runs code as the module loads, such as
   * `const a = new Set([1]);`, fails the module.
   *
   * @example true
   */
  isInertRequired: boolean;

  /** The module's text. @example "export const a = 1;" */
  text: string;
}): Declarations | undefined {
  const { isInertRequired, text } = params;
  const split = splitImports(text);

  if (
    split === undefined ||
    !split.isStaticOnly ||
    split.rest.includes(SPECIFIER_PLACEHOLDER)
  ) {
    return undefined;
  }

  const read = readLayoutTokens(
    split.rest.replaceAll(IMPORTS_PLACEHOLDER, IMPORTS_STAND_IN)
  );

  if (read === undefined) {
    return undefined;
  }

  const chunks = readChunks({
    isInertRequired,
    tokens: removeStandIns(removeHeader(read)),
  });

  if (chunks === undefined) {
    return undefined;
  }

  const imports = new Map<string, NamedImport>();

  for (const [index, binding] of split.bindings.entries()) {
    const { imported, local } = readBinding(binding);

    imports.set(local, { imported, specifier: String(split.sources[index]) });
  }

  return { chunks, imports, order: split.order };
}

/**
 * The words a declaration's keyword may be, after any `export` and, for a
 * function, `async`, as `readLayoutTokens` writes them.
 */
const DECLARATION_KEYWORDS: ReadonlySet<string | undefined> = new Set([
  "IdentifierName class",
  "IdentifierName const",
  "IdentifierName enum",
  "IdentifierName function",
  "IdentifierName interface",
  "IdentifierName let",
  "IdentifierName type",
]);

/**
 * The declarations whose body ends at its closing `}`, with no `;` after
 * it, so a `}` that ends a line ends one.
 */
const BLOCK_KEYWORDS: ReadonlySet<string> = new Set([
  "IdentifierName class",
  "IdentifierName enum",
  "IdentifierName function",
  "IdentifierName interface",
]);

/** What `async` reads as, before a function's keyword. */
const ASYNC_TOKEN = "IdentifierName async";

/** What `export` reads as, before a declaration. */
const EXPORT_TOKEN = "IdentifierName export";

/** What `function` reads as. */
const FUNCTION_TOKEN = "IdentifierName function";

/** The words that may start a declaration's run, other than a comment. */
const START_TOKENS: ReadonlySet<string> = new Set([
  ...BLOCK_KEYWORDS,
  ASYNC_TOKEN,
  EXPORT_TOKEN,
  "IdentifierName const",
  "IdentifierName let",
  "IdentifierName type",
]);

/** The punctuators that open a bracket, which `CLOSERS` close. */
const OPENERS: ReadonlySet<string> = new Set(["(", "[", "{"]);

/** The punctuators that close a bracket `OPENERS` opened. */
const CLOSERS: ReadonlySet<string> = new Set([")", "]", "}"]);

/** The punctuators before a property name. */
const PROPERTY_ACCESSORS: ReadonlySet<string> = new Set(["?.", "."]);

/**
 * A first comment that can't be left out, since it may change how the
 * module is read, run or checked: one holding an `@` tag, such as
 * `@ts-nocheck` or `@vitest-environment`, or `eslint`, or a `/*!` license.
 */
const PRAGMA = /^MultiLineComment \/\*!|@[a-z]|eslint/iu;

/** What a doc comment's token starts with, which is never a header. */
const DOC_COMMENT_START = "MultiLineComment /**";

/** What `readLayoutTokens` writes for a line break between two tokens. */
const LINE_BREAK = "\n";

/** What joins a chunk's tokens into its key, which no token holds. */
export const KEY_SEPARATOR = "\u0003";

/** What a run of imports reads as in a module's tokens. */
const STAND_IN_TOKENS: readonly string[] = [
  "Punctuator ;",
  `MultiLineComment /*${IMPORTS_PLACEHOLDER}*/`,
];

/**
 * Say whether a declaration's tokens end where it does, but for comments
 * after it: at its first `;` outside brackets, or, for a block one, at a
 * `}` outside brackets that ends its line.
 */
function endsWhole(params: {
  /** Whether a `}` that ends a line ends it. @example true */
  isBlock: boolean;

  /** Its tokens, from its first word. @example `["IdentifierName const", …]` */
  tokens: readonly string[];
}): boolean {
  const { isBlock, tokens } = params;
  let depth = 0;

  for (const [index, token] of tokens.entries()) {
    depth += readDepthChange(token);

    const next = tokens[index + 1];
    const isEnd =
      depth === 0 &&
      (token === "Punctuator ;" ||
        (isBlock &&
          token === "Punctuator }" &&
          (next === undefined || next === LINE_BREAK)));

    if (isEnd) {
      return tokens
        .slice(index + 1)
        .every((rest) => rest === LINE_BREAK || isComment(rest));
    }
  }

  return false;
}

/** Say whether a token is a comment. @param token - The token. */
function isComment(token: string): boolean {
  const type = readType(token);

  return type === "MultiLineComment" || type === "SingleLineComment";
}

/** List the names a declaration's code uses, but a property's after `.`. */
function listUses(tokens: readonly string[]): string[] {
  const uses: string[] = [];
  let last: string | undefined;

  for (const token of tokens) {
    if (token === LINE_BREAK || isComment(token)) {
      continue;
    }

    const isProperty =
      last !== undefined &&
      readType(last) === "Punctuator" &&
      PROPERTY_ACCESSORS.has(readValue(last));

    if (readType(token) === "IdentifierName" && !isProperty) {
      uses.push(readValue(token));
    }

    last = token;
  }

  return uses;
}

/**
 * Read one run of tokens as a declaration with the comments before it, or
 * say `undefined` when it isn't one: comments alone, or one declaration
 * that ends where its run does, but for comments after it.
 */
function readChunk(params: {
  /** Whether the declaration must be inert. @example true */
  isInertRequired: boolean;

  /** The run. @example `["IdentifierName const", …]` */
  run: readonly string[];
}): Chunk | undefined {
  const { isInertRequired, run } = params;
  const tokens = trimLineBreaks(run);
  const start = tokens.findIndex(
    (token) => token !== LINE_BREAK && !isComment(token)
  );
  const key = (isExported: boolean): string =>
    tokens
      .filter((_token, index) => !isExported || index !== start)
      .join(KEY_SEPARATOR);

  if (start === -1) {
    return { isExported: false, key: key(false), name: undefined, uses: [] };
  }

  const code = tokens.slice(start).filter((token) => token !== LINE_BREAK);
  const isExported = code[0] === EXPORT_TOKEN;
  const head = code.slice(isExported ? 1 : 0);
  const isAsync = head[0] === ASYNC_TOKEN;
  const keyword = head[isAsync ? 1 : 0];
  const afterKeyword = head.slice(isAsync ? 2 : 1);
  const name = String(
    afterKeyword[0] === "Punctuator *" ? afterKeyword[1] : afterKeyword[0]
  );

  if (
    !DECLARATION_KEYWORDS.has(keyword) ||
    (isAsync && keyword !== FUNCTION_TOKEN) ||
    !name.startsWith("IdentifierName ")
  ) {
    return undefined;
  }

  const declaration = {
    keyword: readValue(String(keyword)),
    tokens: head.slice(isAsync ? 1 : 0).filter((token) => !isComment(token)),
  };

  if (
    !endsWhole({
      isBlock: BLOCK_KEYWORDS.has(String(keyword)),
      tokens: tokens.slice(start),
    }) ||
    (isInertRequired ? !isInert(declaration) : declaresSeveral(declaration))
  ) {
    return undefined;
  }

  return {
    isExported,
    key: key(isExported),
    name: readValue(name),
    uses: listUses(head),
  };
}

/**
 * Split a module's code into its top-level declarations, each with the
 * comments before it, or say `undefined` when any of it isn't one.
 */
function readChunks(params: {
  /** Whether each declaration must be inert. @example true */
  isInertRequired: boolean;

  /** The module's tokens. @example `["IdentifierName const", …]` */
  tokens: readonly string[];
}): Chunk[] | undefined {
  const { isInertRequired, tokens } = params;
  const runs: string[][] = [];
  let depth = 0;
  let isLeadingComment = false;
  let previous: string | undefined;

  for (const token of tokens) {
    const isLineStart = previous === undefined || previous === LINE_BREAK;
    const isStart =
      depth === 0 &&
      isLineStart &&
      (isComment(token) || START_TOKENS.has(token)) &&
      !isLeadingComment;

    if (isStart) {
      runs.push([]);
    }

    const run = runs.at(-1);

    if (run === undefined) {
      return undefined;
    }

    run.push(token);
    previous = token;

    if (token === LINE_BREAK) {
      continue;
    }

    // es-module-lexer fails a module with a bracket closed too many times,
    // so the depth never goes below zero.
    depth += readDepthChange(token);

    // A comment that starts a line goes with the declaration after it.
    isLeadingComment = isComment(token) && isLineStart;
  }

  const chunks: Chunk[] = [];

  for (const run of runs) {
    const chunk = readChunk({ isInertRequired, run });

    if (chunk === undefined) {
      return undefined;
    }

    chunks.push(chunk);
  }

  // A bracket left open leaves its run with no end, which fails above.
  return chunks;
}

/** Read how much a token deepens the brackets. @param token - The token. */
function readDepthChange(token: string): number {
  const type = readType(token);
  const value = readValue(token);

  if (type === "TemplateHead") {
    return 1;
  }

  if (type === "TemplateTail") {
    return -1;
  }

  if (type !== "Punctuator") {
    return 0;
  }

  if (OPENERS.has(value)) {
    return 1;
  }

  return CLOSERS.has(value) ? -1 : 0;
}

/** Read a token's type. @param token - The token, as `<type> <value>`. */
function readType(token: string): string {
  return token.slice(0, Math.max(0, token.indexOf(" ")));
}

/** Read a token's value. @param token - The token, as `<type> <value>`. */
function readValue(token: string): string {
  return token.slice(token.indexOf(" ") + 1);
}

/**
 * Take a module's first comment off its tokens, when it's a block comment
 * with no pragma and either its imports follow it or, in a module with no
 * imports, it isn't a `/**` doc comment, so a declaration's own doc comment
 * is never taken.
 */
function removeHeader(tokens: readonly string[]): string[] {
  const [first = ""] = tokens;
  const code = tokens.filter((token) => token !== LINE_BREAK);
  const isStandInAt = (index: number): boolean =>
    code[index] === STAND_IN_TOKENS[0] &&
    code[index + 1] === STAND_IN_TOKENS[1];
  const hasImports = code.some((_token, index) => isStandInAt(index));
  const isHeader = hasImports
    ? isStandInAt(1)
    : !first.startsWith(DOC_COMMENT_START);

  return readType(first) === "MultiLineComment" &&
    !PRAGMA.test(first) &&
    isHeader
    ? tokens.slice(1)
    : [...tokens];
}

/** Take what each run of imports reads as off a module's tokens. */
function removeStandIns(tokens: readonly string[]): string[] {
  const kept: string[] = [];
  let isStandInEnd = false;

  for (const [index, token] of tokens.entries()) {
    if (isStandInEnd) {
      isStandInEnd = false;

      continue;
    }

    if (
      token === STAND_IN_TOKENS[0] &&
      tokens[index + 1] === STAND_IN_TOKENS[1]
    ) {
      isStandInEnd = true;

      continue;
    }

    // A run of imports ends with the whitespace after it, so no line break
    // follows one, but the header's comes before.
    if (token !== LINE_BREAK || kept.length > 0) {
      kept.push(token);
    }
  }

  return trimLineBreaks(kept);
}

/**
 * Take the line breaks off the end of a run of tokens, which never starts
 * with one.
 */
function trimLineBreaks(tokens: readonly string[]): string[] {
  let end = tokens.length;

  while (tokens[end - 1] === LINE_BREAK) {
    end -= 1;
  }

  return tokens.slice(0, end);
}
