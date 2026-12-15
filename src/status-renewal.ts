/*
 * Which signed-off records `okf status` lists as `renew`: those a file they
 * cite changed under since they were last seen, found by running `T007`
 * itself, as `okf verify` finds the records it signs off again.
 *
 * - An uncommitted change to a cited file doesn't count, as it doesn't for
 *   `okf verify`: no sign-off commit clears it. It's left out of the history
 *   `T007` reads, rather than its finding dropped, since `T007` names only a
 *   path's newest change, which would hide a committed one under it.
 *
 * - A shallow clone's history ends early, so `T007` can't be trusted there:
 *   the read is skipped, and the report says why, rather than call every
 *   record settled.
 */

import type { Candidate } from "./records.ts";
import type { BundleContext } from "./run-context.ts";

import { buildCheckReport } from "./check-engine.ts";
import { readBundles } from "./check-read.ts";
import { isShallowRepo, toPathKey } from "./git.ts";
import { SOURCE_CHANGED_RULE } from "./source-rules.ts";

/** What `readRenewals` found. */
export type Renewals = {
  /**
   * The cited files that changed under each record, from the repo root,
   * sorted, by the record's path as `toPathKey` spells it.
   *
   * @example `new Map([["docs/decisions/a.md", ["src/a.ts"]]])`
   */
  changedSources: ReadonlyMap<string, readonly string[]>;

  /**
   * Why some or all records couldn't be judged, each naming what failed;
   * empty when every record was.
   *
   * @example `["Couldn't read the history of src/a.ts: …"]`
   */
  failures: readonly string[];
};

/** What `okf status` says in a shallow clone, where `T007` isn't run. */
export const SHALLOW_CLONE =
  "This is a shallow clone, so okf status can't tell which signed-off records' cited files changed; fetch the full history, such as with actions/checkout's fetch-depth: 0.";

/** What a run with no record its signer signed off finds. */
const NO_RENEWALS: Renewals = { changedSources: new Map(), failures: [] };

/**
 * Read which of the loaded records' cited files changed since they were last
 * seen, as `T007` reports them, saying why for whatever couldn't be read.
 *
 * - Read only when a record's signer's sign-off is current, since only such
 *   a record can be `renew`.
 */
export function readRenewals(params: {
  /** The records loaded for the report. @example `[]` */
  candidates: readonly Candidate[];

  /** The repo and bundles to read. @example `buildBundleContext(…)` */
  context: BundleContext;

  /**
   * The one record, from the repo root, whose cited files' history is read,
   * or `undefined` for every record's.
   *
   * @example "docs/decisions/a.md"
   */
  onlyPath: string | undefined;
}): Renewals {
  const { candidates, context, onlyPath } = params;

  if (!candidates.some(({ state }) => state === "verified")) {
    return NO_RENEWALS;
  }

  if (isShallowRepo(context.repoRoot)) {
    return { changedSources: new Map(), failures: [SHALLOW_CLONE] };
  }

  const read = readBundles({ context, onlyPath, shouldReadBranch: false });

  if (!read.isOk) {
    return {
      changedSources: new Map(),
      failures: [
        `Couldn't tell which records' cited files changed: ${read.reason}`,
      ],
    };
  }

  const { bundles, historyFailures, skipped } = read.value;
  const { findings } = buildCheckReport({
    bundles: bundles.map((bundle) => ({
      ...bundle,
      files: bundle.files.map((file) => ({
        ...file,
        readChanges: (filePath: string) =>
          file
            .readChanges(filePath)
            .filter(({ commit }) => commit !== undefined),
      })),
    })),
    rules: [SOURCE_CHANGED_RULE],
    skipped,
  });
  const changed = new Map<string, Set<string>>();

  for (const { path, sources = [] } of findings) {
    const key = toPathKey(path);
    const found = changed.get(key) ?? new Set<string>();

    for (const source of sources) {
      found.add(source.path);
    }

    changed.set(key, found);
  }

  // Only a loaded record's file counts: one the report skips itself, or
  // didn't ask about, would be said twice or to no purpose.
  const loadedKeys = new Set(
    candidates.map(({ filePath }) => toPathKey(filePath))
  );

  return {
    changedSources: new Map(
      [...changed].map(([key, paths]) => [key, [...paths].sort()])
    ),
    failures: [
      ...historyFailures,
      ...skipped
        .filter(({ path }) => loadedKeys.has(toPathKey(path)))
        .map(({ reason }) => reason),
    ],
  };
}
