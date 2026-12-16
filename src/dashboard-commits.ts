/*
 * Which commit each record's hidden line in the dashboard names: the one it
 * was listed at while the record and every file it cites are the same, and
 * the commit read otherwise.
 *
 * - `compareCitedObjects` decides it, as it does for the sign-off comment
 *   and for `okf sign-off`, over the clone's own objects rather than
 *   GitHub's API, so a line it keeps is one a sign-off would take.
 */

import type { WaitingRecord } from "./dashboard-records.ts";
import type { DraftLine } from "./sign-off-lines.ts";

import { compareCitedObjects } from "./cited-objects.ts";
import { readLocalObjectIds } from "./git-objects.ts";
import { type RepoFile, toGitBlobId } from "./github-contents.ts";

/**
 * Read the commit each record's line keeps from the issue's text now, by
 * path; a record not listed there, changed since, or citing a file that
 * changed since has none.
 */
export async function readKeptCommits(params: {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /**
   * Each record's line in the issue now, by path.
   *
   * @example `new Map([["docs/a.md", { blob: "3b18…", … }]])`
   */
  earlier: ReadonlyMap<string, DraftLine>;

  /** The commit the records were read at. @example "4c2a9f0e8b1d…" */
  head: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** The records that wait. @example `[{ path: "docs/a.md", … }]` */
  waiting: readonly WaitingRecord[];
}): Promise<Map<string, string>> {
  const { bundleDirs, earlier, head, repoRoot, waiting } = params;
  const files = new Map<string, RepoFile>();
  const targets = waiting.flatMap(({ blob, path, text }) => {
    const line = earlier.get(path);

    if (line?.blob !== blob) {
      return [];
    }

    const bytes = Buffer.from(text);

    // By the text's own ID, since a checkout that converts line endings
    // holds other bytes than the blob.
    files.set(path, { bytes, sha: toGitBlobId(bytes), type: "file" });

    return [{ commit: line.commit, path }];
  });
  const compared = await compareCitedObjects({
    bundleDirs,
    client: {
      readObjectIds: (expressions) =>
        Promise.resolve({
          isOk: true,
          value: readLocalObjectIds({ expressions, repoRoot }),
        }),
    },
    files,
    head,
    targets,
  });
  const kept = new Map<string, string>();

  for (const { commit, path } of targets) {
    if (compared.get(path)?.kind === "unchanged") {
      kept.set(path, commit);
    }
  }

  return kept;
}
