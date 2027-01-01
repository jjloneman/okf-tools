/*
 * Whether a cited module's change keeps the modules it loads running in the
 * same order, for `import-only.ts`, since a module's top-level code runs
 * when it's first imported.
 *
 * - A module of inert declarations runs nothing as it loads, so it's read as
 *   the modules it loads in turn, and each module moved whole stands where
 *   the old one stood.
 */

import type { Move, MoveVerdicts } from "./moved-groups.ts";

import { type Comparison, comparisonKey } from "./module-loads.ts";
import { MODULE_KEY_SEPARATOR } from "./moved-code.ts";

/** A cited file's change between two commits, but for its named imports. */
export type ImportChange = {
  /** The two commits. @example `{ after: "HEAD", before: "5e6f7a8b…" }` */
  comparison: Comparison;

  /** The names whose module changed. @example `[{ from, imported, to, … }]` */
  moves: readonly Move[];

  /**
   * The files the modules it loads name, in the order they run, at each
   * commit, by `readModuleKey`.
   *
   * @example `{ after: ["src/b.ts"], before: ["src/a.ts"] }`
   */
  order: ModuleOrder;
};

/** The files the modules a cited file loads name, at each commit. */
type ModuleOrder = {
  /** At the later commit. @example `["src/b.ts"]` */
  after: readonly string[];

  /** At the earlier commit. @example `["src/a.ts"]` */
  before: readonly string[];
};

/**
 * Say whether a cited file's change keeps the modules it loads running in
 * the same order: a module of inert declarations, which runs nothing as it
 * loads, is read as the modules it loads in turn, and each module moved
 * whole stands where the old one stood.
 */
export function isOrderKept(params: {
  /** The change. @example `{ comparison, moves, order }` */
  change: ImportChange;

  /** Which moved names were followed. @example `{ kept, loads }` */
  verdicts: MoveVerdicts;
}): boolean {
  const { change, verdicts } = params;
  const loads = verdicts.loads.get(comparisonKey(change.comparison));
  const renames = new Map(
    change.moves.map((move) => [
      move.from.join(MODULE_KEY_SEPARATOR),
      move.to.join(MODULE_KEY_SEPARATOR),
    ])
  );
  const before = expandLoads({
    keys: change.order.before,
    loads: loads?.before ?? new Map(),
  });
  const after = expandLoads({
    keys: change.order.after,
    loads: loads?.after ?? new Map(),
  });

  return (
    before.map((key) => renames.get(key) ?? key).join("\n") === after.join("\n")
  );
}

/**
 * Read the modules a file loads, in the order they first run, reading each
 * module of inert declarations as the modules it loads in turn.
 */
function expandLoads(params: {
  /** The modules it loads, by `readModuleKey`. @example `["src/b.ts"]` */
  keys: readonly string[];

  /**
   * What each module of inert declarations loads, by its path.
   *
   * @example `new Map([["src/b.ts", ["src/c.ts"]]])`
   */
  loads: ReadonlyMap<string, readonly string[]>;
}): string[] {
  const { keys, loads } = params;
  const seen = new Set<string>();
  const order: string[] = [];
  const visit = (key: string): void => {
    const [inert] = key.split(MODULE_KEY_SEPARATOR).flatMap((filePath) => {
      const next = loads.get(filePath);

      return next === undefined ? [] : [{ filePath, next }];
    });

    if (inert === undefined) {
      order.push(key);
    } else if (!seen.has(inert.filePath)) {
      seen.add(inert.filePath);

      for (const next of inert.next) {
        visit(next);
      }
    }
  };

  for (const key of keys) {
    visit(key);
  }

  return [...new Set(order)];
}
