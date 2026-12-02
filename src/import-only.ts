/*
 * Which cited files changed only in where their named imports come from
 * since a record was last re-stamped or signed off, so `T007` doesn't warn
 * about a module move that can't make a record's claim wrong.
 *
 * - The file at the record's newest re-stamp or sign-off and the file at
 *   `HEAD` are compared by what's left with their named imports taken out,
 *   and by the names those imports bind, so a squash merge, a merge from the
 *   default branch, or a change made and reverted is judged by what the
 *   file holds, not by which commits touched it.
 *
 * - The names must match, each local name bound to the same imported name,
 *   as a type or a value, with the same import attributes, so a name pointed
 *   at other code by its import line alone, such as
 *   `import { sortDesc as sort }` for `import { sortAsc as sort }`, or a new
 *   import that hides a global, still counts. Only the module a name comes
 *   from may change, which is the move this exists to allow.
 *
 * - Each run of imports leaves a placeholder, so an import moved into the
 *   code counts, but imports moved, split or reordered within a run don't.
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

import type { UnseenCommits } from "./check-engine.ts";
import type { CitingFile } from "./check-history.ts";

import { readTextsAt } from "./git.ts";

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
const IMPORTS_PLACEHOLDER = "\u0000";

/** The `type` of a type-only import, before its clause. */
const TYPE_KEYWORD = /^type\b\s*/u;

/**
 * What follows an import statement and goes with it: its semicolon and the
 * whitespace up to the next code, so a line added or a blank line between
 * import groups changes nothing.
 */
const IMPORT_TAIL = /;?\s*/uy;

/** The extensions of the files whose imports are read. */
const MODULE_EXTENSIONS: readonly string[] = [
  ".cjs",
  ".cts",
  ".js",
  ".mjs",
  ".mts",
  ".ts",
];

/**
 * An import statement's text up to its specifier's opening quote, when it
 * brings in names: `import`, the names, then `from`.
 */
const NAMED_IMPORT_HEAD = /^import\b[\s\S]*\bfrom\s*$/u;

/** The end of an import's clause: `from` and the whitespace around it. */
const NAMED_IMPORT_FROM = /\s*\bfrom\s*$/u;

/** A name in quotes, which an import must rename with `as`. */
const QUOTED_NAME = /^["']/u;

/**
 * Mark the cited paths of each record in `unseen` whose text at `HEAD`
 * differs from its text at the record's newest re-stamp or sign-off only in
 * where its named imports come from, as `UnseenCommits.importOnlyPaths`.
 *
 * - Only a path some unseen commit changed, with no uncommitted changes and
 *   one of `MODULE_EXTENSIONS`, is read, so the rest are reported as before.
 *
 * - A record no commit re-stamped or signed off has nothing to compare with,
 *   and a path with a line break can't be named to git, so neither is read.
 *
 * - Both versions of every path are read in one `git cat-file --batch`, and
 *   each version is lexed once, however many records cite it.
 *
 * @returns why git couldn't read the versions, one line a record, which
 *   then keeps its warnings.
 */
export function markImportOnlyPaths(params: {
  /**
   * Each file read, with the paths in the repo its `sources` cite.
   *
   * @example `[{ file, paths: ["src/check.ts"] }]`
   */
  cited: readonly CitingFile[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /**
   * Each record's unseen commits, by its path from the repo root, which
   * gets each record's import-only paths.
   *
   * @example `new Map([["kb/a.md", { lastSeen, unseen, … }]])`
   */
  unseen: Map<string, UnseenCommits>;
}): string[] {
  const { cited, repoRoot, unseen } = params;
  const records = cited.flatMap(({ file, paths }) => {
    const commits = unseen.get(file.filePath);
    const lastSeen = commits?.lastSeen;

    if (commits === undefined || lastSeen === undefined) {
      return [];
    }

    const changed = paths.filter((filePath) => {
      const changes = file.readChanges(filePath);
      const hashes = changes.flatMap(({ commit }) =>
        commit === undefined ? [] : [commit.hash]
      );

      return (
        isModulePath(filePath) &&
        !filePath.includes("\n") &&
        hashes.length === changes.length &&
        hashes.some((hash) => commits.unseen.has(hash))
      );
    });

    return changed.length === 0
      ? []
      : [
          {
            commits,
            filePath: file.filePath,
            pairs: changed.map((filePath) => ({
              before: `${lastSeen.hash}:${filePath}`,
              filePath,
              now: `HEAD:${filePath}`,
            })),
          },
        ];
  });
  const names = [
    ...new Set(
      records.flatMap(({ pairs }) =>
        pairs.flatMap(({ before, now }) => [before, now])
      )
    ),
  ];

  if (names.length === 0) {
    return [];
  }

  const read = readTextsAt({ names, repoRoot });

  if (!read.isOk) {
    return records.map(
      ({ filePath }) =>
        `Couldn't tell which sources of ${filePath} changed only in their imports: ${read.reason}`
    );
  }

  const splits = new Map(
    [...read.value].map(([name, text]) => [
      name,
      text === undefined ? undefined : splitImports(text),
    ])
  );

  for (const { commits, filePath, pairs } of records) {
    const importOnlyPaths = new Set(
      pairs
        .filter(({ before, now }) =>
          isSameApartFromSources({
            after: splits.get(now),
            before: splits.get(before),
          })
        )
        .map((pair) => pair.filePath)
    );

    unseen.set(filePath, { ...commits, importOnlyPaths });
  }

  return [];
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

  const bindings: string[] = [];
  let rest = "";
  let position = 0;
  let runEnd = -1;

  for (const entry of imports) {
    if (entry.type !== "static" || entry.phase !== null) {
      continue;
    }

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

    bindings.push(
      ...names.map(
        (name) => `${entry.typeOnly ? "type " : ""}${name}${attributes}`
      )
    );

    if (entry.importStart !== runEnd) {
      rest += text.slice(position, entry.importStart) + IMPORTS_PLACEHOLDER;
    }

    IMPORT_TAIL.lastIndex = entry.importEnd;
    IMPORT_TAIL.test(text);
    position = IMPORT_TAIL.lastIndex;
    runEnd = position;
  }

  return { bindings: bindings.sort(), rest: rest + text.slice(position) };
}

/**
 * Say whether a path names a JavaScript or TypeScript module.
 *
 * @param filePath - The path, from the repo root.
 */
function isModulePath(filePath: string): boolean {
  return MODULE_EXTENSIONS.some((extension) => filePath.endsWith(extension));
}

/**
 * Say whether two versions of a module differ only in where their named
 * imports come from: both exist, the lexer reads both, and they bind the
 * same names and match with those imports taken out.
 */
function isSameApartFromSources(params: {
  /** It now, or `undefined` when it's gone. @example `{ bindings, rest }` */
  after: ImportSplit | undefined;

  /** It before, or `undefined` when it wasn't there. @example undefined */
  before: ImportSplit | undefined;
}): boolean {
  const { after, before } = params;

  if (after === undefined || before === undefined) {
    return false;
  }

  return (
    after.rest === before.rest &&
    after.bindings.join("\n") === before.bindings.join("\n")
  );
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
