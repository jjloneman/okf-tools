/*
 * Which cited files changed only in where their named imports come from in
 * a record's unseen commits, so `T007` doesn't warn about a module move that
 * can't make a record's claim wrong.
 *
 * - In a history with no merge, the file at the record's newest re-stamp or
 *   sign-off is compared with the file at `HEAD`, so a squash merge or a
 *   change made and reverted is judged by what the file holds, not by which
 *   commits touched it.
 *
 * - With a merge, the newest re-stamp isn't the only one the record's text
 *   was written against, so each commit that changed the file outside the
 *   history of every re-stamp, by `git log --full-history`, is compared
 *   with every one of its parents instead.
 *
 * - The names must match, each local name bound to the same imported name,
 *   as a type or a value, with the same import attributes, and the modules
 *   imported must run in the same order once each moved module takes the
 *   old one's place, so a name pointed at other code by its import line
 *   alone, such as `import { sortDesc as sort }` for
 *   `import { sortAsc as sort }`, a new import that hides a global, or a
 *   module dropped or reordered, still counts.
 *
 * - A name whose module changed counts unless the module it comes from now
 *   is the old module moved whole, by `isMovedModule`.
 */
import type { UnseenCommits } from "./check-engine.ts";
import type { CitingFile } from "./check-history.ts";
import type { PathChanges } from "./git-history.ts";
import type { ImportSplit } from "./import-split.ts";
import type { ModuleText } from "./moved-code.ts";

import { readTextsAt } from "./git-blobs.ts";
import { listUnseenFileCommits } from "./git-history.ts";
import { splitImports } from "./import-split.ts";
import {
  isMovedModule,
  listModulePaths,
  MODULE_EXTENSIONS,
} from "./moved-code.ts";

/** Two commits a cited module is compared at. */
type Comparison = {
  /** The later commit, by hash or `HEAD`. @example "HEAD" */
  after: string;

  /** The earlier commit, by hash. @example "5e6f7a8b…" */
  before: string;
};

/** A name a cited module imports from another module at the later commit. */
type Move = {
  /**
   * The paths the module it came from may be at, in the order TypeScript
   * tries them.
   *
   * @example `["src/a.ts"]`
   */
  from: readonly string[];

  /**
   * The paths the module it comes from now may be at, in that order.
   *
   * @example `["src/lib/a.ts"]`
   */
  to: readonly string[];
} & Comparison;

/**
 * Mark the cited paths of each record in `unseen` that its unseen commits
 * changed only in where their named imports come from, as
 * `UnseenCommits.importOnlyPaths`.
 *
 * - Only a path some unseen commit changed, with no uncommitted changes and
 *   one of `MODULE_EXTENSIONS`, is read, so the rest are reported as before.
 *
 * - A record no commit re-stamped or signed off has nothing to compare with,
 *   and a path with a line break can't be named to git, so neither is read.
 *
 * - The versions of every path are read in one `git cat-file --batch`, each
 *   lexed once however many records cite it, then the modules its moved
 *   names come from in one more, only when a name moved.
 *
 * @returns why git couldn't read the versions, one line a record, which
 *   then keeps its warnings.
 */
