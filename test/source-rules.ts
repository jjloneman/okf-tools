/*
 * The source rules run over one fabricated record, for their tests, imported
 * as `#test/source-rules`.
 */

import { DateTime } from "luxon";

import { buildCheckReport } from "../src/check-engine.ts";
import { type FileChange, readCheckedFile } from "../src/check-file.ts";
import { SOURCE_RULES } from "../src/source-rules.ts";
import { record } from "./repo.ts";

/** When the records these tests build were generated. */
export const GENERATED_AT = "2026-10-01T15:00:00Z";

/** The record the source rules are run over. */
const RECORD_PATH = "kb/notes/a.md";

/** A `generated` at `GENERATED_AT`. */
export const GENERATED: string = [
  "generated:",
  `{ by: claude-code/1.0, at: ${GENERATED_AT} }`,
].join(" ");

/** A commit's hashes, by a letter, for a fabricated history. */
export function commit(letter: string): {
  /**
   * The full hash, 40 characters.
   *
   * @example "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
   */
  hash: string;

  /** The short hash, 7 characters. @example "aaaaaaa" */
  shortHash: string;
} {
  return { hash: letter.repeat(40), shortHash: letter.repeat(7) };
}

/**
 * A record of the type `Decision` that cites the given sources, with
 * `GENERATED`, unlike `#test/repo`'s `concept`.
 */
export function concept(lines: readonly string[]): string {
  return record(["type: Decision", GENERATED, ...lines]);
}

/**
 * Run the source rules over one record, `kb/notes/a.md`, and keep one rule's
 * findings, each as `line: severity message`.
 */
export function findHits(params: {
  /**
   * The rule's code.
   *
   * @example "T007"
   */
  code: string;

  /**
   * Whether the record has an uncommitted re-stamp or sign-off; without it,
   * whether it has uncommitted changes, the same thing for a record no
   * commit holds yet.
   *
   * @example false
   */
  hasUncommittedStamp?: boolean;

  /**
   * The changes git knows to each path, by path from the repo root; without
   * the record's own, it has uncommitted changes from when it was generated
   * and no commits, as a record not committed yet has.
   *
   * @example `{ "src/a.ts": [{ at: toSeconds("2026-10-02T00:00:00Z"), … }] }`
   */
  history?: Record<string, readonly FileChange[]>;

  /**
   * The cited paths that changed only in their named imports.
   *
   * @example `["src/a.ts"]`
   */
  importOnlyPaths?: readonly string[];

  /**
   * The old paths in `renamedPaths` whose module changed only where its
   * imports come from.
   *
   * @example `["src/a.ts"]`
   */
  importOnlyRenames?: readonly string[];

  /**
   * The paths that exist, from the repo root.
   *
   * @example `["src/a.ts"]`
   */
  paths?: readonly string[];

  /**
   * The cited paths renamed with no change, or none but where a module's
   * imports come from, each to its new path.
   *
   * @example `{ "src/a.ts": "src/b.ts" }`
   */
  renamedPaths?: Readonly<Record<string, string>>;

  /**
   * The cited modules a split changed that still hold only what the record
   * read.
   *
   * @example `["src/a.ts"]`
   */
  splitPaths?: readonly string[];

  /**
   * The cited modules a split moved code out of, each to the modules it
   * went to.
   *
   * @example `{ "src/a.ts": ["src/b.ts"] }`
   */
  splitTargets?: Readonly<Record<string, readonly string[]>>;

  /**
   * The record's text.
   *
   * @example `concept(["sources: [{ resource: ../../src/a.ts }]"])`
   */
  text: string;

  /**
   * The commits not in the history of the record's re-stamps and sign-offs,
   * by full hash, or `undefined` when git couldn't say; without it, every
   * commit the record didn't make.
   *
   * @example `[commit("a").hash]`
   */
  unseen?: readonly string[] | undefined;
}): string[] {
  const {
    code,
    importOnlyPaths = [],
    importOnlyRenames = [],
    paths = [],
    renamedPaths = {},
    splitPaths = [],
    splitTargets = {},
    text,
  } = params;
  const history: Record<string, readonly FileChange[]> = {
    [RECORD_PATH]: [{ at: toSeconds(GENERATED_AT), commit: undefined }],
    ...params.history,
  };
  const {
    hasUncommittedStamp = history[RECORD_PATH]?.some(
      ({ commit }) => commit === undefined
    ) === true,
  } = params;
  const own = new Set(history[RECORD_PATH]?.map(({ commit }) => commit?.hash));
  const seenCommit = history[RECORD_PATH]?.find(
    ({ commit }) => commit !== undefined
  )?.commit;
  const lastSeen =
    seenCommit === undefined ? undefined : { ...seenCommit, path: RECORD_PATH };
  const unseen =
    "unseen" in params
      ? params.unseen
      : Object.values(history).flatMap((changes) =>
          changes.flatMap(({ commit }) =>
            commit === undefined || own.has(commit.hash) ? [] : [commit.hash]
          )
        );
  const report = buildCheckReport({
    bundles: [
      {
        bundleDir: "kb",
        files: [
          readCheckedFile({
            bundleDir: "kb",
            doesExist: (filePath) => paths.includes(filePath),
            filePath: RECORD_PATH,
            readChanges: (filePath) => history[filePath] ?? [],
            ...(unseen === undefined
              ? {}
              : {
                  readUnseenCommits: (filePath: string) =>
                    filePath === RECORD_PATH
                      ? {
                          comparedStamp: lastSeen,
                          hasUncommittedStamp,
                          importOnlyPaths: new Set(importOnlyPaths),
                          importOnlyRenames: new Set(importOnlyRenames),
                          lastSeen,
                          renamedPaths: new Map(Object.entries(renamedPaths)),
                          restamps: [],
                          splitOrigins: new Map(),
                          splitPaths: new Set(splitPaths),
                          splitTargets: new Map(Object.entries(splitTargets)),
                          unseen: new Set(unseen),
                        }
                      : undefined,
                }),
            text,
          }),
        ],
      },
    ],
    rules: SOURCE_RULES,
    skipped: [],
  });

  return report.findings
    .filter((finding) => finding.code === code)
    .map(
      ({ line, message, severity }) => `${String(line)}: ${severity} ${message}`
    );
}

/** Read a UTC date-time as whole seconds since the epoch. */
export function toSeconds(value: string): number {
  return DateTime.fromISO(value, { zone: "utc" }).toSeconds();
}
