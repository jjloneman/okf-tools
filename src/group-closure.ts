/*
 * The modules a group takes in before it's judged across a split, whole by
 * `judgeSplit`, for the names that moved between modules, or declaration by
 * declaration by `traceSplit`, for the modules a record cites.
 *
 * - A group takes in each module one of its modules imports that's at only
 *   one of the two commits, in up to `MAX_CLOSURE_ROUNDS` rounds, so a
 *   split's new module that only another new module imports is read too,
 *   and so is a module a split deleted.
 *
 * - A group that doesn't hold the same code is judged once more, taking in
 *   the modules that changed too, such as one a split took a type out of
 *   that the new module still imports.
 *
 * - A traced group takes them in from the start, since one more module only
 *   says what more names mean, and goes without them when that's too many.
 *
 * - The modules are read in one `git cat-file --batch` a round, each once;
 *   one git couldn't read in a round is read as missing, so its group fails
 *   toward the notice.
 */

import type { Comparison } from "./module-loads.ts";

import { readTextsAt } from "./git-blobs.ts";
import { splitImports } from "./import-split.ts";
import { listModulePaths, type ModuleText } from "./moved-code.ts";
import { judgeSplit, type SplitResolver } from "./moved-split.ts";
import { type SplitTrace, traceSplit } from "./split-trace.ts";

/** The modules read from git so far, and how to read more. */
export type ModuleReader = {
  /**
   * Read files at commits into `texts`, each once, or say why git couldn't.
   *
   * @example `read(["HEAD:src/b.ts"])`
   */
  read: (names: readonly string[]) => string | undefined;

  /**
   * Each module's text, by `<commit>:<path>`, `undefined` for one that
   * isn't there.
   *
   * @example `new Map([["HEAD:src/b.ts", "export const b = 1;"]])`
   */
  texts: ReadonlyMap<string, string | undefined>;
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
 * Judge a group once it takes in the new modules its modules import, and,
 * when that fails, once more taking in the changed ones too, or say
 * `undefined` when neither holds the same code.
 */
export function judgeClosed(
  params: {
    /** The two commits. @example `{ after: "HEAD", before: "5e6f7a8b…" }` */
    comparison: Comparison;

    /** The group's paths. @example `new Set(["src/a.ts", "src/b.ts"])` */
    group: ReadonlySet<string>;
  } & ModuleReader
): JudgedGroup | undefined {
  const { comparison, group, read, texts } = params;

  for (const isChangedTaken of [false, true]) {
    const paths = closeGroup({
      comparison,
      group,
      isChangedTaken,
      read,
      texts,
    });
    const resolve =
      paths.size > MAX_GROUP_MODULES
        ? undefined
        : judgeSplit({
            after: listTexts({ commit: comparison.after, paths, texts }),
            before: listTexts({ commit: comparison.before, paths, texts }),
          });

    if (resolve !== undefined) {
      return { paths, resolve };
    }
  }

  return undefined;
}

/**
 * Make a reader that reads each file at a commit from git once, however many
 * groups ask for it.
 *
 * @param repoRoot - The repo's root folder.
 */
export function makeModuleReader(repoRoot: string): ModuleReader {
  const texts = new Map<string, string | undefined>();

  return {
    read: (names) => {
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
    },
    texts,
  };
}

/**
 * Trace each declaration of a group once it takes in the modules its modules
 * import, or say `undefined` when it holds too many.
 */
export function traceClosed(
  params: {
    /** The two commits. @example `{ after: "HEAD", before: "5e6f7a8b…" }` */
    comparison: Comparison;

    /** The group's paths. @example `new Set(["src/a.ts", "src/b.ts"])` */
    group: ReadonlySet<string>;

    /**
     * The paths with uncommitted changes, so what they hold at the later
     * commit isn't what they hold now, and nothing is found in them there.
     *
     * @example `new Set(["src/b.ts"])`
     */
    uncommitted: ReadonlySet<string>;
  } & ModuleReader
): SplitTrace | undefined {
  const { comparison, group, read, texts, uncommitted } = params;

  for (const isChangedTaken of [true, false]) {
    const paths = closeGroup({
      comparison,
      group,
      isChangedTaken,
      read,
      texts,
    });

    if (paths.size <= MAX_GROUP_MODULES) {
      return traceSplit({
        after: listTexts({ commit: comparison.after, paths, texts }).filter(
          ({ filePath }) => !uncommitted.has(filePath)
        ),
        before: listTexts({ commit: comparison.before, paths, texts }),
      });
    }
  }

  return undefined;
}

/**
 * Take into a group the modules its modules import at the later commit
 * that weren't there at the earlier one, and, with `isChangedTaken`, those
 * that changed between them.
 *
 * - A module git couldn't read is left unread, which reads as missing, so
 *   a group that needed it fails toward the notice.
 */
function closeGroup(
  params: {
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
  } & ModuleReader
): Set<string> {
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

/** List a group's modules with their texts at a commit. */
function listTexts(params: {
  /** The commit. @example "HEAD" */
  commit: string;

  /** The group's paths. @example `new Set(["src/a.ts", "src/b.ts"])` */
  paths: ReadonlySet<string>;

  /**
   * Each module's text, by `<commit>:<path>`.
   *
   * @example `new Map([["HEAD:src/b.ts", "export const b = 1;"]])`
   */
  texts: ReadonlyMap<string, string | undefined>;
}): ModuleText[] {
  const { commit, paths, texts } = params;

  return [...paths].map((filePath) => ({
    filePath,
    text: texts.get(`${commit}:${filePath}`),
  }));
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
