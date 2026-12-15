/*
 * Which cited files changed only in their layout and where their named
 * imports come from in a record's unseen commits, so `T007` doesn't report
 * about a reformat or a module move that can't make a record's claim wrong.
 *
 * - In a history with no merge, the file at the record's newest re-stamp or
 *   sign-off is compared with the file at `HEAD`, so a squash merge or a
 *   change made and reverted is judged by what the file holds, not by which
 *   commits touched it.
 *
 * - When that doesn't clear a file whose code changed only in its imports,
 *   such as one whose name moved to a module edited since, each unseen
 *   commit that changed it is compared with its parent instead, as git
 *   already listed them, so a later edit to the code that moved notes only
 *   the records that cite that code.
 *
 * - With a merge, the newest re-stamp isn't the only one the record's text
 *   was written against, so each commit that changed the file outside the
 *   history of every re-stamp, by `git log --full-history`, is compared
 *   with every one of its parents.
 *
 * - The names must match, each local name bound to the same imported name,
 *   as a type or a value, with the same import attributes, and the modules
 *   imported must run in the same order once each moved module takes the
 *   old one's place, and each module of inert declarations, which runs
 *   nothing as it loads, such as a split's, read as the modules it loads in
 *   turn, so a name pointed at other code by its import line
 *   alone, such as `import { sortDesc as sort }` for
 *   `import { sortAsc as sort }`, a new import that hides a global, or a
 *   module dropped or reordered, still counts.
 *
 * - A name whose module changed counts unless it still names the code it
 *   did, by `judgeMoves`: its module moved whole, or split.
 */

import type { UnseenCommits } from "./check-file.ts";
import type { CitingFile } from "./check-history.ts";

import { readTextsAt } from "./git-blobs.ts";
import {
  listUnseenFileCommits,
  type PathChanges,
  type PathCommit,
} from "./git-history.ts";
import {
  haveSameCode,
  type ImportSplit,
  readBinding,
  splitImports,
} from "./import-split.ts";
import { type Comparison, comparisonKey } from "./module-loads.ts";
import {
  isModulePath,
  listModulePaths,
  MODULE_KEY_SEPARATOR,
  readModuleKey,
} from "./moved-code.ts";
import { judgeMoves, type Move, type MoveVerdicts } from "./moved-groups.ts";

