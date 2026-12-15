/*
 * Whether a top-level declaration runs no code as its module loads, read
 * from its tokens, so a module of such declarations can move or be loaded in
 * another order with nothing a caller sees changing.
 *
 * - A function, an interface and a type run nothing.
 *
 * - A `const`, a `let`, an enum and a class run their initializers, a
 *   class's `extends`, static blocks and computed keys: each is inert only
 *   with no call, `new`, `await` or tagged template outside a function's
 *   body, so a call inside an arrow, a function or a method passes.
 *
 * - A `const` or `let` must declare one name, so each name a module
 *   declares is read.
 *
 * - A getter, a coercion and a spread can run code this can't see.
 */

/** The words before a `(` that open no call. */
const NON_CALLERS: ReadonlySet<string> = new Set([
  "async",
  "delete",
  "in",
  "instanceof",
  "typeof",
  "void",
]);

/**
 * The punctuators a call's `(` may follow: a closing bracket, `?.`, a
 * non-null `!`, and the `>` that closes type arguments, as in `f<T>(x)`,
 * which a comparison's `>` can't be told from, so it counts too.
 */
const CALLEE_PUNCTUATORS: ReadonlySet<string> = new Set([
  "!",
  "?.",
  ")",
  "]",
  ">",
  ">>",
  ">>>",
]);

/** The words that run code wherever they stand. */
const RUNNERS: ReadonlySet<string> = new Set(["await", "new"]);

/** The tokens after which `name(` starts a method rather than a call. */
const MEMBER_STARTS: ReadonlySet<string> = new Set([
  "IdentifierName async",
  "IdentifierName get",
  "IdentifierName override",
  "IdentifierName private",
  "IdentifierName protected",
  "IdentifierName public",
  "IdentifierName readonly",
  "IdentifierName set",
  "IdentifierName static",
  "Punctuator ,",
  "Punctuator ;",
  "Punctuator {",
  "Punctuator }",
  "Punctuator *",
]);

/** The token that starts a generator method. */
const GENERATOR_STAR = "Punctuator *";

/** The tokens that may follow a declarator's name. */
const DECLARATOR_ENDS: ReadonlySet<string> = new Set([
  "Punctuator ,",
  "Punctuator ;",
  "Punctuator :",
  "Punctuator =",
]);

/** The punctuators that open a bracket. */
const OPENERS: ReadonlySet<string> = new Set(["(", "[", "{"]);

/** The punctuators that close a bracket. */
const CLOSERS: ReadonlySet<string> = new Set([")", "]", "}"]);

/** The punctuators that end an arrow's expression body at its own depth. */
const BODY_ENDS: ReadonlySet<string> = new Set([",", ";"]);

/**
 * How much each angle bracket token deepens type arguments or parameters,
 * read backward from a `>`: `>>` and `>>>` close two and three.
 */
const ANGLE_DEPTHS: ReadonlyMap<string, number> = new Map([
  ["Punctuator <", -1],
  ["Punctuator >", 1],
  ["Punctuator >>", 2],
  ["Punctuator >>>", 3],
]);

/** The keywords whose declarations run nothing as the module loads. */
const QUIET_KEYWORDS: ReadonlySet<string> = new Set([
  "function",
  "interface",
  "type",
]);

/**
 * Say whether a `const` or `let` declares more than one name, so only its
 * first would be read.
 *
 * @example `declaresSeveral({ keyword: "const", tokens })`
 */
export function declaresSeveral(params: {
  /** Its keyword. @example "const" */
  keyword: string;

  /**
   * Its tokens from its keyword, as `isInert` takes them.
   *
   * @example `["IdentifierName const", "IdentifierName a", "Punctuator =", …]`
   */
  tokens: readonly string[];
}): boolean {
  const { keyword, tokens } = params;

  if (keyword !== "const" && keyword !== "let") {
    return false;
  }

  const { names, value } = splitAtEquals(tokens);

  return hasDeclarator(names) || hasDeclarator(value);
}

/**
 * Say whether a declaration runs no code as its module loads.
 *
 * @example `isInert({ keyword: "const", tokens })`
 */
export function isInert(params: {
  /** Its keyword. @example "const" */
  keyword: string;

  /**
   * Its tokens from its keyword, as `readLayoutTokens` writes them, with no
   * line break or comment.
   *
   * @example `["IdentifierName const", "IdentifierName a", "Punctuator =", …]`
   */
  tokens: readonly string[];
}): boolean {
  const { keyword, tokens } = params;

  if (QUIET_KEYWORDS.has(keyword)) {
    return true;
  }

  if (keyword !== "const" && keyword !== "let") {
    return isQuietCode(tokens);
  }

  return (
    !declaresSeveral({ keyword, tokens }) &&
    isQuietCode(splitAtEquals(tokens).value)
  );
}

