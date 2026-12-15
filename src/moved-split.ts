/*
 * Whether a group of modules that names moved between, such as a module
 * split into several, holds the same code at two commits, split
 * differently between them, so a name a cited module now imports from
 * another of them still names the code it did.
 *
 * - Every module must be whole top-level declarations, each with the
 *   comments before it, and nothing else: no side-effect import, no
 *   re-export, no `export default`, no statement and no declaration that
 *   runs code as it loads, by `readDeclarations`, so loading one module of
 *   the group rather than another runs nothing but the imports, whose order
 *   `import-only.ts` compares.
 *
 * - Every declaration of the group at the earlier commit must be found
 *   exactly once at the later one, and nothing else, token for token apart
 *   from layout, comments included, as `readLayoutTokens` reads them;
 *   `export` may be added to one, since a private helper moved out must be
 *   exported to be used, but not taken off.
 *
 * - Only each module's header comment is left out, as `readDeclarations`
 *   tells it, since a new module gets its own header.
 *
 * - Every name a declaration uses must mean the same where it went as where
 *   it came from: the same declaration of the group, the same name imported
 *   from the same file, or nothing the module declares or imports.
 *
 * - Their order isn't compared, since a linter may sort the declarations a
 *   split moves, and inert declarations run nothing in any order.
 */

import {
  type Chunk,
  KEY_SEPARATOR,
  type NamedImport,
  readDeclarations,
} from "./module-chunks.ts";
import { listModulePaths, type ModuleText } from "./moved-code.ts";

/**
 * What a name imported from a group of modules means at one commit, or
 * `undefined` when it can't be told.
 */
export type SplitResolver = (params: {
  /** The name the import takes. @example "helper" */
  imported: string;

  /**
   * The paths the module it's imported from may be at, in the order
   * TypeScript tries them.
   *
   * @example `["src/lib/a.ts"]`
   */
  paths: readonly string[];

  /** The commit it's read at. @example "after" */
  side: SplitSide;
}) => string | undefined;

/** The name a namespace import takes, as `readBinding` reads it. */
const NAMESPACE = "*";

/** A module of the group, read at one commit. */
export type SplitModule = {
  /** Its declarations, in order. @example `[{ key, name: "run", … }]` */
  chunks: readonly Chunk[];

  /** Its path from the repo root. @example "src/lib/a.ts" */
  filePath: string;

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
};

/** Which of the two commits a module is read at. */
export type SplitSide = "after" | "before";

/** A declaration and the module it's in. */
type Placed = {
  /** The declaration. @example `{ isExported, key, name: "run", uses }` */
  chunk: Chunk;

  /** The module. @example `{ chunks, filePath, imports }` */
  module: SplitModule;
};

/**
 * Say whether a group of modules holds the same code at two commits, split
 * differently between them, and if so give what a name imported from one
 * of them means at either commit, or say `undefined` when it doesn't or
 * can't be told.
 *
 * - A module missing at a commit is read as holding nothing there.
 */
export function judgeSplit(params: {
  /**
   * Each module of the group at the later commit.
   *
   * @example `[{ filePath: "src/b.ts", text: "export const b = 1;" }]`
   */
  after: readonly ModuleText[];

  /**
   * Each module of the group at the earlier commit.
   *
   * @example `[{ filePath: "src/a.ts", text: "export const b = 1;" }]`
   */
  before: readonly ModuleText[];
}): SplitResolver | undefined {
  const sides = {
    after: readSide(params.after),
    before: readSide(params.before),
  };

  if (sides.after === undefined || sides.before === undefined) {
    return undefined;
  }

  const found = matchChunks({ after: sides.after, before: sides.before });

  if (found === undefined) {
    return undefined;
  }

  const read = { after: sides.after, before: sides.before };
  const resolve: SplitResolver = ({ imported, paths, side }) =>
    resolveImport({ imported, modules: read[side], paths });

  // A declaration found at both commits has the same tokens, so it uses
  // the same names.
  for (const { after, before } of found) {
    for (const name of before.chunk.uses) {
      const was = resolveName({
        module: before.module,
        modules: read.before,
        name,
      });
      const is = resolveName({
        module: after.module,
        modules: read.after,
        name,
      });

      if (was === undefined || was !== is) {
        return undefined;
      }
    }
  }

  return resolve;
}

/**
 * Read a module of the group, or say `undefined` when it isn't whole
 * declarations or can't be read; one missing holds nothing.
 */
