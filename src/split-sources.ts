/*
 * Which cited modules a split moved code into or out of since a record's
 * newest re-stamp or sign-off, leaving the record citing only code it cited
 * then, so `T007` doesn't report them, and where a split moved the rest to.
 *
 * - A cited module counts as seen when every declaration it holds at `HEAD`
 *   was, unchanged, in a module the record cited at that re-stamp or
 *   sign-off, and, for one it cited then too, every declaration it held then
 *   is in a module it cites now, so the record cites nothing it didn't read,
 *   and keeps a module a split shrank only beside every module its code
 *   went to.
 *
 * - Each module is judged by its own declarations, by `split-trace.ts`, so a
 *   later edit to one a split left doesn't cost the others, unless they use
 *   the declaration that changed; code they already imported from another
 *   file isn't followed, so an edit there counts for that file alone.
 *
 * - A module is judged as a whole, not claim by claim, since a footnote names
 *   a file, not a declaration.
 *
 * - Only a module a declaration moved into or out of counts, so a change to
 *   a module's header or import order alone is still `import-only.ts`'s.
 *
 * - The modules a declaration moved between are found by `split-groups.ts`,
 *   and each group takes in the modules its names need by
 *   `group-closure.ts`.
 *
 * - A module that runs code as it loads counts too, since a claim rests on
 *   what the code says, not on when it runs.
 *
 * - Only a history with no merge is read, as `renamed-sources.ts` says, and
 *   not a record with an uncommitted re-stamp, which git can't compare with;
 *   a module with uncommitted changes holds nothing here, since what it holds
 *   at `HEAD` isn't what it holds now.
 */

import type { UnseenCommits } from "./check-file.ts";
import type { CitingFile } from "./check-history.ts";
import type { HeadChanges } from "./git-renames.ts";
import type { Outcome } from "./outcome.ts";
import type { SplitTrace } from "./split-trace.ts";

import { toPathKey } from "./git.ts";
import {
  makeModuleReader,
  type ModuleReader,
  traceClosed,
} from "./group-closure.ts";
import { readHeldPaths, readHeldStamp } from "./renamed-sources.ts";
import {
  type GroupFinder,
  HEAD,
  isReadableModule,
  makeGroupFinder,
  nameBoth,
} from "./split-groups.ts";

/** A record whose cited modules may have been split. */
type SplitCandidate = {
  /** The modules it cites now. @example `["src/a.ts", "src/b.ts"]` */
  citedModules: readonly string[];

  /** Its unseen commits. @example `{ lastSeen, unseen, … }` */
  commits: UnseenCommits;

  /** The record, as read. @example `readCheckedFile({ … })` */
  file: CitingFile["file"];

  /** The path it had at `lastSeen`. @example "kb/a.md" */
  heldPath: string;

  /** Its newest re-stamp or sign-off, as a full hash. @example "5e6f7a8b…" */
  lastSeen: string;
};

/** What a split did to a record's cited modules. */
type SplitMarks = {
  /**
   * The modules the record cited then that each one that counts as seen
   * holds a declaration of, by its `toPathKey`.
   *
   * @example `new Map([["src/b.ts", ["src/a.ts"]]])`
   */
  splitOrigins: Map<string, readonly string[]>;

  /** The modules that count as seen. @example `new Set(["src/b.ts"])` */
  splitPaths: Set<string>;

  /**
   * Where the code that left each other one went, by its `toPathKey`.
   *
   * @example `new Map([["src/a.ts", ["src/b.ts"]]])`
   */
  splitTargets: Map<string, readonly string[]>;
};

/**
 * Mark the cited modules of each record in `unseen` that a split moved code
 * into or out of since its newest re-stamp or sign-off, as
 * `UnseenCommits.splitPaths`, `UnseenCommits.splitOrigins` and
 * `UnseenCommits.splitTargets`.
 *
 * - Every module is read once for the whole check, and a group two records
 *   share, from the same re-stamp, is traced once.
 *
 * @returns why git couldn't say, one line a record, which then keeps its
 *   findings.
 */
