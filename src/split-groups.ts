/*
 * Which of a record's modules to judge together, as one split: those a
 * declaration moved between, from a commit to `HEAD`.
 *
 * - Two modules are in one group when a declaration left one and is in the
 *   other, so an edit to one cited module doesn't cost another its split.
 *
 * - When a declaration left a module and none of the record's modules has
 *   it, every module changed since the commit is searched for it, since
 *   nothing a record cites need name the module a split moved code to.
 *
 * - A declaration edited in place is never searched for, since its module
 *   still declares its name.
 *
 * - A module that held anything but whole declarations at the commit joins no
 *   group; one that does only at `HEAD` joins the modules its code went to.
 */

import type { ModuleReader } from "./group-closure.ts";
import type { Outcome } from "./outcome.ts";

import { listExactChanges } from "./git-renames.ts";
import { type Chunk, readDeclarations } from "./module-chunks.ts";
import { isModulePath } from "./moved-code.ts";

/** Find the groups to judge among modules, or say why git couldn't. */
export type GroupFinder = (params: {
  /** The earlier commit, as a full hash. @example "5e6f7a8b…" */
  lastSeen: string;

  /** The record's modules. @example `["src/a.ts", "src/b.ts"]` */
  modules: readonly string[];
}) => Outcome<ReadonlySet<string>[]>;

/** What a module gained and lost from a commit to `HEAD`. */
type ModuleMoves = {
  /** The module, from the repo root. @example "src/a.ts" */
  filePath: string;

  /** The key of each declaration it gained. @example `new Set(["…"])` */
  gained: ReadonlySet<string>;

  /**
   * The key of each declaration it lost whose name it no longer declares,
   * as an edit in place leaves it doing.
   *
   * @example `new Set(["…"])`
   */
  gone: ReadonlySet<string>;

  /** The key of each declaration it lost. @example `new Set(["…"])` */
  lost: ReadonlySet<string>;
};

/** The later commit each module is read at. */
export const HEAD = "HEAD";

/** Say whether a path is a module git can be given on a line. */
export function isReadableModule(filePath: string): boolean {
  return isModulePath(filePath) && !filePath.includes("\n");
}

/**
 * Make a finder of the groups a split leaves, that lists what changed since
 * each commit once, and reads each module's declarations once.
 */
