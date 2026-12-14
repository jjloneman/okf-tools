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
 * - A group takes in each module one of its modules imports that's at only
 *   one of the two commits, in up to `MAX_CLOSURE_ROUNDS` rounds, so a
 *   split's new module that only another new module imports is read too,
 *   and so is a module a split deleted.
 *
 * - Every module read at a commit that's whole inert declarations, by
 *   `readDeclarations`, gives the modules it loads, so a caller's import
 *   order can be read through it: loading it runs nothing else. Each module
 *   read is read at both commits, and so is each module an inert one loads,
 *   in up to `MAX_LOAD_ROUNDS` rounds, so both sides read through the same
 *   modules.
 *
 * - A group that doesn't hold the same code is judged once more, taking in
 *   the modules that changed too, such as one a split took a type out of
 *   that the new module still imports.
 *
 * - The modules are read in one `git cat-file --batch` a round, each once;
 *   one git couldn't read in a round is read as missing, so its group fails
 *   toward the notice.
 */
import type { Outcome } from "./outcome.ts";

import { readTextsAt } from "./git-blobs.ts";
import { splitImports } from "./import-split.ts";
import { readDeclarations } from "./module-chunks.ts";
import {
  isMovedModule,
  listModulePaths,
  type ModuleText,
  readModuleKey,
} from "./moved-code.ts";
import { judgeSplit, type SplitResolver } from "./moved-split.ts";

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

/** A group of modules that holds the same code, split differently. */
type JudgedGroup = {
  /** Its paths. @example `new Set(["src/a.ts", "src/b.ts"])` */
  paths: ReadonlySet<string>;

  /** What a name imported from it means at either commit. @example resolve */
  resolve: SplitResolver;
};

/**
 * The most rounds a group takes in the new modules its modules import, so a
 * large tree can't keep it reading; three reach a module two new modules
 * away, and a group that needed more fails.
 */
const MAX_CLOSURE_ROUNDS = 3;

/**
 * The most modules a group may hold, so a change across a whole tree isn't
 * judged as one split; a group past it fails.
 */
const MAX_GROUP_MODULES = 32;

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
 * Judge which moved names still name the code they did, reading each
 * module from git, or say why git couldn't read them.
 */
