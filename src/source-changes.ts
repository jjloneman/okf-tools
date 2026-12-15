/*
 * The records `okf verify` signs off again because a file they cite changed
 * since their last re-stamp or sign-off, found by running `T007` itself, so
 * verify and `okf check` agree on what each commit to a cited file means.
 *
 * - A sign-off commit counts to `T007` as the record having seen its
 *   sources, so renewing the signer's entry clears the finding once it's
 *   committed, with no new `generated.at`, as OKF v0.3 §5.2 asks.
 *
 * - An uncommitted change to a cited file isn't one: no sign-off commit
 *   clears it, so every run would sign the record off again. Once the file
 *   is committed, the record is signed off again for that commit.
 *
 * - So `T007` runs on each cited file as `HEAD` holds it, rather than have
 *   its finding dropped, since it names only a path's newest change, and an
 *   uncommitted one would hide a commit under it.
 */

import type { Outcome } from "./outcome.ts";
import type { Candidate } from "./records.ts";
import type { BundleContext } from "./run-context.ts";

import { buildCheckReport } from "./check-engine.ts";
import { readBundles } from "./check-read.ts";
import { toPathKey } from "./git.ts";
import { toTerminalLine } from "./output.ts";
import { SOURCE_CHANGED_ADVICE, SOURCE_CHANGED_RULE } from "./source-rules.ts";

/** The records whose cited files changed since they were last seen. */
export type SourceChanges = {
  /**
   * What changed under each such record, one line per cited file, by the
   * record's path as `toPathKey` spells it.
   *
   * @example
   * ```ts
   * new Map([["kb/a.md", ["source ../src/a.ts changed in 1b0764c, …"]]])
   * ```
   */
  changes: ReadonlyMap<string, readonly string[]>;

  /**
   * The records with changes that cite a path the branch changed, by a
   * commit the base doesn't have or uncommitted, which `--changed` lists
   * beside the records the branch changed, as `okf check --changed` does.
   *
   * @example ["kb/a.md"]
   */
  citingPaths: readonly string[];

  /**
   * Why a record's history, or a cited path's, couldn't be read, so its
   * cited files' changes are unknown.
   *
   * @example `["Couldn't read the history of src/a.ts: …"]`
   */
  historyFailures: readonly string[];
};

/** What a run knows when it couldn't read any record's cited files. */
export const NO_SOURCE_CHANGES: SourceChanges = {
  changes: new Map(),
  citingPaths: [],
  historyFailures: [],
};

/** The advice that ends every `T007` message, with the `; ` before it. */
const ADVICE_SUFFIX = `; ${SOURCE_CHANGED_ADVICE}`;

/**
 * Mark each candidate whose cited files changed since it was last seen with
 * what changed, so it can be signed off again.
 */
export function markSourceChanges(params: {
  /** The records loaded for the run. @example `[]` */
  candidates: readonly Candidate[];

  /**
   * What changed under each record, by its `toPathKey`.
   *
   * @example `new Map([["kb/a.md", ["source ../src/a.ts changed in …"]]])`
   */
  changes: ReadonlyMap<string, readonly string[]>;
}): Candidate[] {
  const { candidates, changes } = params;

  return candidates.map((candidate) => {
    const sourceChanges = changes.get(toPathKey(candidate.filePath));

    return sourceChanges === undefined
      ? candidate
      : { ...candidate, sourceChanges };
  });
}

/**
 * Read which records' cited files changed, as `readSourceChanges` does,
 * saying why for each record or path it couldn't read, and going on without
 * any when it can't read the bundles at all.
 *
 * - Not knowing never stops a sign-off: a record whose cited files can't be
 *   read is judged by its own text, as before `T007` was read here.
 */
export function readSourceChangesOrSay(params: {
  /** The repo and bundles to read. @example `buildBundleContext(…)` */
  context: BundleContext;

  /** Where each line goes. @example `output.error` */
  say: (line: string) => void;
}): SourceChanges {
  const { context, say } = params;
  const read = readSourceChanges(context);

  if (!read.isOk) {
    say(
      toTerminalLine(
        `Couldn't tell which records' cited files changed: ${read.reason}`
      )
    );

    return NO_SOURCE_CHANGES;
  }

  // A record whose history can't be read reads as unchanged, so say why.
  for (const reason of read.value.historyFailures) {
    say(toTerminalLine(reason));
  }

  return read.value;
}

/**
 * Read which records' cited files changed since their last re-stamp or
 * sign-off, as `T007` reports them, and which records cite a path the branch
 * changed.
 */
function readSourceChanges(context: BundleContext): Outcome<SourceChanges> {
  const read = readBundles({
    context,
    onlyPath: undefined,
    shouldCountUncommitted: false,
    shouldReadBranch: true,
  });

  if (!read.isOk) {
    return read;
  }

  const { bundles, citingKeys, historyFailures, skipped } = read.value;
  const report = buildCheckReport({
    bundles,
    rules: [SOURCE_CHANGED_RULE],
    skipped,
  });
  const changes = new Map<string, string[]>();
  const citingPaths = new Set<string>();

  for (const { message, path } of report.findings) {
    const key = toPathKey(path);
    const found = changes.get(key) ?? [];

    // Every `T007` message ends with its advice, which the run says itself.
    found.push(message.slice(0, -ADVICE_SUFFIX.length));
    changes.set(key, found);

    if (citingKeys.has(key)) {
      citingPaths.add(path);
    }
  }

  return {
    isOk: true,
    value: { changes, citingPaths: [...citingPaths], historyFailures },
  };
}
