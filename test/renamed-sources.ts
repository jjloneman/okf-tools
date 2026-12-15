/*
 * The source history read over a scratch repo's records, as `okf check`
 * reads it, for the tests of `renamed-sources.ts` and `moved-sources.ts`.
 */

import { existsSync } from "node:fs";
import path from "node:path";

import type { TestRepo } from "./repo.ts";

import {
  type FileChange,
  readCheckedFile,
  type UnseenCommits,
} from "../src/check-file.ts";
import { readSourceHistory } from "../src/check-history.ts";
import { readSourcePaths } from "../src/source-rules.ts";

/**
 * Read the history of records in a scratch repo, as `okf check` does, and
 * say which cited paths each had renamed, and which of those moved with
 * their imports changed, sorted.
 */
export function readRenamed(params: {
  /** The records' paths from the repo root. @example `["kb/a.md"]` */
  records: readonly string[];

  /** The scratch repo. @example `useTestRepo().repo` */
  repo: TestRepo;
}): {
  /** Why git couldn't say, one line each. @example `[]` */
  failures: string[];

  /**
   * Each record's paths renamed with their imports changed, by old path.
   *
   * @example `new Map([["kb/a.md", ["src/a.ts"]]])`
   */
  moved: Map<string, string[]>;

  /**
   * Each record's renamed paths, as `from -> to`.
   *
   * @example `new Map([["kb/a.md", ["src/a.ts -> src/lib/a.ts"]]])`
   */
  renamed: Map<string, string[]>;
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
    shouldCountUncommitted: true,
    unseen,
  });

  return {
    failures,
    moved: new Map(
      [...unseen].map(([filePath, { importOnlyRenames }]) => [
        filePath,
        [...importOnlyRenames].sort(),
      ])
    ),
    renamed: new Map(
      [...unseen].map(([filePath, { renamedPaths }]) => [
        filePath,
        [...renamedPaths].map(([from, to]) => `${from} -> ${to}`).sort(),
      ])
    ),
  };
}
