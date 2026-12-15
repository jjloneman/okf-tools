/*
 * Which names a cited module now imports from another module still name the
 * code they did, read from git: a name whose module was moved whole, by
 * `isMovedModule`, or one that moved within a group of modules that holds
 * the same code, split differently, by `judgeSplit`.
 *
 * - The names moved between two commits join the modules they moved
 *   between into groups, so an edit to one group's modules doesn't cost
 *   another group its names.
 *
 * - Each group takes in the other modules the split needs, and is judged,
 *   by `group-closure.ts`.
 *
 * - Every module read that's whole inert declarations gives the modules it
 *   loads, by `readComparisonLoads`, so a caller's import order can be read
 *   through it.
 */

import type { SplitResolver } from "./moved-split.ts";
import type { Outcome } from "./outcome.ts";

import { judgeClosed, makeModuleReader } from "./group-closure.ts";
import {
  type Comparison,
  comparisonKey,
  type ModuleLoads,
  readComparisonLoads,
} from "./module-loads.ts";
import { isMovedModule, type ModuleText } from "./moved-code.ts";

/** A name a cited module imports from another module at the later commit. */
export type Move = {
  /**
   * The paths the module it came from may be at, in the order TypeScript
   * tries them.
   *
   * @example `["src/a.ts"]`
   */
  from: readonly string[];

  /**
   * The name it imports, `default` for a default import and `*` for a
   * namespace.
   *
   * @example "helper"
   */
  imported: string;

  /**
   * The paths the module it comes from now may be at, in that order.
   *
   * @example `["src/lib/a.ts"]`
   */
  to: readonly string[];
} & Comparison;

/** Which moved names still name the code they did. */
export type MoveVerdicts = {
  /**
   * The moves whose name still names the code it did.
   *
   * @example `new Set([move])`
   */
  kept: ReadonlySet<Move>;

  /**
   * What each module read that's whole inert declarations loads, at each
   * commit, by `comparisonKey`.
   *
   * @example `new Map([["5e6f7a8b… HEAD", { after, before }]])`
   */
  loads: ReadonlyMap<string, ModuleLoads>;
};

/** The moved names compared at one pair of commits. */
type ComparisonMoves = {
  /** The first of them, which names the commits. @example move */
  first: Move;

  /** Each of them. @example `[move]` */
  split: Move[];
};

/**
 * Judge which moved names still name the code they did, reading each
 * module from git, or say why git couldn't read them.
 */
