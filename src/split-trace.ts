/*
 * Where each declaration of a group of modules is, unchanged, at the other
 * of two commits, so a record's cited modules can each be judged by the
 * declarations it holds, whatever else the group changed.
 *
 * - A declaration is unchanged when it has the same tokens apart from
 *   layout, its comments included, and each name it uses means the same;
 *   `export` may be added to it, but not taken off.
 *
 * - A name means the same when it's the same declaration of the group, the
 *   same name imported from the same file or package, or nothing the module
 *   declares or imports. Only the name is followed, not what its declaration
 *   uses in turn, as an edit to a file a cited one imports isn't.
 *
 * - A declaration more than one module holds is in each of them, so a copy
 *   elsewhere in the group costs none its match.
 *
 * - A module that isn't whole declarations, by `readDeclarations`, holds
 *   none here, so nothing is found in it; whether one runs code as it loads
 *   isn't asked, since a record rests on what the code says.
 *
 * - `moved-split.ts` asks more of a whole group, for a caller whose imports
 *   run the modules.
 */

import { type Chunk, KEY_SEPARATOR } from "./module-chunks.ts";
import { listModulePaths, type ModuleText } from "./moved-code.ts";
import { readModule, resolveImport, type SplitModule } from "./moved-split.ts";

/** Where each declaration of a group is at the other of two commits. */
export type SplitTrace = {
  /**
   * Each declaration at the later commit, with where it was.
   *
   * @example `[{ filePath: "src/b.ts", name: "run", sameIn: ["src/a.ts"] }]`
   */
  after: readonly TracedDeclaration[];

  /**
   * Each declaration at the earlier commit, with where it is.
   *
   * @example `[{ filePath: "src/a.ts", name: "run", sameIn: ["src/b.ts"] }]`
   */
  before: readonly TracedDeclaration[];
};

/** A declaration at one commit, and the modules that hold it at the other. */
export type TracedDeclaration = {
  /** The module it's in. @example "src/b.ts" */
  filePath: string;

  /** The name it declares, or `undefined` for comments alone. @example "run" */
  name: string | undefined;

  /**
   * The modules that hold it, unchanged, at the other commit, or none.
   *
   * @example `["src/a.ts"]`
   */
  sameIn: readonly string[];
};

/** A declaration and the module it's in. */
type Placed = {
  /** The declaration. @example `{ isExported, key, name: "run", uses }` */
  chunk: Chunk;

  /** The module. @example `{ chunks, filePath, imports }` */
  module: SplitModule;
};

/**
 * Trace each declaration of a group of modules between two commits.
 *
 * - A module missing at a commit is read as holding nothing there.
 */
export function traceSplit(params: {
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
}): SplitTrace {
  const modules = {
    after: readModules(params.after),
    before: readModules(params.before),
  };
  const placed = {
    after: listPlaced(modules.after),
    before: listPlaced(modules.before),
  };
  const isSame = (pair: {
    /** It at the later commit. @example `{ chunk, module }` */
    after: Placed;

    /** It at the earlier commit. @example `{ chunk, module }` */
    before: Placed;
  }): boolean => {
    const { after, before } = pair;

    // Both have the same tokens, so they use the same names.
    return (
      after.chunk.key === before.chunk.key &&
      (after.chunk.isExported || !before.chunk.isExported) &&
      before.chunk.uses.every((name) => {
        const is = listMeanings({
          module: after.module,
          modules: modules.after,
          name,
        });

        return listMeanings({
          module: before.module,
          modules: modules.before,
          name,
        }).some((meaning) => is.includes(meaning));
      })
    );
  };

  return {
    after: placed.after.map((after) =>
      describePlaced({
        here: after,
        there: placed.before.filter((before) => isSame({ after, before })),
      })
    ),
    before: placed.before.map((before) =>
      describePlaced({
        here: before,
        there: placed.after.filter((after) => isSame({ after, before })),
      })
    ),
  };
}

/** Say where a declaration is, and where it is at the other commit. */
function describePlaced(params: {
  /** The declaration. @example `{ chunk, module }` */
  here: Placed;

  /** It at the other commit. @example `[{ chunk, module }]` */
  there: readonly Placed[];
}): TracedDeclaration {
  const { here, there } = params;

  return {
    filePath: here.module.filePath,
    name: here.chunk.name,
    sameIn: there.map(({ module }) => module.filePath),
  };
}

/**
 * List what a name a declaration uses means in its module at one commit:
 * the file it's imported from, the declaration it names, or both.
 */
function listMeanings(params: {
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
}): string[] {
  const { module, modules, name } = params;
  const from = module.imports.get(name);

  if (from === undefined) {
    const declared = module.chunks.filter((chunk) => chunk.name === name);

    return [
      declared.length === 0
        ? "none"
        : `declared ${declared.map(({ key }) => key).join(KEY_SEPARATOR)}`,
    ];
  }

  const { imported, specifier } = from;
  const paths = listModulePaths({ from: module.filePath, specifier });

  if (paths === undefined) {
    return [`package ${specifier} ${imported}`];
  }

  const resolved = resolveImport({ imported, modules, paths });

  return [
    `file ${paths.join(" ")} ${imported}`,
    ...(resolved?.startsWith("declared ") === true ? [resolved] : []),
  ];
}

/** List each module's declarations. @param modules - The modules. */
function listPlaced(modules: readonly SplitModule[]): Placed[] {
  return modules.flatMap((module) =>
    module.chunks.map((chunk) => ({ chunk, module }))
  );
}

/**
 * Read each module that's whole declarations at one commit.
 *
 * @param modules - The modules, with their texts there.
 */
function readModules(modules: readonly ModuleText[]): SplitModule[] {
  return modules.flatMap((module) => {
    const read = readModule({ ...module, isInertRequired: false });

    return read === undefined ? [] : [read];
  });
}
