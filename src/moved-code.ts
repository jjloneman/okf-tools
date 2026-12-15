/*
 * Whether a name a cited module now imports from another module still
 * names the code it did, judged by the module it comes from now being the
 * module it came from, moved whole.
 *
 * - The two modules must match with their named imports taken out, token
 *   for token apart from layout, by `haveSameCode`, comments included, so
 *   no line can be dropped, reordered or recombined unseen.
 *
 * - Every module either one imports from, named imports, side-effect
 *   imports and re-exports alike, must be the same file, each resolved from
 *   its own module's folder, in the same order, so a relative path left as
 *   it was in a module that moved folders counts.
 *
 * - A module with a dynamic `import()` or `import.meta` fails, since either
 *   can mean something else from another folder.
 *
 * - Only a relative specifier is followed, to the files TypeScript would
 *   try, so a name that moves between packages or through an import alias
 *   still counts as changed.
 */

import path from "node:path";

import { haveSameCode, splitImports } from "./import-split.ts";

/** A module's path from the repo root and its text. */
export type ModuleText = {
  /** Its path from the repo root. @example "src/lib/a.ts" */
  filePath: string;

  /** Its text, or `undefined` when it isn't there. @example undefined */
  text: string | undefined;
};

/** The extensions of the files whose imports are read. */
export const MODULE_EXTENSIONS: readonly string[] = [
  ".cjs",
  ".cts",
  ".js",
  ".mjs",
  ".mts",
  ".ts",
];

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

/** Slashes at the end of a path, which `path.posix.normalize` keeps. */
const TRAILING_SLASHES = /\/+$/u;

/** What joins the paths a module's key holds, which no path holds. */
export const MODULE_KEY_SEPARATOR = "\u0000";

/**
 * Say whether a path names a JavaScript or TypeScript module.
 *
 * @param filePath - The path, from the repo root.
 */
export function isModulePath(filePath: string): boolean {
  return MODULE_EXTENSIONS.some((extension) => filePath.endsWith(extension));
}

/**
 * Say whether a moved name's new module is its old module moved whole: the
 * same text apart from where its named imports come from, the same names
 * bound, and every import naming the same file in the same order, or say
 * `false` when either can't be read.
 */
export function isMovedModule(params: {
  /**
   * The module the name came from, at the earlier commit.
   *
   * @example `{ filePath: "src/a.ts", text: "export const a = 1;" }`
   */
  before: ModuleText;

  /**
   * The module the name comes from now, at the later commit.
   *
   * @example `{ filePath: "src/lib/a.ts", text: "export const a = 1;" }`
   */
  now: ModuleText;
}): boolean {
  const { before, now } = params;
  const was = before.text === undefined ? undefined : splitImports(before.text);
  const is = now.text === undefined ? undefined : splitImports(now.text);

  if (
    was === undefined ||
    is === undefined ||
    !was.isStaticOnly ||
    !is.isStaticOnly ||
    !haveSameCode({ after: is, before: was })
  ) {
    return false;
  }

  const wasTargets = listTargets({
    from: before.filePath,
    specifiers: [...was.order, ...was.sources],
  });
  const isTargets = listTargets({
    from: now.filePath,
    specifiers: [...is.order, ...is.sources],
  });

  return wasTargets !== undefined && wasTargets === isTargets;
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

  const resolved = path.posix
    .normalize(path.posix.join(path.posix.dirname(from), specifier))
    .replace(TRAILING_SLASHES, "");

  if (resolved === "." || resolved === ".." || resolved.startsWith("../")) {
    return undefined;
  }

  const extension = path.posix.extname(resolved);
  const source = SOURCE_EXTENSIONS.get(extension);

  if (source !== undefined) {
    return [`${resolved.slice(0, -extension.length)}${source}`, resolved];
  }

  return extension === ""
    ? SUFFIXES.map((suffix) => `${resolved}${suffix}`)
    : [resolved];
}

/**
 * Name the file a module's import loads, as the paths it may be at joined
 * by `MODULE_KEY_SEPARATOR`, or as the specifier itself when it isn't
 * relative.
 *
 * @example `readModuleKey({ filePath: "src/a.ts", specifier: "./b.ts" })`
 */
export function readModuleKey(params: {
  /** The importing module's path from the repo root. @example "src/a.ts" */
  filePath: string;

  /** The specifier. @example "./b.ts" */
  specifier: string;
}): string {
  const { filePath, specifier } = params;

  return (
    listModulePaths({ from: filePath, specifier })?.join(
      MODULE_KEY_SEPARATOR
    ) ?? `specifier:${specifier}`
  );
}

/**
 * List the files specifiers name, as one line each: the paths a relative
 * one may name, or the specifier itself after `package:`, or say
 * `undefined` when one leaves the repo.
 */
function listTargets(params: {
  /** The importing module's path from the repo root. @example "src/a.ts" */
  from: string;

  /** The specifiers, as the imports name them. @example `["./b.js"]` */
  specifiers: readonly string[];
}): string | undefined {
  const { from, specifiers } = params;
  const targets: string[] = [];

  for (const specifier of specifiers) {
    if (!RELATIVE_SPECIFIER.test(specifier)) {
      targets.push(`package:${specifier}`);

      continue;
    }

    const paths = listModulePaths({ from, specifier });

    if (paths === undefined) {
      return undefined;
    }

    targets.push(paths.join(" "));
  }

  return targets.join("\n");
}
