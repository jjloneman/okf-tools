/*
 * What each module of inert declarations loads, at each commit of a
 * comparison, so a caller's import order can be read through it: loading it
 * runs nothing else.
 *
 * - Each module read is read at both commits, and so is each module an
 *   inert one loads, in up to `MAX_LOAD_ROUNDS` rounds, so both sides read
 *   through the same modules.
 *
 * - A module read at only one commit gives no loads, so it stands as itself
 *   on both sides, which can only note a record.
 */

import { readDeclarations } from "./module-chunks.ts";
import { listModulePaths, readModuleKey } from "./moved-code.ts";

/** Two commits a cited module is compared at. */
export type Comparison = {
  /** The later commit, by hash or `HEAD`. @example "HEAD" */
  after: string;

  /** The earlier commit, by hash. @example "5e6f7a8b…" */
  before: string;
};

/**
 * The modules each module of inert declarations loads, in the order they
 * run, as `readModuleKey` names them, by its path, at each commit.
 */
export type ModuleLoads = {
  /** At the later commit. @example `new Map([["src/b.ts", ["src/c.ts"]]])` */
  after: ReadonlyMap<string, readonly string[]>;

  /** At the earlier commit. @example `new Map([["src/a.ts", []]])` */
  before: ReadonlyMap<string, readonly string[]>;
};

/**
 * The most rounds the modules inert modules load are read in, each one
 * `git cat-file --batch`, so a deep tree can't keep it reading; a chain
 * deeper reads as unread on both sides, which can only note a record.
 */
const MAX_LOAD_ROUNDS = 8;

/** Name the two commits of a comparison, as `<before> <after>`. */
export function comparisonKey(comparison: Comparison): string {
  return `${comparison.before} ${comparison.after}`;
}

/**
 * Read what each module of inert declarations loads, at both commits of
 * each comparison, by `comparisonKey`, first reading the chains they load.
 */
export function readComparisonLoads(params: {
  /**
   * The comparisons, by `comparisonKey`.
   *
   * @example `new Map([["5e6f7a8b… HEAD", { after: "HEAD", before }]])`
   */
  comparisons: ReadonlyMap<string, Comparison>;

  /**
   * Read files at commits into `texts`, each once, or say why git couldn't.
   *
   * @example `read(["HEAD:src/b.ts"])`
   */
  read: (names: readonly string[]) => string | undefined;

  /**
   * Each module's text, by `<commit>:<path>`, which `read` adds to.
   *
   * @example `new Map([["HEAD:src/b.ts", "export const b = 1;"]])`
   */
  texts: ReadonlyMap<string, string | undefined>;
}): Map<string, ModuleLoads> {
  const { comparisons, read, texts } = params;

  readLoadChains({ comparisons: [...comparisons.values()], read, texts });

  return new Map(
    [...comparisons].map(([key, { after, before }]) => [
      key,
      {
        after: readLoads({ commit: after, other: before, texts }),
        before: readLoads({ commit: before, other: after, texts }),
      },
    ])
  );
}

/**
 * Read, at both commits of each comparison, each module read at either,
 * and each module a module of inert declarations loads, in up to
 * `MAX_LOAD_ROUNDS` rounds, so both sides' import orders are read through
 * the same modules, as far down as the inert modules go.
 *
 * - A module git couldn't read, or one past the last round, is read at
 *   neither commit, so it stands as itself on both sides.
 */
function readLoadChains(params: {
  /** The comparisons. @example `[{ after: "HEAD", before: "5e6f7a8b…" }]` */
  comparisons: readonly Comparison[];

  /**
   * Read files at commits into `texts`, each once, or say why git couldn't.
   *
   * @example `read(["HEAD:src/b.ts"])`
   */
  read: (names: readonly string[]) => string | undefined;

  /**
   * Each module's text, by `<commit>:<path>`.
   *
   * @example `new Map([["HEAD:src/b.ts", "export const b = 1;"]])`
   */
  texts: ReadonlyMap<string, string | undefined>;
}): void {
  const { comparisons, read, texts } = params;

  for (let round = 0; round < MAX_LOAD_ROUNDS; round += 1) {
    const names = [...texts].flatMap(([name, text]) => {
      const colon = name.indexOf(":");
      const commit = name.slice(0, colon);
      const filePath = name.slice(colon + 1);
      const commits = comparisons
        .filter(({ after, before }) => commit === after || commit === before)
        .flatMap(({ after, before }) => [after, before]);
      const loaded =
        text === undefined
          ? []
          : (readDeclarations({ isInertRequired: true, text })?.order ?? []);

      return [
        filePath,
        ...loaded.flatMap(
          (specifier) => listModulePaths({ from: filePath, specifier }) ?? []
        ),
      ].flatMap((loadedPath) => commits.map((each) => `${each}:${loadedPath}`));
    });
    const unread = names.filter((name) => !texts.has(name));

    if (unread.length === 0 || read(unread) !== undefined) {
      return;
    }
  }
}

/**
 * Read what each module read at a commit loads, for those that are whole
 * inert declarations, by its path.
 */
function readLoads(params: {
  /** The commit. @example "HEAD" */
  commit: string;

  /**
   * The comparison's other commit, at which a module must have been read
   * too, so both sides are read through the same modules.
   *
   * @example "5e6f7a8b…"
   */
  other: string;

  /**
   * Each module's text, by `<commit>:<path>`.
   *
   * @example `new Map([["HEAD:src/b.ts", "export const b = 1;"]])`
   */
  texts: ReadonlyMap<string, string | undefined>;
}): Map<string, readonly string[]> {
  const { commit, other, texts } = params;
  const prefix = `${commit}:`;
  const loads = new Map<string, readonly string[]>();

  for (const [name, text] of texts) {
    const isBothRead =
      name.startsWith(prefix) &&
      texts.has(`${other}:${name.slice(prefix.length)}`);
    const read =
      isBothRead && text !== undefined
        ? readDeclarations({ isInertRequired: true, text })
        : undefined;

    if (read !== undefined) {
      const filePath = name.slice(prefix.length);

      loads.set(
        filePath,
        read.order.map((specifier) => readModuleKey({ filePath, specifier }))
      );
    }
  }

  return loads;
}