export function judgeMoves(params: {
  /** The moved names. @example `[{ after: "HEAD", before, from, imported, to }]` */
  moves: readonly Move[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): Outcome<MoveVerdicts> {
  const { moves, repoRoot } = params;
  const texts = new Map<string, string | undefined>();
  const read = (names: readonly string[]): string | undefined => {
    const unread = [...new Set(names)].filter((name) => !texts.has(name));

    if (unread.length === 0) {
      return undefined;
    }

    const result = readTextsAt({ names: unread, repoRoot });

    if (!result.isOk) {
      return result.reason;
    }

    for (const [name, text] of result.value) {
      texts.set(name, text);
    }

    return undefined;
  };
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

  readLoadChains({ comparisons: [...comparisons.values()], read, texts });

  const loads = new Map(
    [...comparisons].map(([key, { after, before }]) => [
      key,
      {
        after: readLoads({ commit: after, other: before, texts }),
        before: readLoads({ commit: before, other: after, texts }),
      },
    ])
  );

  return { isOk: true, value: { kept, loads } };
}

/**
 * Take into a group the modules its modules import at the later commit
 * that weren't there at the earlier one, and, with `isChangedTaken`, those
 * that changed between them.
 *
 * - A module git couldn't read is left unread, which reads as missing, so
 *   a group that needed it fails toward the notice.
 */
function closeGroup(params: {
  /** The two commits. @example `{ after: "HEAD", before: "5e6f7a8b…" }` */
  comparison: Comparison;

  /** The group's paths. @example `new Set(["src/a.ts", "src/b.ts"])` */
  group: ReadonlySet<string>;

  /**
   * Whether a module that changed is taken in too, such as one a split
   * moved declarations out of that its callers still import.
   *
   * @example false
   */
  isChangedTaken: boolean;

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
}): Set<string> {
  const { comparison, isChangedTaken, read, texts } = params;
  const { after, before } = comparison;
  const paths = new Set(params.group);

  const readBoth = (filePaths: readonly string[]): void => {
    read(
      filePaths.flatMap((filePath) => [
        `${before}:${filePath}`,
        `${after}:${filePath}`,
      ])
    );
  };

  for (let round = 0; round < MAX_CLOSURE_ROUNDS; round += 1) {
    readBoth([...paths]);

    const imported = [...paths].flatMap((filePath) => [
      ...listImportedPaths({
        filePath,
        text: texts.get(`${after}:${filePath}`),
      }),
      ...listImportedPaths({
        filePath,
        text: texts.get(`${before}:${filePath}`),
      }),
    ]);

    readBoth(imported.flat());

    const size = paths.size;

    for (const candidates of imported) {
      const taken = pickTaken({
        candidates,
        comparison,
        isChangedTaken,
        texts,
      });

      if (taken !== undefined) {
        paths.add(taken);
      }
    }

    if (paths.size === size) {
      break;
    }
  }

  return paths;
}

/**
 * Join the modules each move's name moved between into groups, each module
 * read at the one path it's at; a move whose module can't be told joins
 * none.
 */
function groupModules(params: {
  /** The two commits. @example `{ after: "HEAD", before: "5e6f7a8b…" }` */
  comparison: Comparison;

  /** The moved names. @example `[{ after: "HEAD", before, from, imported, to }]` */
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
  /** The moved name. @example `{ after: "HEAD", before, from, imported, to }` */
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
  /** The moved name. @example `{ after: "HEAD", before, from, imported, to }` */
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
 * Judge a group once it takes in the new modules its modules import, and,
 * when that fails, once more taking in the changed ones too, or say
 * `undefined` when neither holds the same code.
 */
function judgeClosed(params: {
  /** The two commits. @example `{ after: "HEAD", before: "5e6f7a8b…" }` */
  comparison: Comparison;

  /** The group's paths. @example `new Set(["src/a.ts", "src/b.ts"])` */
  group: ReadonlySet<string>;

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
}): JudgedGroup | undefined {
  const { comparison, group, read, texts } = params;

  for (const isChangedTaken of [false, true]) {
    const paths = closeGroup({
      comparison,
      group,
      isChangedTaken,
      read,
      texts,
    });
    const resolve = judgeGroup({ comparison, paths, texts });

    if (resolve !== undefined) {
      return { paths, resolve };
    }
  }

  return undefined;
}

/**
 * Judge whether a group of modules holds the same code at both commits,
 * split differently, or say `undefined` when it doesn't or holds too many.
 */
function judgeGroup(params: {
  /** The two commits. @example `{ after: "HEAD", before: "5e6f7a8b…" }` */
  comparison: Comparison;

  /** The group's paths. @example `new Set(["src/a.ts", "src/b.ts"])` */
  paths: ReadonlySet<string>;

  /**
   * Each module's text, by `<commit>:<path>`.
   *
   * @example `new Map([["HEAD:src/b.ts", "export const b = 1;"]])`
   */
  texts: ReadonlyMap<string, string | undefined>;
}): SplitResolver | undefined {
  const { comparison, paths, texts } = params;

  if (paths.size > MAX_GROUP_MODULES) {
    return undefined;
  }

  const at = (commit: string): ModuleText[] =>
    [...paths].map((filePath) => ({
      filePath,
      text: texts.get(`${commit}:${filePath}`),
    }));

  return judgeSplit({
    after: at(comparison.after),
    before: at(comparison.before),
  });
}

/**
 * List the paths each relative module a module imports may be at, or none
 * when it can't be read.
 */
function listImportedPaths(params: ModuleText): string[][] {
  const { filePath, text } = params;
  const split = text === undefined ? undefined : splitImports(text);

  if (split === undefined) {
    return [];
  }

  return [...split.order, ...split.sources].flatMap((specifier) => {
    const paths = listModulePaths({ from: filePath, specifier });

    return paths === undefined ? [] : [paths];
  });
}

/**
 * Say which file of an import's candidates a group takes in: the one it's
 * at, when it's new at the later commit or gone from it, or, with
 * `isChangedTaken`, changed; `undefined` for none, or for a file at more
 * than one candidate.
 */
function pickTaken(params: {
  /** The paths the import may name. @example `["src/b.ts", "src/b.js"]` */
  candidates: readonly string[];

  /** The two commits. @example `{ after: "HEAD", before: "5e6f7a8b…" }` */
  comparison: Comparison;

  /** Whether a changed file is taken in. @example false */
  isChangedTaken: boolean;

  /**
   * Each module's text, by `<commit>:<path>`.
   *
   * @example `new Map([["HEAD:src/b.ts", "export const b = 1;"]])`
   */
  texts: ReadonlyMap<string, string | undefined>;
}): string | undefined {
  const { candidates, comparison, isChangedTaken, texts } = params;
  const at = (commit: string): string[] =>
    candidates.filter(
      (filePath) => texts.get(`${commit}:${filePath}`) !== undefined
    );
  const [filePath, ...others] = at(comparison.after);
  const was = at(comparison.before);

  if (filePath === undefined) {
    return was.length === 1 ? was[0] : undefined;
  }

  if (others.length > 0) {
    return undefined;
  }

  const isChanged =
    was.includes(filePath) &&
    texts.get(`${comparison.before}:${filePath}`) !==
      texts.get(`${comparison.after}:${filePath}`);

  return was.length === 0 || (isChangedTaken && isChanged)
    ? filePath
    : undefined;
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
        text === undefined ? [] : (readDeclarations(text)?.order ?? []);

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
      isBothRead && text !== undefined ? readDeclarations(text) : undefined;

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