export function markSplitSources(params: {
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
   * Read, once for the whole check, `HEAD`'s commit and what changed from it
   * to the working tree.
   *
   * @example `() => readWorkingTree(repoRoot)`
   */
  readSinceHead: () => Outcome<HeadChanges>;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /**
   * Each record's unseen commits, by its path from the repo root, which
   * gets each record's split modules.
   *
   * @example `new Map([["kb/a.md", { lastSeen, unseen, … }]])`
   */
  unseen: Map<string, UnseenCommits>;
}): string[] {
  const { cited, isLinear, readSinceHead, repoRoot, unseen } = params;
  const candidates = isLinear ? listCandidates({ cited, unseen }) : [];
  const reader = makeModuleReader(repoRoot);
  const failure = reader.read(
    candidates.map(({ heldPath, lastSeen }) => `${lastSeen}:${heldPath}`)
  );

  if (failure !== undefined) {
    return candidates.map(({ file }) =>
      describeFailure({ filePath: file.filePath, reason: failure })
    );
  }

  const records = candidates.map((candidate) => {
    const { citedModules, file, heldPath, lastSeen } = candidate;
    const heldModules = readHeldPaths({
      file,
      heldPath,
      text: reader.texts.get(`${lastSeen}:${heldPath}`),
    }).filter(isReadableModule);

    return {
      candidate,
      heldModules,
      modules: [...new Set([...citedModules, ...heldModules])],
    };
  });

  // Read together here; a failure is said for each record as it's judged.
  reader.read(
    records.flatMap(({ candidate, modules }) =>
      nameBoth({ lastSeen: candidate.lastSeen, modules })
    )
  );

  const findGroups = makeGroupFinder({ reader, repoRoot });
  const traced = new Map<string, Outcome<SplitTrace | undefined>>();
  const failures: string[] = [];

  for (const { candidate, heldModules, modules } of records) {
    const { citedModules, commits, file, lastSeen } = candidate;
    const marks = judgeRecord({
      citedModules,
      findGroups,
      heldModules,
      lastSeen,
      modules,
      trace: (group) => {
        const key = [lastSeen, ...[...group].sort()].join("\n");
        const trace =
          traced.get(key) ??
          traceGroup({ group, lastSeen, reader, readSinceHead });

        traced.set(key, trace);

        return trace;
      },
    });

    if (marks.isOk) {
      unseen.set(file.filePath, { ...commits, ...marks.value });
    } else {
      failures.push(
        describeFailure({ filePath: file.filePath, reason: marks.reason })
      );
    }
  }

  return failures;
}

/** Say why git couldn't tell which of a record's modules were split. */
function describeFailure(params: {
  /** The record's path from the repo root. @example "kb/a.md" */
  filePath: string;

  /** Why git couldn't say. @example "fatal: …" */
  reason: string;
}): string {
  const { filePath, reason } = params;

  return `Couldn't tell which sources of ${filePath} were split: ${reason}; T006 to T008 judge them as before.`;
}

/**
 * Say whether a record read all a cited module holds now, and, for one it
 * cited before, still cites all it held then.
 *
 * - The module is one `split-groups.ts` found, so it was whole declarations
 *   at the earlier commit, and none traced there means it held none; none
 *   traced at the later one may also mean it can't be read or has
 *   uncommitted changes, so it's never seen.
 */