/**
 * Find the first punctuator with a value outside brackets, from an index,
 * or say `-1`.
 */
function findAtDepth(params: {
  /** The index to start at. @example 0 */
  start: number;

  /** The tokens. @example `["Punctuator =", …]` */
  tokens: readonly string[];

  /** The punctuator's value. @example "=" */
  value: string;
}): number {
  const { start, tokens, value } = params;
  let depth = 0;

  for (let index = start; index < tokens.length; index += 1) {
    const token = String(tokens[index]);

    if (depth === 0 && token === `Punctuator ${value}`) {
      return index;
    }

    depth += readDepthChange(token);
  }

  return -1;
}

/**
 * Say whether a declarator's name or value is followed by another: a `,`
 * outside brackets with a binding after it, which a type argument's `,`, as
 * in `Record<K, V>` or `<T, U>`, isn't.
 *
 * @param tokens - The name's or the value's tokens.
 */
function hasDeclarator(tokens: readonly string[]): boolean {
  let start = 0;

  for (;;) {
    const comma = findAtDepth({ start, tokens, value: "," });

    if (comma === -1) {
      return false;
    }

    const next = tokens[comma + 1];
    const after = tokens[comma + 2];

    if (
      next === "Punctuator {" ||
      next === "Punctuator [" ||
      (next?.startsWith("IdentifierName ") === true &&
        (after === undefined || DECLARATOR_ENDS.has(after)))
    ) {
      return true;
    }

    start = comma + 1;
  }
}

/**
 * Say whether a token can be called, so a `(` or a template after it may
 * call it: a name other than an operator word, a closing bracket, `?.`, a
 * non-null `!`, or a `>` that may close a call's type arguments.
 */
function isCallee(token: string): boolean {
  const type = readType(token);
  const value = readValue(token);

  if (type === "IdentifierName") {
    return !NON_CALLERS.has(value);
  }

  return (
    (type === "Punctuator" && CALLEE_PUNCTUATORS.has(value)) ||
    type === "NoSubstitutionTemplate" ||
    type === "TemplateTail"
  );
}

/**
 * Say whether a `(` at an index opens a generic arrow's parameters, as in
 * `<T>(a: T) => a`: it follows a `>` whose `<` follows no callee, so the
 * brackets are type parameters, not a call's type arguments, as in
 * `f<T>(a)`.
 */
function isGenericArrow(params: {
  /** The index of the `(`. @example 3 */
  index: number;

  /** The tokens. @example `["Punctuator <", "IdentifierName T", …]` */
  tokens: readonly string[];
}): boolean {
  const { index, tokens } = params;
  let depth = ANGLE_DEPTHS.get(String(tokens[index - 1])) ?? 0;

  if (depth <= 0) {
    return false;
  }

  for (let at = index - 2; at >= 0; at -= 1) {
    depth += ANGLE_DEPTHS.get(String(tokens[at])) ?? 0;

    if (depth === 0) {
      const before = tokens[at - 1];

      return before === undefined || !isCallee(before);
    }
  }

  return false;
}

/**
 * Say whether a `(` at an index starts a method's parameters, as in a class
 * body or an object literal: after a member's start, with a body after them.
 */
function isMethod(params: {
  /** The index of the `(`. @example 3 */
  index: number;

  /** The tokens. @example `["Punctuator {", "IdentifierName run", …]` */
  tokens: readonly string[];
}): boolean {
  const { index, tokens } = params;
  const start = String(tokens[index - 2]);

  // A `*` starts a generator method only where a member may start, not
  // after an operand, as in `2 * run()`.
  if (
    !MEMBER_STARTS.has(start) ||
    (start === GENERATOR_STAR && !MEMBER_STARTS.has(String(tokens[index - 3])))
  ) {
    return false;
  }

  const close = skipBracket({ open: index, tokens });
  const next = tokens[close];

  if (next === "Punctuator {") {
    return true;
  }

  // Where a member starts, a `:` after the parameters can only open a
  // return type, which runs to the body.
  return (
    next === "Punctuator :" &&
    findAtDepth({ start: close, tokens, value: "{" }) !== -1
  );
}