/** A cited file's change between two commits, but for its named imports. */
type ImportChange = {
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

/** What judging a set of records found. */
type Judged = {
  /** Why git couldn't read the files, one line a record. @example [] */
  failures: string[];

  /**
   * Each record's paths that changed only in layout and imports, by its
   * path.
   *
   * @example `new Map([["kb/a.md", new Set(["src/a.ts"])]])`
   */
  kept: Map<string, Set<string>>;

  /**
   * Each record's paths that changed only in layout and where their named
   * imports come from, but with a name that couldn't be followed, by its
   * path.
   *
   * @example `new Map([["kb/a.md", ["src/a.ts"]]])`
   */
  retry: Map<string, string[]>;
};

/** The files the modules a cited file loads name, at each commit. */
type ModuleOrder = {
  /** At the later commit. @example `["src/b.ts"]` */
  after: readonly string[];

  /** At the earlier commit. @example `["src/a.ts"]` */
  before: readonly string[];
};

/** A cited path and the commits it's compared at. */
type PathCheck = {
  /** Each pair of commits. @example `[{ after: "HEAD", before: "5e6f…" }]` */
  comparisons: readonly Comparison[];

  /** Its path from the repo root. @example "src/a.ts" */
  filePath: string;

  /**
   * The pairs to judge it by when `comparisons` don't keep it: each unseen
   * commit and its parent, in a history with no merge, or none.
   *
   * @example `[{ after: "1a2b…", before: "5e6f…" }]`
   */
  retry: readonly Comparison[];
};

/** A record and the cited paths it has to judge. */
type RecordCheck = {
  /** Its cited paths. @example `[{ comparisons, filePath: "src/a.ts" }]` */
  checks: readonly PathCheck[];

  /** Its unseen commits. @example `{ lastSeen, restamps, unseen, … }` */
  commits: UnseenCommits;

  /** Its path from the repo root. @example "kb/a.md" */
  filePath: string;
};

/**
 * Mark the cited paths of each record in `unseen` that its unseen commits
 * changed only in their layout and where their named imports come from, as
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
 *   names come from in one more a round, only when a name moved.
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
          {
            comparisons: [{ after: "HEAD", before: lastSeen.hash }],
            filePath,
            retry: listComparisons(
              changes.commits.filter(({ hash }) => commits.unseen.has(hash))
            ),
          },
        ];
      }

      return listCommitChecks({
        commits,
        failures,
        filePath,
        record: file.filePath,
        repoRoot,
      });
    });

    return checks.length === 0
      ? []
      : [{ checks, commits, filePath: file.filePath }];
  });
  const first = judgeRecords({ records, repoRoot });
  const retried = records.flatMap(({ checks, commits, filePath }) => {
    const paths = new Set(first.retry.get(filePath));
    const again = checks
      .filter((check) => paths.has(check.filePath))
      .map((check) => ({
        comparisons: check.retry,
        filePath: check.filePath,
        retry: [],
      }));

    return again.length === 0 ? [] : [{ checks: again, commits, filePath }];
  });
  const second = judgeRecords({ records: retried, repoRoot });

  for (const { commits, filePath } of records) {
    const importOnlyPaths = new Set([
      ...(first.kept.get(filePath) ?? []),
      ...(second.kept.get(filePath) ?? []),
    ]);

    unseen.set(filePath, { ...commits, importOnlyPaths });
  }

  return [...failures, ...first.failures, ...second.failures];
}

/** Say why git couldn't read the versions a record's sources are judged by. */
function describeFailure(params: {
  /** The record's path from the repo root. @example "kb/a.md" */
  filePath: string;

  /** Why git couldn't read them. @example "fatal: …" */
  reason: string;
}): string {
  const { filePath, reason } = params;

  return `Couldn't tell which sources of ${filePath} changed only in their layout and imports: ${reason}; T007 reports them as before.`;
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

/**
 * Say whether a cited file's change keeps the modules it loads running in
 * the same order: a module of inert declarations, which runs nothing as it
 * loads, is read as the modules it loads in turn, and each module moved
 * whole stands where the old one stood.
 */
function isOrderKept(params: {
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
 * Judge records' cited paths, each at its pairs of commits: the files'
 * versions in one read, then the modules their moved names come from.
 */
function judgeRecords(params: {
  /** The records. @example `[{ checks, commits, filePath: "kb/a.md" }]` */
  records: readonly RecordCheck[];

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): Judged {
  const { records, repoRoot } = params;
  const judged: Judged = { failures: [], kept: new Map(), retry: new Map() };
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
    judged.failures = records.map(({ filePath }) =>
      describeFailure({ filePath, reason: versions.reason })
    );

    return judged;
  }

  const splits = new Map(
    [...versions.value].map(([name, text]) => [
      name,
      text === undefined ? undefined : splitImports(text),
    ])
  );
  const changed = records.map((record) => ({
    ...record,
    checks: record.checks.map(({ comparisons, filePath }) => ({
      changes: comparisons.map((comparison) =>
        listChange({
          after: splits.get(`${comparison.after}:${filePath}`),
          before: splits.get(`${comparison.before}:${filePath}`),
          comparison,
          filePath,
        })
      ),
      filePath,
    })),
  }));
  const moves = changed.flatMap(({ checks }) =>
    checks.flatMap(({ changes }) =>
      changes.flatMap((change) => change?.moves ?? [])
    )
  );
  const read = moves.length === 0 ? undefined : judgeMoves({ moves, repoRoot });
  const verdicts: MoveVerdicts =
    read?.isOk === true ? read.value : { kept: new Set(), loads: new Map() };

  for (const { checks, filePath } of changed) {
    const hasMoves = checks.some(({ changes }) =>
      changes.some((change) => (change?.moves.length ?? 0) > 0)
    );

    if (hasMoves && read?.isOk === false) {
      judged.failures.push(describeFailure({ filePath, reason: read.reason }));
    }

    const kept = new Set<string>();
    const retry: string[] = [];

    for (const check of checks) {
      const isImportOnly = check.changes.every(
        (change) => change !== undefined
      );

      // A file no comparison judged, such as one whose commits git didn't
      // list, isn't kept.
      const isKept =
        check.changes.length > 0 &&
        check.changes.every(
          (change) =>
            change !== undefined &&
            change.moves.every((move) => verdicts.kept.has(move)) &&
            isOrderKept({ change, verdicts })
        );

      if (isKept) {
        kept.add(check.filePath);
      } else if (isImportOnly && read?.isOk !== false) {
        retry.push(check.filePath);
      }
    }

    judged.kept.set(filePath, kept);
    judged.retry.set(filePath, retry);
  }

  return judged;
}

/**
 * List a module's change between two commits but for its named imports:
 * the names whose module changed, and the modules it loads in order, or
 * say `undefined` when it changed in more, or can't be read.
 */
function listChange(params: {
  /** It at the later commit. @example `{ bindings, order, rest, sources }` */
  after: ImportSplit | undefined;

  /** It at the earlier commit, or `undefined`. @example undefined */
  before: ImportSplit | undefined;

  /** The two commits. @example `{ after: "HEAD", before: "5e6f7a8b…" }` */
  comparison: Comparison;

  /** Its path from the repo root. @example "src/a.ts" */
  filePath: string;
}): ImportChange | undefined {
  const { after, before, comparison, filePath } = params;

  if (after === undefined || before === undefined) {
    return undefined;
  }

  if (!haveSameCode({ after, before })) {
    return undefined;
  }

  const moves: Move[] = [];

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

    moves.push({
      ...comparison,
      from,
      imported: readBinding(String(after.bindings[index])).imported,
      to,
    });
  }

  const keys = (order: readonly string[]): string[] =>
    order.map((specifier) => readModuleKey({ filePath, specifier }));

  return {
    comparison,
    moves,
    order: { after: keys(after.order), before: keys(before.order) },
  };
}

/**
 * List each commit that changed a cited path outside the history of every
 * re-stamp of the record, each compared with every one of its parents, or
 * none when git can't list them, saying why in `failures`.
 */
function listCommitChecks(params: {
  /** The record's unseen commits. @example `{ restamps, unseen, … }` */
  commits: UnseenCommits;

  /** Where a failure goes, one line a record. @example [] */
  failures: string[];

  /** The cited path from the repo root. @example "src/a.ts" */
  filePath: string;

  /** The record's path from the repo root. @example "kb/a.md" */
  record: string;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): PathCheck[] {
  const { commits, failures, filePath, record, repoRoot } = params;
  const listed = listUnseenFileCommits({
    filePath,
    from: commits.restamps,
    repoRoot,
  });

  if (!listed.isOk) {
    failures.push(describeFailure({ filePath: record, reason: listed.reason }));

    return [];
  }

  return [{ comparisons: listComparisons(listed.value), filePath, retry: [] }];
}

/**
 * Pair each commit with every one of its parents, or a root commit with
 * the commit before it, which git reads as missing.
 */
function listComparisons(
  commits: readonly Pick<PathCommit, "hash" | "parents">[]
): Comparison[] {
  return commits.flatMap(({ hash, parents }) =>
    (parents.length === 0 ? [`${hash}^`] : parents).map((parent) => ({
      after: hash,
      before: parent,
    }))
  );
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