function isSeen(params: {
  /**
   * The modules it cites now, by `toPathKey`.
   *
   * @example `new Set(["src/b.ts"])`
   */
  citedKeys: ReadonlySet<string>;

  /** The module, from the repo root. @example "src/b.ts" */
  filePath: string;

  /**
   * The modules it cited then, by `toPathKey`.
   *
   * @example `new Set(["src/a.ts"])`
   */
  heldKeys: ReadonlySet<string>;

  /**
   * Where each declaration of its group is at the other commit.
   *
   * @example `{ after: [{ filePath, name: "run", sameIn }], before: [] }`
   */
  trace: SplitTrace;
}): boolean {
  const { citedKeys, filePath, heldKeys, trace } = params;
  const holds = trace.after.filter((each) => each.filePath === filePath);
  const held = trace.before.filter((each) => each.filePath === filePath);

  return (
    holds.some(({ name }) => name !== undefined) &&
    holds.every(({ sameIn }) =>
      sameIn.some((each) => heldKeys.has(toPathKey(each)))
    ) &&
    (!heldKeys.has(toPathKey(filePath)) ||
      held.every(({ sameIn }) =>
        sameIn.some((each) => citedKeys.has(toPathKey(each)))
      ))
  );
}

/**
 * Judge a record's cited modules, group by group, or say why git couldn't
 * read one.
 */
function judgeRecord(params: {
  /** The modules it cites now. @example `["src/a.ts", "src/b.ts"]` */
  citedModules: readonly string[];

  /**
   * Find the groups of modules a declaration moved between.
   *
   * @example `makeGroupFinder({ reader, repoRoot })`
   */
  findGroups: GroupFinder;

  /** The modules it cited then. @example `["src/a.ts"]` */
  heldModules: readonly string[];

  /** Its newest re-stamp or sign-off, as a full hash. @example "5e6f7a8b…" */
  lastSeen: string;

  /** The modules it cites now or cited then. @example `["src/a.ts"]` */
  modules: readonly string[];

  /**
   * Trace a group of modules from the record's re-stamp to `HEAD`.
   *
   * @example
   * ```ts
   * (group) => traceGroup({ group, lastSeen, reader, readSinceHead })
   * ```
   */
  trace: (group: ReadonlySet<string>) => Outcome<SplitTrace | undefined>;
}): Outcome<SplitMarks> {
  const { citedModules, findGroups, heldModules, lastSeen, modules, trace } =
    params;
  const groups = findGroups({ lastSeen, modules });

  if (!groups.isOk) {
    return groups;
  }

  const citedKeys = new Set(citedModules.map(toPathKey));
  const heldKeys = new Set(heldModules.map(toPathKey));
  const splitOrigins = new Map<string, readonly string[]>();
  const splitPaths = new Set<string>();
  const splitTargets = new Map<string, readonly string[]>();

  for (const group of groups.value) {
    const traced = trace(group);

    if (!traced.isOk) {
      return traced;
    }

    if (traced.value === undefined) {
      continue;
    }

    for (const filePath of citedModules.filter((each) => group.has(each))) {
      const judged = { filePath, trace: traced.value };
      const targets = listTargets(judged);

      if (isSeen({ citedKeys, heldKeys, ...judged })) {
        splitPaths.add(filePath);

        splitOrigins.set(
          toPathKey(filePath),
          listOrigins({ heldKeys, ...judged })
        );
      } else if (targets.length > 0) {
        splitTargets.set(toPathKey(filePath), targets);
      }
    }
  }

  return { isOk: true, value: { splitOrigins, splitPaths, splitTargets } };
}

/**
 * List the records that cite a module with an unseen commit, neither
 * import-only nor the new path of a rename, or one that's gone with no
 * rename to say where.
 */
