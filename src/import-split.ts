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
 * - Two splits hold the same code when their rests differ only in layout,
 *   by `isLayoutOnlyChange`, and they bind the same names.
 *
 * - The imports are found by es-module-lexer's asm.js build, which lexes
 *   TypeScript and runs with no Wasm to load first, so the check stays
 *   synchronous.
 */

import { parse } from "es-module-lexer/js";

import { isLayoutOnlyChange } from "./code-layout.ts";

/** A module's named imports, apart from where they come from, and the rest. */
export type ImportSplit = {
  /**
   * Each name the named imports bind, as `<local>=<imported>`, the imported
   * name `default` for a default import and `*` for a namespace, before any
   * import attributes, sorted.
   *
   * - After `type ` for a name marked `type`, in braces or in an
   *   `import type`, since whether its module loads is read from `order`.
   *
   * @example `["a=default", "b=b", "ns=*", "type C=C", "type D=D"]`
   */
  bindings: readonly string[];

  /**
   * Whether every import is static: no dynamic `import()` and no
   * `import.meta`, either of which can mean something else from another
   * folder.
   *
   * @example true
   */
  isStaticOnly: boolean;

  /**
   * The module every static import that loads one names, in the order they
   * run, each once, side-effect imports, re-exports and phase imports
   * included.
   *
   * - An `import type` whose names are read is left out, since it's erased
   *   with its module; one left in the rest, such as `export type … from`,
   *   stays, so a change to its module counts.
   *
   * @example `["./setup.ts", "./b.ts"]`
   */
  order: readonly string[];

  /**
   * The text with the named imports taken out, each with its semicolon and
   * the whitespace after it, and each run of them replaced by one
   * `IMPORTS_PLACEHOLDER`, and the module every other static import names
   * replaced by `SPECIFIER_PLACEHOLDER`.
   *
   * @example "run(a);"
   */
  rest: string;

  /**
   * The module each of `bindings` comes from, as its import names it, in
   * the same order.
   *
   * @example `["./b.ts"]`
   */
  sources: readonly string[];
};

/** A JavaScript identifier, as an import binds one. */
const IDENTIFIER = String.raw`[\p{ID_Start}$_][\p{ID_Continue}$‌‍]*`;

/**
 * An import clause: a default name, then a namespace or a list of names in
 * braces, each part optional.
 */
const IMPORT_CLAUSE = new RegExp(
  String.raw`^(?:(${IDENTIFIER})\s*(?:,\s*|$))?` +
    String.raw`(?:\*\s*as\s+(${IDENTIFIER})|\{([^}]*)\})?$`,
  "u"
);

/** An import statement's start, up to its clause or `type`. */
const IMPORT_START = /^import\b\s*/u;

/** One name in an import's braces: `a`, `type a`, `a as b`, `"a-b" as c`. */
const IMPORT_SPECIFIER = new RegExp(
  String.raw`^(type\s+)?(${IDENTIFIER}|"[^"]*"|'[^']*')` +
    String.raw`(?:\s+as\s+(${IDENTIFIER}))?$`,
  "u"
);

/**
 * What stands in the rest for each run of named imports, so an import moved
 * into the code, where it can change where a semicolon is inserted, counts.
 */
export const IMPORTS_PLACEHOLDER = "\u0000";

/**
 * What a run of imports is read as when the rest is lexed: a statement's
 * end, then a comment that marks it, so a `/` after it starts a regex, as
 * it does after the import statements it stands for; the comment holds
 * `IMPORTS_PLACEHOLDER`.
 */
export const IMPORTS_STAND_IN = ";/*\u0000*/";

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

/** The keyword that ends an import's clause, before its specifier. */
const FROM_KEYWORD = "from";

/**
 * What stands in the rest for the module an import left in it names, which
 * `order` compares instead.
 */
export const SPECIFIER_PLACEHOLDER = "\u0001";