export function judgeMoves(params: {
  /**
   * The moved names.
   *
   * @example `[{ after: "HEAD", before, from, imported, to }]`
   */
  moves: readonly Move[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): Outcome<MoveVerdicts> {
  const { moves, repoRoot } = params;
  const { read, texts } = makeModuleReader(repoRoot);
  const failure = read(
    moves.flatMap(({ after, before, from, to }) => [
      ...from.map((filePath) => `${before}:${filePath}`),
      ...to.map((filePath) => `${after}:${filePath}`),
    ])
  );

  if (failure !== undefined) {
    return { isOk: false, reason: failure };
  }

  const kept = new Set(moves.filter((move) => isMoveKept({ move, texts })));
  const byComparison = new Map<string, ComparisonMoves>();

  for (const move of moves) {
    const key = comparisonKey(move);
    const entry = byComparison.get(key);

    if (kept.has(move)) {
      continue;
    }

    if (entry === undefined) {
      byComparison.set(key, { first: move, split: [move] });
    } else {
      entry.split.push(move);
    }
  }

  for (const { first, split } of byComparison.values()) {
    for (const group of groupModules({
      comparison: first,
      moves: split,
      texts,
    })) {
      const judged = judgeClosed({ comparison: first, group, read, texts });

      if (judged === undefined) {
        continue;
      }

      const { paths, resolve } = judged;

      for (const move of split) {
        if (isSplitKept({ move, paths, resolve, texts })) {
          kept.add(move);
        }
      }
    }
  }

  const comparisons = new Map(moves.map((move) => [comparisonKey(move), move]));

  const loads = readComparisonLoads({ comparisons, read, texts });

  return { isOk: true, value: { kept, loads } };
}

/**
 * Join the modules each move's name moved between into groups, each module
 * read at the one path it's at; a move whose module can't be told joins
 * none.
 */
function groupModules(params: {
  /** The two commits. @example `{ after: "HEAD", before: "5e6f7a8b…" }` */
  comparison: Comparison;

  /**
   * The moved names.
   *
   * @example `[{ after: "HEAD", before, from, imported, to }]`
   */
  moves: readonly Move[];

  /**
   * Each module's text, by `<commit>:<path>`.
   *
   * @example `new Map([["HEAD:src/b.ts", "export const b = 1;"]])`
   */
  texts: ReadonlyMap<string, string | undefined>;
}): Set<string>[] {
  const { comparison, moves, texts } = params;
  const groupOf = new Map<string, Set<string>>();

  for (const move of moves) {
    const from = readOnly({
      commit: comparison.before,
      paths: move.from,
      texts,
    });
    const to = readOnly({ commit: comparison.after, paths: move.to, texts });

    if (from === undefined || to === undefined) {
      continue;
    }

    const joined = new Set([
      ...(groupOf.get(from.filePath) ?? [from.filePath]),
      ...(groupOf.get(to.filePath) ?? [to.filePath]),
    ]);

    for (const filePath of joined) {
      groupOf.set(filePath, joined);
    }
  }

  return [...new Set(groupOf.values())];
}

/**
 * Say whether a moved name's new module is its old module moved whole, by
 * `isMovedModule`, reading each module at the one path it's at, so a
 * specifier that could name two files fails.
 */
function isMoveKept(params: {
  /**
   * The moved name.
   *
   * @example `{ after: "HEAD", before, from, imported, to }`
   */
  move: Move;

  /**
   * Each module's text, by `<commit>:<path>`.
   *
   * @example `new Map([["HEAD:src/lib/a.ts", "export const a = 1;"]])`
   */
  texts: ReadonlyMap<string, string | undefined>;
}): boolean {
  const { move, texts } = params;
  const before = readOnly({ commit: move.before, paths: move.from, texts });
  const now = readOnly({ commit: move.after, paths: move.to, texts });

  return (
    before !== undefined && now !== undefined && isMovedModule({ before, now })
  );
}

/**
 * Say whether a moved name names the same declaration of its group at both
 * commits, and was imported from a module of the group.
 */
function isSplitKept(params: {
  /**
   * The moved name.
   *
   * @example `{ after: "HEAD", before, from, imported, to }`
   */
  move: Move;

  /** The group's paths. @example `new Set(["src/a.ts", "src/b.ts"])` */
  paths: ReadonlySet<string>;

  /** What a name imported from the group means. @example resolve */
  resolve: SplitResolver;

  /**
   * Each module's text, by `<commit>:<path>`.
   *
   * @example `new Map([["HEAD:src/b.ts", "export const b = 1;"]])`
   */
  texts: ReadonlyMap<string, string | undefined>;
}): boolean {
  const { move, paths, resolve, texts } = params;
  const from = readOnly({ commit: move.before, paths: move.from, texts });

  if (from === undefined || !paths.has(from.filePath)) {
    return false;
  }

  const was = resolve({
    imported: move.imported,
    paths: move.from,
    side: "before",
  });
  const is = resolve({
    imported: move.imported,
    paths: move.to,
    side: "after",
  });

  return was !== undefined && was.startsWith("declared ") && was === is;
}

/**
 * Read a module at the one path of several it's at, at a commit, or say
 * `undefined` when it's at none or more than one.
 */
function readOnly(params: {
  /** The commit. @example "HEAD" */
  commit: string;

  /** The paths it may be at. @example `["src/b.ts", "src/b.js"]` */
  paths: readonly string[];

  /**
   * Each module's text, by `<commit>:<path>`.
   *
   * @example `new Map([["HEAD:src/b.ts", "export const b = 1;"]])`
   */
  texts: ReadonlyMap<string, string | undefined>;
}): ModuleText | undefined {
  const { commit, paths, texts } = params;
  const found = paths.flatMap((filePath) => {
    const text = texts.get(`${commit}:${filePath}`);

    return text === undefined ? [] : [{ filePath, text }];
  });

  return found.length === 1 ? found[0] : undefined;
}