/** Say whether a token is a punctuator. @param token - The token. */
function isPunct(token: string): boolean {
  return readType(token) === "Punctuator";
}

/**
 * Say whether code runs nothing as it's read, skipping each function's,
 * arrow's and method's body.
 *
 * @param tokens - The code's tokens.
 */
function isQuietCode(tokens: readonly string[]): boolean {
  let index = 0;

  while (index < tokens.length) {
    const token = String(tokens[index]);
    const value = readValue(token);
    const previous = tokens[index - 1];

    // A token the lexer can't read, such as a decorator's `@`, which calls
    // its decorator, isn't shown to run nothing.
    if (
      readType(token) === "Invalid" ||
      (readType(token) === "IdentifierName" && RUNNERS.has(value))
    ) {
      return false;
    }

    if (
      token === "IdentifierName static" &&
      tokens[index + 1] === "Punctuator {"
    ) {
      return false;
    }

    if (
      isTemplateStart(token) &&
      previous !== undefined &&
      isCallee(previous)
    ) {
      return false;
    }

    if (token === "IdentifierName function") {
      const body = findAtDepth({ start: index, tokens, value: "{" });

      // With no body, what it is can't be read, so it isn't taken as inert.
      if (body === -1) {
        return false;
      }

      index = skipBracket({ open: body, tokens });

      // A function expression called or tagged where it stands runs.
      const next = String(tokens[index]);

      if (next === "Punctuator (" || isTemplateStart(next)) {
        return false;
      }

      continue;
    }

    if (token === "Punctuator =>") {
      index = skipArrowBody({ arrow: index, tokens });

      continue;
    }

    if (
      token === "Punctuator (" &&
      previous !== undefined &&
      isCallee(previous) &&
      !isGenericArrow({ index, tokens })
    ) {
      if (!isMethod({ index, tokens })) {
        return false;
      }

      index = skipBracket({
        open: findAtDepth({
          start: skipBracket({ open: index, tokens }),
          tokens,
          value: "{",
        }),
        tokens,
      });

      continue;
    }

    index += 1;
  }

  return true;
}

/** Say whether a token starts a template literal. @param token - The token. */
function isTemplateStart(token: string): boolean {
  const type = readType(token);

  return type === "NoSubstitutionTemplate" || type === "TemplateHead";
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
 * Give the index after an arrow's body: its block, or its expression up to
 * a `,` or `;` at its own depth, or the bracket that closes around it.
 */
function skipArrowBody(params: {
  /** The index of the `=>`. @example 4 */
  arrow: number;

  /**
   * The tokens.
   *
   * @example `["Punctuator (", "Punctuator )", "Punctuator =>", …]`
   */
  tokens: readonly string[];
}): number {
  const { arrow, tokens } = params;

  if (tokens[arrow + 1] === "Punctuator {") {
    return skipBracket({ open: arrow + 1, tokens });
  }

  let depth = 0;

  for (let index = arrow + 1; index < tokens.length; index += 1) {
    const token = String(tokens[index]);
    const change = readDepthChange(token);

    if (
      depth + change < 0 ||
      (depth === 0 && isPunct(token) && BODY_ENDS.has(readValue(token)))
    ) {
      return index;
    }

    depth += change;
  }

  return tokens.length;
}

/**
 * Give the index after the bracket that closes the one at an index, or the
 * end when none does.
 */
function skipBracket(params: {
  /** The index of the opening bracket. @example 0 */
  open: number;

  /** The tokens. @example `["Punctuator (", "Punctuator )"]` */
  tokens: readonly string[];
}): number {
  const { open, tokens } = params;
  let depth = 0;

  for (let index = open; index < tokens.length; index += 1) {
    depth += readDepthChange(String(tokens[index]));

    if (depth === 0) {
      return index + 1;
    }
  }

  return tokens.length;
}

/**
 * Split a `const`'s or `let`'s tokens at its first `=` outside brackets, with
 * no value when it has none.
 *
 * @param tokens - Its tokens from its keyword.
 */
function splitAtEquals(tokens: readonly string[]): {
  /** The tokens before it. @example `["IdentifierName const", …]` */
  names: readonly string[];

  /** The tokens after it. @example `["NumericLiteral 1", "Punctuator ;"]` */
  value: readonly string[];
} {
  const equals = findAtDepth({ start: 0, tokens, value: "=" });

  return equals === -1
    ? { names: tokens, value: [] }
    : { names: tokens.slice(0, equals), value: tokens.slice(equals + 1) };
}