export function markImportOnlyPaths(params: {
  /**
   * Each file read, with the paths in the repo its `sources` cite.
   *
   * @example `[{ file, paths: ["src/check.ts"] }]`
   */
  cited: readonly CitingFile[];

  /**
   * Whether the paths' history has no merge, so the newest re-stamp is the
   * only one to compare with.
   *
   * @example true
   */
  isLinear: boolean;

  /**
   * What git read of each path: its commits, with their parents, and
   * whether it has uncommitted changes, by path from the repo root.
   *
   * @example `new Map([["src/a.ts", { commits: [], isDirty: false }]])`
   */
  pathChanges: ReadonlyMap<string, PathChanges>;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /**
   * Each record's unseen commits, by its path from the repo root, which
   * gets each record's import-only paths.
   *
   * @example `new Map([["kb/a.md", { lastSeen, unseen, … }]])`
   */
  unseen: Map<string, UnseenCommits>;
}): string[] {
  const { cited, isLinear, pathChanges, repoRoot, unseen } = params;
  const failures: string[] = [];
  const records = cited.flatMap(({ file, paths }) => {
    const commits = unseen.get(file.filePath);
    const lastSeen = commits?.lastSeen;

    if (commits === undefined || lastSeen === undefined) {
      return [];
    }

    const checks = paths.flatMap((filePath) => {
      const changes = pathChanges.get(filePath);

      if (
        changes === undefined ||
        changes.isDirty ||
        !isModulePath(filePath) ||
        filePath.includes("\n")
      ) {
        return [];
      }

      if (!changes.commits.some(({ hash }) => commits.unseen.has(hash))) {
        return [];
      }

      if (isLinear) {
        return [
          { comparisons: [{ after: "HEAD", before: lastSeen.hash }], filePath },
        ];
      }

      const listed = listUnseenFileCommits({
        filePath,
        from: commits.restamps,
        repoRoot,
      });

      if (!listed.isOk) {
        failures.push(
          describeFailure({ filePath: file.filePath, reason: listed.reason })
        );

        return [];
      }

      const comparisons = listed.value.flatMap(({ hash, parents }) =>
        (parents.length === 0 ? [`${hash}^`] : parents).map((parent) => ({
          after: hash,
          before: parent,
        }))
      );

      return [{ comparisons, filePath }];
    });

    return checks.length === 0
      ? []
      : [{ checks, commits, filePath: file.filePath }];
  });
  const versions = readVersions({
    names: records.flatMap(({ checks }) =>
      checks.flatMap(({ comparisons, filePath }) =>
        comparisons.flatMap(({ after, before }) => [
          `${before}:${filePath}`,
          `${after}:${filePath}`,
        ])
      )
    ),
    repoRoot,
  });

  if (!versions.isOk) {
    return [
      ...failures,
      ...records.map(({ filePath }) =>
        describeFailure({ filePath, reason: versions.reason })
      ),
    ];
  }

  const splits = new Map(
    [...versions.value].map(([name, text]) => [
      name,
      text === undefined ? undefined : splitImports(text),
    ])
  );
  const judged = records.map((entry) => ({
    ...entry,
    checks: entry.checks.map(({ comparisons, filePath }) => ({
      filePath,
      moves: comparisons.map((comparison) =>
        listMoves({
          after: splits.get(`${comparison.after}:${filePath}`),
          before: splits.get(`${comparison.before}:${filePath}`),
          comparison,
          filePath,
        })
      ),
    })),
  }));
  const allMoves = judged.flatMap(({ checks }) =>
    checks.flatMap(({ moves }) => moves.flatMap((list) => list ?? []))
  );
  const modules = readVersions({
    names: allMoves.flatMap(({ after, before, from, to }) => [
      ...from.map((filePath) => `${before}:${filePath}`),
      ...to.map((filePath) => `${after}:${filePath}`),
    ]),
    repoRoot,
  });
  for (const { checks, commits, filePath } of judged) {
    const hasMoves = checks.some(({ moves }) =>
      moves.some((list) => list !== undefined && list.length > 0)
    );

    if (hasMoves && !modules.isOk) {
      failures.push(describeFailure({ filePath, reason: modules.reason }));
    }

    const texts = modules.isOk ? modules.value : new Map<string, undefined>();
    const importOnlyPaths = new Set(
      checks
        .filter(({ moves }) =>
          moves.every(
            (list) =>
              list?.every((move) => isMoveKept({ move, texts })) === true
          )
        )
        .map((check) => check.filePath)
    );

    unseen.set(filePath, { ...commits, importOnlyPaths });
  }

  return failures;
}

