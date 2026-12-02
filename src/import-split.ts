/*
 * A module's named imports split from the rest of its text, so two versions
 * of a cited file can be compared apart from where those imports come from.
 *
 * - Each run of imports leaves a placeholder, so an import moved into the
 *   code changes the rest, but imports moved, split or reordered within a
 *   run don't.
 *
 * - Only named imports are taken out: a side-effect import, an
 *   `export … from` re-export and a dynamic `import()` stay, since each
 *   changes what the module does or exports.
 *
 * - The imports are found by es-module-lexer's asm.js build, which lexes
 *   TypeScript and runs with no Wasm to load first, so the check stays
 *   synchronous.
 */
import { parse } from "es-module-lexer/js";

/** A module's named imports, apart from where they come from, and the rest. */
export type ImportSplit = {
  /**
   * Each name the named imports bind, as `<local>=<imported>`, the imported
   * name `default` for a default import and `*` for a namespace, after
   * `type ` for a type-only one and before any import attributes, sorted.
   *
   * @example `["a=default", "b=b", "ns=*", "type C=C"]`
   */
  bindings: readonly string[];

  /**
   * The module each of `bindings` comes from, as its import names it.
   *
   * @example `new Map([["b=b", "./b.ts"]])`
   */
  modules: ReadonlyMap<string, string>;

  /**
   * The module every static import names, in the order they run, each
   * once, side-effect imports and re-exports included.
   *
   * @example `["./setup.ts", "./b.ts"]`
   */
  order: readonly string[];

  /**
   * The text with the named imports taken out, each with its semicolon and
   * the whitespace after it, and each run of them replaced by one
   * `IMPORTS_PLACEHOLDER`.
   *
   * @example "run(a);"
   */
  rest: string;
};

/** A JavaScript identifier, as an import binds one. */
const IDENTIFIER = String.raw`[\p{ID_Start}$_][\p{ID_Continue}$‌‍]*`;

/**
 * An import clause: a default name, then a namespace or a list of names in
 * braces, each part optional.
 */
const IMPORT_CLAUSE = new RegExp(
  String.raw`^(?:(${IDENTIFIER})\s*(?:,\s*|$))?(?:\*\s*as\s+(${IDENTIFIER})|\{([^}]*)\})?$`,
  "u"
);

/** An import statement's start, up to its clause or `type`. */
const IMPORT_START = /^import\b\s*/u;

/** One name in an import's braces: `a`, `type a`, `a as b`, `"a-b" as c`. */
const IMPORT_SPECIFIER = new RegExp(
  String.raw`^(type\s+)?(${IDENTIFIER}|"[^"]*"|'[^']*')(?:\s+as\s+(${IDENTIFIER}))?$`,
  "u"
);

/**
 * What stands in the rest for each run of named imports, so an import moved
 * into the code, where it can change where a semicolon is inserted, counts.
 */
export const IMPORTS_PLACEHOLDER = "\u0000";

/**
 * What follows an import statement and goes with it: its semicolon and the
 * whitespace up to the next code, so a line added or a blank line between
 * import groups changes nothing.
 */
const IMPORT_TAIL = /;?\s*/uy;

/**
 * An import statement's text up to its specifier's opening quote, when it
 * brings in names: `import`, the names, then `from`.
 */
const NAMED_IMPORT_HEAD = /^import\b[\s\S]*\bfrom\s*$/u;

/** The end of an import's clause: `from` and the whitespace around it. */
const NAMED_IMPORT_FROM = /\s*\bfrom\s*$/u;

/** A name in quotes, which an import must rename with `as`. */
const QUOTED_NAME = /^["']/u;

/** The `type` of a type-only import, before its clause. */
const TYPE_KEYWORD = /^type\b\s*/u;

/**
 * Split a module's text into the names its named imports bind and the rest,
 * or say `undefined` when the lexer can't read it; an import whose names
 * can't be read, such as one with a comment among them, stays in the rest.
 *
 * @param text - The module's text.
 * @example `splitImports('import a from "./a.ts";')`
 */
export function splitImports(text: string): ImportSplit | undefined {
  let imports: ReturnType<typeof parse>[0];

  try {
    [imports] = parse(text);
  } catch {
    return undefined;
  }

  const bindings: string[] = [];
  const modules = new Map<string, string>();
  const order = new Set<string>();
  let rest = "";
  let position = 0;
  let runEnd = -1;

  for (const entry of imports) {
    if (entry.type !== "static" || entry.phase !== null) {
      continue;
    }

    const specifier = text.slice(entry.start, entry.end);

    order.add(specifier);

    const head = text.slice(entry.importStart, entry.start - 1);
    const clause = head
      .replace(NAMED_IMPORT_FROM, "")
      .replace(IMPORT_START, "");
    const names = NAMED_IMPORT_HEAD.test(head)
      ? readClause(entry.typeOnly ? clause.replace(TYPE_KEYWORD, "") : clause)
      : undefined;

    // An import whose names can't be read stays in the rest, so a change
    // to it counts.
    if (names === undefined) {
      continue;
    }

    const attributes =
      entry.attributesStart === -1
        ? ""
        : ` ${text.slice(entry.attributesStart, entry.importEnd)}`;

    for (const name of names) {
      const binding = `${entry.typeOnly ? "type " : ""}${name}${attributes}`;

      bindings.push(binding);
      modules.set(binding, specifier);
    }

    if (entry.importStart !== runEnd) {
      rest += text.slice(position, entry.importStart) + IMPORTS_PLACEHOLDER;
    }

    IMPORT_TAIL.lastIndex = entry.importEnd;
    IMPORT_TAIL.test(text);
    position = IMPORT_TAIL.lastIndex;
    runEnd = position;
  }

  return {
    bindings: bindings.sort(),
    modules,
    order: [...order],
    rest: rest + text.slice(position),
  };
}

/**
 * Read the names an import clause binds, as `<local>=<imported>`, or say
 * `undefined` when it isn't a clause this reads, such as one with a comment.
 *
 * @param clause - The text between `import` and `from`, `type` left out.
 */
function readClause(clause: string): string[] | undefined {
  const match = IMPORT_CLAUSE.exec(clause);

  if (match === null) {
    return undefined;
  }

  const [, defaultName, namespace, braced] = match;
  const names = [
    ...(defaultName === undefined ? [] : [`${defaultName}=default`]),
    ...(namespace === undefined ? [] : [`${namespace}=*`]),
  ];

  for (const part of (braced ?? "").split(",")) {
    const specifier = IMPORT_SPECIFIER.exec(part.trim());

    if (specifier === null) {
      if (part.trim() === "") {
        continue;
      }

      return undefined;
    }

    const [, typeKeyword, imported = "", alias] = specifier;
    const local = alias ?? imported;

    if (QUOTED_NAME.test(local)) {
      return undefined;
    }

    names.push(
      `${typeKeyword === undefined ? "" : "type "}${local}=${imported}`
    );
  }

  return names.length === 0 ? undefined : names;
}