function listCandidates(params: {
  /** Each file read, with its cited paths. @example `[{ file, paths }]` */
  cited: readonly CitingFile[];

  /**
   * Each record's unseen commits.
   *
   * @example `new Map([["kb/a.md", commits]])`
   */
  unseen: ReadonlyMap<string, UnseenCommits>;
}): SplitCandidate[] {
  const { cited, unseen } = params;

  return cited.flatMap(({ file, paths }) => {
    const commits = unseen.get(file.filePath);
    const lastSeen = readHeldStamp({ commits, file });

    if (
      commits === undefined ||
      lastSeen === undefined ||
      commits.hasUncommittedStamp
    ) {
      return [];
    }

    const { importOnlyPaths, renamedPaths } = commits;
    const explained = new Set([
      ...renamedPaths.keys(),
      ...[...renamedPaths.values()].map(toPathKey),
    ]);
    const citedModules = paths.filter(isReadableModule);
    const hasUnseen = citedModules.some(
      (filePath) =>
        !importOnlyPaths.has(filePath) &&
        !explained.has(toPathKey(filePath)) &&
        file
          .readChanges(filePath)
          .some(
            ({ commit }) =>
              commit !== undefined && commits.unseen.has(commit.hash)
          )
    );

    return hasUnseen
      ? [
          {
            citedModules,
            commits,
            file,
            heldPath: lastSeen.path,
            lastSeen: lastSeen.hash,
          },
        ]
      : [];
  });
}

/**
 * List the modules a record cited then that held, unchanged, a declaration a
 * module holds now, the module itself apart, sorted.
 */
function listOrigins(params: {
  /** The module, from the repo root. @example "src/b.ts" */
  filePath: string;

  /**
   * The modules it cited then, by `toPathKey`.
   *
   * @example `new Set(["src/a.ts"])`
   */
  heldKeys: ReadonlySet<string>;

  /**
   * Where each declaration of its group is at the other commit.
   *
   * @example `{ after: [{ filePath, name: "run", sameIn }], before: [] }`
   */
  trace: SplitTrace;
}): string[] {
  const { filePath, heldKeys, trace } = params;

  return [
    ...new Set(
      trace.after.flatMap((each) =>
        each.filePath === filePath && each.name !== undefined
          ? each.sameIn.filter(
              (origin) => origin !== filePath && heldKeys.has(toPathKey(origin))
            )
          : []
      )
    ),
  ].sort();
}

/** List the modules a split moved a module's code to, sorted. */
function listTargets(params: {
  /** The module, from the repo root. @example "src/a.ts" */
  filePath: string;

  /**
   * Where each declaration of its group is at the other commit.
   *
   * @example `{ after: [], before: [{ filePath, name: "run", sameIn }] }`
   */
  trace: SplitTrace;
}): string[] {
  const { filePath, trace } = params;

  return [
    ...new Set(
      trace.before.flatMap((each) =>
        each.filePath === filePath && !each.sameIn.includes(filePath)
          ? each.sameIn
          : []
      )
    ),
  ].sort();
}

/**
 * Trace a group from a commit to `HEAD`, once it takes in the modules its
 * modules import, or say why git couldn't read one.
 */
function traceGroup(params: {
  /** The group's paths. @example `new Set(["src/a.ts", "src/b.ts"])` */
  group: ReadonlySet<string>;

  /** The earlier commit, as a full hash. @example "5e6f7a8b…" */
  lastSeen: string;

  /** The modules read from git. @example `makeModuleReader(repoRoot)` */
  reader: ModuleReader;

  /**
   * Read, once, `HEAD`'s commit and what changed from it to the working tree.
   *
   * @example `() => readWorkingTree(repoRoot)`
   */
  readSinceHead: () => Outcome<HeadChanges>;
}): Outcome<SplitTrace | undefined> {
  const { group, lastSeen, reader, readSinceHead } = params;
  const sinceHead = readSinceHead();

  if (!sinceHead.isOk) {
    return sinceHead;
  }

  let failure: string | undefined;
  const value = traceClosed({
    comparison: { after: HEAD, before: lastSeen },
    group,
    read: (names) => {
      const reason = reader.read(names);

      failure ??= reason;

      return reason;
    },
    texts: reader.texts,
    uncommitted: sinceHead.value.changes.touched,
  });

  return failure === undefined
    ? { isOk: true, value }
    : { isOk: false, reason: failure };
}
