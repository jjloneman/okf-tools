/*
 * Scratch history for the tests of `markImportOnlyPaths`: a record citing
 * `src/a.ts`, the module and the helpers it imports, and dated commits.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { vi } from "vitest";

import type { FileChange, UnseenCommits } from "../src/check-engine.ts";
import type { TestRepo } from "./repo.ts";

import { readCheckedFile } from "../src/check-engine.ts";
import { readSourceHistory } from "../src/check-history.ts";
import { readSourcePaths } from "../src/source-rules.ts";
import { record } from "./repo.ts";

/** A record generated in 2026 that cites `src/a.ts`. */
export const CITING: string = record([
  "type: Decision",
  "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
  "sources: [{ resource: ../src/a.ts }]",
]);

/** When the first dated commit is made, in seconds since the epoch. */
const FIRST_COMMIT_AT = 1_790_000_000;

/** The seconds in an hour, for `commitAt`'s dates. */
const SECONDS_PER_HOUR = 3600;

/** A module that imports a helper and calls it. */
export const MODULE: string = [
  'import { helper } from "./helper.ts";',
  "",
  "export function run(): number {",
  "  return helper();",
  "}",
  "",
].join("\n");

/** The helper `MODULE` imports, which a move takes to `src/lib/`. */
export const HELPER: string = [
  "export type Count = number;",
  "",
  "/** Count one. */",
  "export function helper(): Count {",
  "  return 1;",
  "}",
  "",
].join("\n");

/**
 * Write the record citing `src/a.ts`, the module, and its helpers.
 *
 * @param repo - The scratch repo.
 */
export function addCited(repo: TestRepo): void {
  repo.write("src/a.ts", MODULE);
  writeHelpers(repo);
  repo.write("kb/a.md", CITING);
}

/**
 * Commit a record citing `src/a.ts` beside the file's first text and the
 * helpers it imports, then commit the file's second text, as a later change
 * lands.
 */
export function changeCited(params: {
  /**
   * The file's text when the record is added.
   *
   * @example "export const a = 1;"
   */
  before: string;

  /** The file's text after. @example MODULE.replace("./", "./lib/") */
  now: string;

  /** The scratch repo. @example repo */
  repo: TestRepo;
}): void {
  const { before, now, repo } = params;

  repo.write("src/a.ts", before);
  writeHelpers(repo);
  repo.write("kb/a.md", CITING);
  repo.commitAll("add the record");
  repo.write("src/a.ts", now);
  repo.commitAll("edit a");
}

/**
 * Commit everything at a set time, so `git log` lists commits on two
 * branches in a known order.
 */
export function commitAt(params: {
  /** Hours after the first commit. @example 2 */
  date: number;

  /** The commit message. @example "add the record" */
  message: string;

  /** The scratch repo. @example repo */
  repo: TestRepo;

  /** What to change before committing. @example `() => addCited(repo)` */
  write: () => void;
}): void {
  const { date, message, repo, write } = params;
  const stamp = `${String(FIRST_COMMIT_AT + date * SECONDS_PER_HOUR)} +0000`;

  vi.stubEnv("GIT_AUTHOR_DATE", stamp);
  vi.stubEnv("GIT_COMMITTER_DATE", stamp);
  write();
  repo.commitAll(message);
}

/**
 * Read the history of records in the scratch repo, as `okf check` does, and
 * say which cited paths each changed only in where its named imports come
 * from, sorted.
 */
export function readImportOnly(params: {
  /** The records, from the repo root. @example `["kb/a.md"]` */
  records: readonly string[];

  /** The scratch repo. @example repo */
  repo: TestRepo;
}): {
  /**
   * Why git couldn't say, one line each.
   *
   * @example `["Couldn't tell which sources of kb/a.md …"]`
   */
  failures: string[];

  /**
   * Each record's import-only paths, by its path from the repo root.
   *
   * @example `new Map([["kb/a.md", ["src/a.ts"]]])`
   */
  importOnly: Map<string, readonly string[]>;
} {
  const { records, repo } = params;
  const history = new Map<string, readonly FileChange[]>();
  const unseen = new Map<string, UnseenCommits>();
  const cited = records.map((filePath) => {
    const file = readCheckedFile({
      bundleDir: "kb",
      doesExist: (target) => existsSync(path.join(repo.root, target)),
      filePath,
      readChanges: (target) => history.get(target) ?? [],
      text: repo.read(filePath),
    });

    return { file, paths: readSourcePaths(file) };
  });

  const failures = readSourceHistory({
    cited,
    hasHead: true,
    history,
    repoRoot: repo.root,
    unseen,
  });

  return {
    failures,
    importOnly: new Map(
      [...unseen].map(([filePath, { importOnlyPaths }]) => [
        filePath,
        [...importOnlyPaths].sort(),
      ])
    ),
  };
}

/**
 * Write the modules `MODULE`'s names may come from: `src/helper.ts`, and its
 * code moved to `src/lib/helper.ts` and `src/count.ts`.
 *
 * @param repo - The scratch repo.
 */
export function writeHelpers(repo: TestRepo): void {
  repo.write("src/helper.ts", HELPER);
  repo.write("src/lib/helper.ts", HELPER.replace("/** Count one. */\n", ""));
  repo.write("src/count.ts", "/** A count. */\nexport type Count = number;\n");
}
