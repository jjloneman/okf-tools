/*
 * Which cited modules git renamed since a record's newest re-stamp or sign-off
 * with a change only in their layout and where their imports come from, as a
 * module moved to another folder has, so `T008` can say where it went and
 * `T007` doesn't warn about the path it took, as for an exact rename.
 *
 * - git pairs each deleted module with its most similar added one, however
 *   little they share, and `isMovedModule` judges every pair: the same text
 *   with named imports taken out, the same names bound, and every import
 *   naming the same file, each resolved from its own path.
 *
 * - Only a committed move counts: the module at the re-stamp is compared
 *   with the module at `HEAD`, then the pair is chained with the diff from
 *   `HEAD` to the working tree as an exact rename is, so a later `git mv` of
 *   the new path is followed, and any other change since `HEAD` to either
 *   path counts as before.
 *
 * - Any other file keeps the exact rule, since only a module's imports can
 *   change without changing what it says.
 */
import type { UnseenCommits } from "./check-engine.ts";
import type { Outcome } from "./outcome.ts";

import {
  chainRenames,
  type ExactChanges,
  type ExactRename,
  listSimilarRenames,
} from "./git-renames.ts";
import { toPathKey } from "./git.ts";
import { isModulePath, isMovedModule } from "./moved-code.ts";

/** A record whose cited modules may have moved, with the diffs it needs. */
export type MoveCandidate = {
  /**
   * The record's unseen commits, its exact renames marked.
   *
   * @example `{ lastSeen, renamedPaths, unseen, … }`
   */
  commits: UnseenCommits;

  /**
   * `HEAD`'s commit, as a full hash, the one the diffs name.
   *
   * @example "9a8b7c6d…"
   */
  head: string;

  /**
   * The paths the record cited at its newest re-stamp or sign-off, keyed by
   * `toPathKey`.
   *
   * @example `new Set(["src/a.ts"])`
   */
  heldKeys: ReadonlySet<string>;

  /**
   * The record's newest commit that re-stamped or signed it off, as a full
   * hash.
   *
   * @example "5e6f7a8b…"
   */
  lastSeen: string;

  /** The record's path from the repo root. @example "kb/a.md" */
  recordPath: string;

  /**
   * What changed from `HEAD` to the working tree.
   *
   * @example `{ renames: [], touched: new Set() }`
   */
  sinceHead: ExactChanges;

  /**
   * What changed from the re-stamp to `HEAD`, with renames paired only
   * when exact.
   *
   * @example `{ renames: [], touched: new Set(["src/a.ts"]) }`
   */
  toHead: ExactChanges;
};

/**
 * Add to each candidate's `UnseenCommits.renamedPaths` the cited modules git
 * renamed with a change only in their layout and where their imports come from,
 * marking each in `UnseenCommits.importOnlyRenames`.
 *
 * - Candidates with the same re-stamp share one `git diff`, and every
 *   module compared is read in one `git cat-file --batch`.
 *
 * - A pair is kept only from a path the record cited then, and only
 *   between two modules; one with a line break can't be named to git, so
 *   it's left out too.
 *
 * @returns why git couldn't say, one line a record, which then keeps its
 *   exact renames alone.
 */
export function markMovedModules(params: {
  /**
   * The records to read.
   *
   * @example `[{ commits, head, heldKeys, lastSeen, recordPath, … }]`
   */
  candidates: readonly MoveCandidate[];

  /**
   * Read files at commits, each named `<commit>:<path>`, in one
   * `git cat-file --batch`.
   *
   * @example `(names) => readTextsAt({ names, repoRoot })`
   */
  readTexts: (
    names: readonly string[]
  ) => Outcome<Map<string, string | undefined>>;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /**
   * Each record's unseen commits, by its path from the repo root, which
   * gets each candidate's moved modules beside its exact renames.
   *
   * @example `new Map([["kb/a.md", { renamedPaths, … }]])`
   */
  unseen: Map<string, UnseenCommits>;
}): string[] {
  const { candidates, readTexts, repoRoot, unseen } = params;
  const diffs = new Map<string, Outcome<ExactRename[]>>();
  const listed = candidates.map((candidate) => {
    const { head, heldKeys, lastSeen, toHead } = candidate;
    const pairs =
      diffs.get(lastSeen) ??
      listSimilarRenames({
        from: lastSeen,
        paths: [...toHead.touched].filter((filePath) => isModulePath(filePath)),
        repoRoot,
        to: head,
      });

    diffs.set(lastSeen, pairs);

    return {
      candidate,
      pairs: pairs.isOk
        ? {
            isOk: true as const,
            value: pairs.value.filter(
              ({ from, to }) =>
                heldKeys.has(toPathKey(from)) &&
                isModulePath(from) &&
                isModulePath(to) &&
                !from.includes("\n") &&
                !to.includes("\n")
            ),
          }
        : pairs,
    };
  });
  const names = [
    ...new Set(
      listed.flatMap(({ candidate, pairs }) =>
        pairs.isOk
          ? pairs.value.flatMap(({ from, to }) => [
              `${candidate.lastSeen}:${from}`,
              `${candidate.head}:${to}`,
            ])
          : []
      )
    ),
  ];
  const texts =
    names.length === 0
      ? { isOk: true as const, value: new Map<string, string | undefined>() }
      : readTexts(names);
  const failures: string[] = [];

  for (const { candidate, pairs } of listed) {
    const { commits, head, lastSeen, recordPath, sinceHead, toHead } =
      candidate;

    if (!pairs.isOk) {
      failures.push(describeFailure({ reason: pairs.reason, recordPath }));

      continue;
    }

    if (pairs.value.length === 0) {
      continue;
    }

    if (!texts.isOk) {
      failures.push(describeFailure({ reason: texts.reason, recordPath }));

      continue;
    }

    const kept = pairs.value.filter(({ from, to }) =>
      isMovedModule({
        before: {
          filePath: from,
          text: texts.value.get(`${lastSeen}:${from}`),
        },
        now: { filePath: to, text: texts.value.get(`${head}:${to}`) },
      })
    );
    const keptKeys = new Set(kept.map(({ from }) => toPathKey(from)));

    /*
     * Only the kept moves, followed on through the working tree: the chain
     * also hands back the working tree's own exact renames, which the exact
     * diff has already judged against the paths the record held.
     */
    const moved = chainRenames({
      sinceHead,
      toHead: { renames: kept, touched: toHead.touched },
    }).filter(({ from }) => keptKeys.has(toPathKey(from)));

    if (moved.length === 0) {
      continue;
    }

    unseen.set(recordPath, {
      ...commits,
      importOnlyRenames: new Set(moved.map(({ from }) => toPathKey(from))),
      renamedPaths: new Map([
        ...commits.renamedPaths,
        ...moved.map(({ from, to }) => [toPathKey(from), to] as const),
      ]),
    });
  }

  return failures;
}

/** Say why git couldn't tell which of a record's modules moved. */
function describeFailure(params: {
  /** Why git couldn't say. @example "fatal: …" */
  reason: string;

  /** The record's path from the repo root. @example "kb/a.md" */
  recordPath: string;
}): string {
  const { reason, recordPath } = params;

  return `Couldn't tell which sources of ${recordPath} moved with only their layout and imports changed: ${reason}; T007 and T008 report them as before.`;
}