export function readModule(
  params: {
    /**
     * Whether a declaration that runs code as its module loads, such as
     * `const a = new Set([1]);`, fails the module.
     *
     * @example true
     */
    isInertRequired: boolean;
  } & ModuleText
): SplitModule | undefined {
  const { filePath, isInertRequired, text } = params;

  if (text === undefined) {
    return { chunks: [], filePath, imports: new Map() };
  }

  const read = readDeclarations({ isInertRequired, text });

  return read === undefined ? undefined : { ...read, filePath };
}

/**
 * Say what a name imported from a file means at one commit: a declaration
 * of the group, or the name from that file, or `undefined` when two of the
 * group's modules could be the file.
 */
export function resolveImport(params: {
  /** The name the import takes. @example "helper" */
  imported: string;

  /**
   * The group's modules at that commit.
   *
   * @example `[{ chunks, filePath, imports }]`
   */
  modules: readonly SplitModule[];

  /** The paths the file may be at. @example `["src/b.ts"]` */
  paths: readonly string[];
}): string | undefined {
  const { imported, modules, paths } = params;
  const found = modules.filter(
    ({ chunks, filePath }) => paths.includes(filePath) && chunks.length > 0
  );

  if (found.length > 1) {
    return undefined;
  }

  const [module] = found;

  if (module === undefined) {
    return `file ${paths.join(" ")} ${imported}`;
  }

  // A namespace names the whole module, so it means the same only while it
  // names the same one.
  if (imported === NAMESPACE) {
    return `namespace ${module.filePath}`;
  }

  const declared = module.chunks.filter(
    ({ isExported, name }) => isExported && name === imported
  );

  return declared.length === 0
    ? `missing ${imported}`
    : `declared ${declared.map(({ key }) => key).join(KEY_SEPARATOR)}`;
}

/**
 * Find each declaration of the group at the earlier commit at the later one,
 * or say `undefined` when one isn't found exactly once, something else is
 * there, or an `export` was taken off.
 *
 * - Their order isn't compared: a module of declarations alone runs nothing
 *   but their initializers, and one read before it's set throws as the
 *   module loads.
 */
function matchChunks(params: {
  /**
   * The modules at the later commit.
   *
   * @example `[{ chunks, filePath, imports }]`
   */
  after: readonly SplitModule[];

  /**
   * The modules at the earlier commit.
   *
   * @example `[{ chunks, filePath, imports }]`
   */
  before: readonly SplitModule[];
}):
  | {
      /** Where it is at the later commit. @example `{ chunk, module }` */
      after: Placed;

      /** Where it was at the earlier commit. @example `{ chunk, module }` */
      before: Placed;
    }[]
  | undefined {
  const index = (
    modules: readonly SplitModule[]
  ): Map<string, Placed> | undefined => {
    const found = new Map<string, Placed>();

    for (const module of modules) {
      for (const chunk of module.chunks) {
        if (found.has(chunk.key)) {
          return undefined;
        }

        found.set(chunk.key, { chunk, module });
      }
    }

    return found;
  };
  const was = index(params.before);
  const is = index(params.after);

  if (was === undefined || is?.size !== was.size) {
    return undefined;
  }

  const pairs = [];

  for (const [key, after] of is) {
    const before = was.get(key);

    if (
      before === undefined ||
      (before.chunk.isExported && !after.chunk.isExported)
    ) {
      return undefined;
    }

    pairs.push({ after, before });
  }

  return pairs;
}

/**
 * Read every module of the group at one commit, or say `undefined` when
 * any isn't whole declarations.
 */
function readSide(modules: readonly ModuleText[]): SplitModule[] | undefined {
  const read: SplitModule[] = [];

  for (const module of modules) {
    const split = readModule({ ...module, isInertRequired: true });

    if (split === undefined) {
      return undefined;
    }

    read.push(split);
  }

  return read;
}

/**
 * Say what a name a declaration uses means in its module at one commit,
 * or `undefined` when it can't be told.
 */
function resolveName(params: {
  /**
   * The module the declaration is in.
   *
   * @example `{ chunks, filePath, imports }`
   */
  module: SplitModule;

  /**
   * The group's modules at that commit.
   *
   * @example `[{ chunks, filePath, imports }]`
   */
  modules: readonly SplitModule[];

  /** The name. @example "helper" */
  name: string;
}): string | undefined {
  const { module, modules, name } = params;
  const imported = module.imports.get(name);

  if (imported !== undefined) {
    const paths = listModulePaths({
      from: module.filePath,
      specifier: imported.specifier,
    });

    return paths === undefined
      ? `package ${imported.specifier} ${imported.imported}`
      : resolveImport({ imported: imported.imported, modules, paths });
  }

  const declared = module.chunks.filter((chunk) => chunk.name === name);

  return declared.length === 0
    ? "none"
    : `declared ${declared.map(({ key }) => key).join(KEY_SEPARATOR)}`;
}