export function makeGroupFinder(params: {
  /** The modules read from git. @example `makeModuleReader(repoRoot)` */
  reader: ModuleReader;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): GroupFinder {
  const { reader, repoRoot } = params;
  const chunks = new Map<string, readonly Chunk[] | undefined>();
  const listed = new Map<string, Outcome<readonly string[]>>();

  const readChunks = (name: string): readonly Chunk[] | undefined => {
    if (!chunks.has(name)) {
      const text = reader.texts.get(name);

      chunks.set(
        name,
        text === undefined
          ? []
          : readDeclarations({ isInertRequired: false, text })?.chunks
      );
    }

    return chunks.get(name);
  };

  const listChanged = (from: string): Outcome<readonly string[]> => {
    const known = listed.get(from);

    if (known !== undefined) {
      return known;
    }

    const changes = listExactChanges({ from, repoRoot, to: HEAD });
    const modules: Outcome<readonly string[]> = changes.isOk
      ? {
          isOk: true,
          value: [...changes.value.touched].filter(isReadableModule),
        }
      : changes;

    listed.set(from, modules);

    return modules;
  };

  const readMoves = (names: {
    /** The earlier commit, as a full hash. @example "5e6f7a8b…" */
    lastSeen: string;

    /** The modules, from the repo root. @example `["src/a.ts"]` */
    modules: readonly string[];
  }): Outcome<ModuleMoves[]> => {
    const { lastSeen, modules } = names;
    const unread = reader.read(nameBoth({ lastSeen, modules }));

    return unread === undefined
      ? {
          isOk: true,
          value: modules.flatMap((filePath) =>
            compareModule({ filePath, lastSeen, readChunks })
          ),
        }
      : { isOk: false, reason: unread };
  };

  return ({ lastSeen, modules }) => {
    const own = readMoves({ lastSeen, modules });

    if (!own.isOk) {
      return own;
    }

    const gained = new Set(own.value.flatMap((each) => [...each.gained]));
    const strayed = new Set(
      own.value.flatMap(({ gone }) =>
        [...gone].filter((key) => !gained.has(key))
      )
    );

    if (strayed.size === 0) {
      return { isOk: true, value: joinByMoves(own.value) };
    }

    const changed = listChanged(lastSeen);

    if (!changed.isOk) {
      return changed;
    }

    const others = readMoves({
      lastSeen,
      modules: changed.value.filter((filePath) => !modules.includes(filePath)),
    });

    return others.isOk
      ? {
          isOk: true,
          value: joinByMoves([
            ...own.value,
            ...others.value.filter((each) =>
              [...each.gained].some((key) => strayed.has(key))
            ),
          ]),
        }
      : others;
  };
}

/** Name each module at a commit and at `HEAD`, as `<commit>:<path>`. */
export function nameBoth(params: {
  /** The earlier commit, as a full hash. @example "5e6f7a8b…" */
  lastSeen: string;

  /** The modules, from the repo root. @example `["src/a.ts"]` */
  modules: readonly string[];
}): string[] {
  const { lastSeen, modules } = params;

  return modules.flatMap((filePath) => [
    `${lastSeen}:${filePath}`,
    `${HEAD}:${filePath}`,
  ]);
}

/**
 * Say what a module gained and lost from a commit to `HEAD`, or nothing when
 * its declarations are the same or can't be read at the commit.
 */
function compareModule(params: {
  /** The module, from the repo root. @example "src/a.ts" */
  filePath: string;

  /** The earlier commit, as a full hash. @example "5e6f7a8b…" */
  lastSeen: string;

  /**
   * Read a module's declarations, none for one that isn't there.
   *
   * @example `() => [{ key, name: "run", … }]`
   */
  readChunks: (name: string) => readonly Chunk[] | undefined;
}): ModuleMoves[] {
  const { filePath, lastSeen, readChunks } = params;
  const was = readChunks(`${lastSeen}:${filePath}`);
  const read = readChunks(`${HEAD}:${filePath}`);

  if (was === undefined) {
    return [];
  }

  /*
   * What's left in a module that can't be read now can't be told, so all it
   * held counts as lost, which joins it to a module its code went to, and
   * none of it as gone.
   */
  const is = read ?? [];
  const wasKeys = new Set(was.map(({ key }) => key));
  const isKeys = new Set(is.map(({ key }) => key));
  const isNames = new Set(is.map(({ name }) => name));
  const gained = new Set([...isKeys].filter((key) => !wasKeys.has(key)));
  const lost = was.filter(({ key }) => !isKeys.has(key));

  return gained.size === 0 && lost.length === 0
    ? []
    : [
        {
          filePath,
          gained,
          gone: new Set(
            lost.flatMap(({ key, name }) =>
              read === undefined || (name !== undefined && isNames.has(name))
                ? []
                : [key]
            )
          ),
          lost: new Set(lost.map(({ key }) => key)),
        },
      ];
}

/** Join the modules a declaration moved between into groups. */
function joinByMoves(moves: readonly ModuleMoves[]): Set<string>[] {
  let groups = moves.map(({ filePath }) => new Set([filePath]));

  for (const { filePath: from, lost } of moves) {
    for (const { filePath: to, gained } of moves) {
      if ([...lost].some((key) => gained.has(key))) {
        const joined = groups.filter(
          (group) => group.has(from) || group.has(to)
        );

        groups = [
          ...groups.filter((group) => !joined.includes(group)),
          new Set(joined.flatMap((group) => [...group])),
        ];
      }
    }
  }

  return groups;
}
