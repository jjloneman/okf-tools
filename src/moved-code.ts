/*
 * Whether a name a cited module now imports from another module still
 * names the code it did, judged by the module it now comes from holding
 * only code the module it came from held.
 *
 * - Only a relative specifier is followed, to the files TypeScript would
 *   try, so a name that moves between packages or through an import alias
 *   still counts as changed.
 *
 * - Code is compared a line at a time, trimmed, with comments, blank lines,
 *   named imports and a leading `export` left out, so a moved function that
 *   gains a doc comment or an `export` still matches.
 */
import path from "node:path";

import { IMPORTS_PLACEHOLDER, splitImports } from "./import-split.ts";

/** The extensions of the files whose imports are read. */
export const MODULE_EXTENSIONS: readonly string[] = [
  ".cjs",
  ".cts",
  ".js",
  ".mjs",
  ".mts",
  ".ts",
];

/** A line that holds only a comment, or the inside of a block comment. */
const COMMENT_LINE = /^(?:\/\/|\/\*|\*)/u;

/** The `export` before a declaration, and `default` after it. */
const EXPORT_PREFIX = /^export\s+(?:default\s+)?/u;

/** A specifier that names a file relative to the module importing it. */
const RELATIVE_SPECIFIER = /^\.\.?\//u;

/**
 * The TypeScript extension a JavaScript one in a specifier stands for, as
 * TypeScript resolves `./a.js` to `./a.ts`.
 */
const SOURCE_EXTENSIONS: ReadonlyMap<string, string> = new Map([
  [".cjs", ".cts"],
  [".js", ".ts"],
  [".mjs", ".mts"],
]);

/**
 * The files TypeScript tries, in order, for a specifier with no extension:
 * the file, then the folder's index.
 */
const SUFFIXES: readonly string[] = [".ts", ".js", "/index.ts", "/index.js"];

/**
 * Say whether a moved name's new module holds only code the module it came
 * from held: every code line of `now` was a line of `before`, or say `false`
 * when either can't be read.
 *
 * - A module that held other code before the move fails, since a line-by-line
 *   comparison can't tell which of its code the name now names.
 */
export function isMovedCode(params: {
  /**
   * The module the name came from, at the earlier commit.
   *
   * @example "export const a = 1;"
   */
  before: string | undefined;

  /**
   * The module the name comes from now, at the later commit.
   *
   * @example "export const a = 1;"
   */
  now: string | undefined;
}): boolean {
  const { before, now } = params;
  const nowLines = listCodeLines(now);
  const beforeLines = listCodeLines(before);

  if (nowLines === undefined || beforeLines === undefined) {
    return false;
  }

  const known = new Set(beforeLines);

  return nowLines.every((line) => known.has(line));
}

/**
 * List the paths from the repo root a specifier may name, in the order
 * TypeScript tries them, or say `undefined` when there's none, or it isn't
 * relative, or it leaves the repo.
 */
export function listModulePaths(params: {
  /** The importing module's path from the repo root. @example "src/a.ts" */
  from: string;

  /**
   * The specifier, as the import names it, or `undefined` when there's none.
   *
   * @example "./b.js"
   */
  specifier: string | undefined;
}): string[] | undefined {
  const { from, specifier } = params;

  if (
    specifier === undefined ||
    !RELATIVE_SPECIFIER.test(specifier) ||
    specifier.includes("\n")
  ) {
    return undefined;
  }

  const resolved = path.posix.normalize(
    path.posix.join(path.posix.dirname(from), specifier)
  );

  if (resolved === ".." || resolved.startsWith("../")) {
    return undefined;
  }

  const extension = path.posix.extname(resolved);
  const source = SOURCE_EXTENSIONS.get(extension);

  if (source !== undefined) {
    return [`${resolved.slice(0, -extension.length)}${source}`, resolved];
  }

  return MODULE_EXTENSIONS.includes(extension)
    ? [resolved]
    : SUFFIXES.map((suffix) => `${resolved}${suffix}`);
}

/**
 * List a module's code lines, trimmed, with comments, blank lines, named
 * imports and a leading `export` left out, or say `undefined` when there's
 * no text or the lexer can't read it.
 *
 * @param text - The module's text, or `undefined` when it isn't there.
 */
function listCodeLines(text: string | undefined): string[] | undefined {
  const split = text === undefined ? undefined : splitImports(text);

  if (split === undefined) {
    return undefined;
  }

  return split.rest
    .replaceAll(IMPORTS_PLACEHOLDER, "\n")
    .split("\n")
    .map((line) => line.trim().replace(EXPORT_PREFIX, ""))
    .filter((line) => line !== "" && !COMMENT_LINE.test(line));
}