/** A name in quotes, which an import must rename with `as`. */
const QUOTED_NAME = /^["']/u;

/** The `type` of a type-only import, before its clause. */
const TYPE_KEYWORD = /^type\b\s*/u;

/** A whitespace character, as `\s` reads one. */
const WHITESPACE = /\s/u;

/** A word character, as `\b` tells a word's edge by. */
const WORD_CHARACTER = /\w/u;

/**
 * Say whether two splits of a module hold the same code apart from where
 * their named imports come from: rests that differ only in layout, and the
 * same names bound.
 *
 * - Each run of imports is read as `IMPORTS_STAND_IN`, so a regex that
 *   starts the code after it is read as one, as in the module.
 *
 * @example `haveSameCode({ after: is, before: was })`
 */
export function haveSameCode(params: {
  /** The later split. @example `{ bindings, order, rest, sources }` */
  after: ImportSplit;

  /** The earlier split. @example `{ bindings, order, rest, sources }` */
  before: ImportSplit;
}): boolean {
  const { after, before } = params;

  return (
    after.bindings.join("\n") === before.bindings.join("\n") &&
    isLayoutOnlyChange({
      after: after.rest.replaceAll(IMPORTS_PLACEHOLDER, IMPORTS_STAND_IN),
      before: before.rest.replaceAll(IMPORTS_PLACEHOLDER, IMPORTS_STAND_IN),
    })
  );
}

/**
 * Read the local name a binding of `ImportSplit.bindings` binds, and the
 * name it imports.
 *
 * @param binding - The binding. @example "type c=b"
 */
export function readBinding(binding: string): {
  /** The name it imports, `default` or `*` for those. @example "b" */
  imported: string;

  /** The name it binds in the module. @example "c" */
  local: string;
} {
  const [names = ""] = binding.replace(TYPE_KEYWORD, "").split(" ");
  const separator = names.indexOf("=");

  return {
    imported: names.slice(separator + 1),
    local: names.slice(0, separator),
  };
}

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

  const imported: {
    /** The name bound, as `bindings` writes it. @example "a=a" */
    binding: string;

    /** The module it comes from. @example "./a.ts" */
    source: string;
  }[] = [];
  const order = new Set<string>();
  let isStaticOnly = true;
  let rest = "";
  let position = 0;
  let runEnd = -1;

  for (const entry of imports) {
    if (entry.type === "dynamic" || entry.type === "import-meta") {
      isStaticOnly = false;

      continue;
    }

    const specifier = text.slice(entry.start, entry.end);
    const head = text.slice(entry.importStart, entry.start - 1);
    const clause = removeFromKeyword(head).replace(IMPORT_START, "");
    const names =
      entry.phase === null && NAMED_IMPORT_HEAD.test(head)
        ? readClause(entry.typeOnly ? clause.replace(TYPE_KEYWORD, "") : clause)
        : undefined;

    /*
     * An import whose names can't be read stays in the rest, so a change
     * to it counts, but its module is compared by `order`, so it may name
     * the same file from another folder.
     */
    if (names === undefined || !entry.typeOnly) {
      order.add(specifier);
    }

    if (names === undefined) {
      rest += text.slice(position, entry.start) + SPECIFIER_PLACEHOLDER;
      position = entry.end;

      continue;
    }

    const attributes =
      entry.attributesStart === -1
        ? ""
        : ` ${text.slice(entry.attributesStart, entry.importEnd)}`;

    for (const name of names) {
      imported.push({
        binding: `${entry.typeOnly ? "type " : ""}${name}${attributes}`,
        source: specifier,
      });
    }

    if (entry.importStart !== runEnd) {
      rest += text.slice(position, entry.importStart) + IMPORTS_PLACEHOLDER;
    }

    IMPORT_TAIL.lastIndex = entry.importEnd;
    IMPORT_TAIL.test(text);
    position = IMPORT_TAIL.lastIndex;
    runEnd = position;
  }

  imported.sort(
    (left, right) =>
      Number(left.binding > right.binding) -
      Number(left.binding < right.binding)
  );

  return {
    bindings: imported.map(({ binding }) => binding),
    isStaticOnly,
    order: [...order],
    rest: rest + text.slice(position),
    sources: imported.map(({ source }) => source),
  };
}

/**
 * Find where the run of whitespace that ends at a position starts.
 *
 * - It walks back in linear time, since a regex such as `\s*\bfrom\s*$`
 *   backtracks in quadratic time on a long run of whitespace inside an
 *   import, as CodeQL's `js/polynomial-redos` warns.
 */
function findWhitespaceStart(params: {
  /** Where the run ends. @example 9 */
  index: number;

  /** The text the run is in. @example "import a from " */
  text: string;
}): number {
  const { text } = params;
  let { index } = params;

  while (index > 0 && WHITESPACE.test(text.charAt(index - 1))) {
    index -= 1;
  }

  return index;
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

/**
 * Take `from` and the whitespace around it off the end of an import's text,
 * or leave the text as it is when it doesn't end in a word `from`.
 *
 * @param head - An import's text, up to its specifier's opening quote.
 */
function removeFromKeyword(head: string): string {
  const end = findWhitespaceStart({ index: head.length, text: head });
  const start = end - FROM_KEYWORD.length;

  if (
    !head.endsWith(FROM_KEYWORD, end) ||
    WORD_CHARACTER.test(head.charAt(start - 1))
  ) {
    return head;
  }

  return head.slice(0, findWhitespaceStart({ index: start, text: head }));
}