/** Say why git couldn't read the versions a record's sources are judged by. */
function describeFailure(params: {
  /** The record's path from the repo root. @example "kb/a.md" */
  filePath: string;

  /** Why git couldn't read them. @example "fatal: …" */
  reason: string;
}): string {
  const { filePath, reason } = params;

  return `Couldn't tell which sources of ${filePath} changed only in their imports: ${reason}; T007 warns about them as before.`;
}

/**
 * Say whether a path names a JavaScript or TypeScript module.
 *
 * @param filePath - The path, from the repo root.
 */
function isModulePath(filePath: string): boolean {
  return MODULE_EXTENSIONS.some((extension) => filePath.endsWith(extension));
}

/**
 * Say whether a moved name's new module is its old module moved whole, by
 * `isMovedModule`, reading each module at the one path it's at, so a
 * specifier that could name two files fails.
 */
function isMoveKept(params: {
  /** The moved name. @example `{ after: "HEAD", before, from, to }` */
  move: Move;

  /**
   * Each module's text, by `<commit>:<path>`.
   *
   * @example `new Map([["HEAD:src/lib/a.ts", "export const a = 1;"]])`
   */
  texts: ReadonlyMap<string, string | undefined>;
}): boolean {
  const { move, texts } = params;
  const readOnly = (
    commit: string,
    filePaths: readonly string[]
  ): ModuleText | undefined => {
    const found = filePaths.flatMap((filePath) => {
      const text = texts.get(`${commit}:${filePath}`);

      return text === undefined ? [] : [{ filePath, text }];
    });

    return found.length === 1 ? found[0] : undefined;
  };
  const before = readOnly(move.before, move.from);
  const now = readOnly(move.after, move.to);

  return (
    before !== undefined && now !== undefined && isMovedModule({ before, now })
  );
}

/**
 * List the names a module imports from another module at the later commit
 * than the earlier one, or say `undefined` when it changed in more than
 * where its named imports come from, or can't be read.
 */
function listMoves(params: {
  /** It at the later commit. @example `{ bindings, order, rest, sources }` */
  after: ImportSplit | undefined;

  /** It at the earlier commit, or `undefined`. @example undefined */
  before: ImportSplit | undefined;

  /** The two commits. @example `{ after: "HEAD", before: "5e6f7a8b…" }` */
  comparison: Comparison;

  /** Its path from the repo root. @example "src/a.ts" */
  filePath: string;
}): Move[] | undefined {
  const { after, before, comparison, filePath } = params;

  if (after === undefined || before === undefined) {
    return undefined;
  }

  if (
    after.rest !== before.rest ||
    after.bindings.join("\n") !== before.bindings.join("\n")
  ) {
    return undefined;
  }

  const moves: Move[] = [];
  const renames = new Map<string, string>();

  for (const [index, specifier] of after.sources.entries()) {
    const was = before.sources[index];

    if (was === specifier) {
      continue;
    }

    const from = listModulePaths({ from: filePath, specifier: was });
    const to = listModulePaths({ from: filePath, specifier });

    if (from === undefined || to === undefined) {
      return undefined;
    }

    renames.set(from.join(" "), specifier);
    moves.push({ ...comparison, from, to });
  }

  // Each moved module takes the old one's place, and every other module
  // keeps its own, so a module dropped or run in another order counts.
  const order = new Set(
    before.order.map(
      (specifier) =>
        renames.get(
          listModulePaths({ from: filePath, specifier })?.join(" ") ?? ""
        ) ?? specifier
    )
  );

  return [...order].join("\n") === after.order.join("\n") ? moves : undefined;
}

/**
 * Read files at commits in one `git cat-file --batch`, each name once, or
 * none when there are none.
 */
function readVersions(params: {
  /** The files, as `<commit>:<path>`. @example `["HEAD:src/a.ts"]` */
  names: readonly string[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): ReturnType<typeof readTextsAt> {
  const { names, repoRoot } = params;
  const unique = [...new Set(names)];

  return unique.length === 0
    ? { isOk: true, value: new Map() }
    : readTextsAt({ names: unique, repoRoot });
}
