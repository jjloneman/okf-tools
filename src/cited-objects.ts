/*
 * Whether the files a record cites are the same at the head as at the
 * commit the sign-off comment listed it for, which `okf sign-off` checks
 * before it signs and `okf review-comments` checks before it keeps a line's
 * commit, so the two never disagree.
 *
 * - It's narrower than `T007`: a change on the base branch alone isn't
 *   seen, and a path missing at both commits passes, as the decision
 *   record's known limitations say.
 *
 * - The cited paths are read from the record's `sources` at the head, by
 *   the same code `okf check` resolves them with, with no checkout.
 *
 * - Each path is compared by its git object's ID, a blob for a file and a
 *   tree for a folder, read through GitHub's GraphQL API, a hundred to a
 *   query.
 *
 * - The listed commit is read too, so a commit GitHub no longer has, as
 *   after a force-push, isn't read as every path missing on both sides.
 */

import type { GitHubClient } from "./github-client.ts";
import type { Outcome } from "./outcome.ts";

import { readCheckedFile } from "./check-file.ts";
import { readCitedSources } from "./cited-sources.ts";
import { readRepoText, type RepoFile } from "./github-contents.ts";
import { findOwningBundle } from "./repo-paths.ts";
import { readParsed } from "./spec-readers.ts";

/**
 * How a record's cited files compare between its listed commit and the head.
 */
export type CitedComparison =
  | {
      /**
       * Every cited path is the same at both, or the record cites nothing
       * in the repo, or its text can't be read.
       *
       * @example "unchanged"
       */
      kind: "unchanged";
    }
  | {
      /**
       * The cited paths whose objects differ, sorted.
       *
       * @example ["src/a.ts"]
       */
      changed: readonly string[];

      /**
       * At least one cited path differs, or exists at one commit only.
       *
       * @example "changed"
       */
      kind: "changed";
    }
  | {
      /**
       * The listed commit, which GitHub no longer has, as after a
       * force-push, so nothing can be compared with it.
       *
       * @example "gone"
       */
      kind: "gone";
    }
  | {
      /** The read failed, so nothing is known. @example "failed" */
      kind: "failed";

      /** Why GitHub couldn't be read. @example "GitHub answered 502" */
      reason: string;
    };

/** A record to compare, and the commit its line names. */
export type CitedTarget = {
  /** The commit the line names. @example "e8da3644c0b1e8da…" */
  commit: string;

  /** The record, from the repo root. @example "docs/decisions/a.md" */
  path: string;
};

/**
 * Compare each record's cited files at the head with the commit its line
 * names, by each path's git object, in one batch of reads.
 *
 * - A record whose text can't be read, or that cites nothing in the repo,
 *   is unchanged, since there's nothing to compare.
 *
 * - A failed read leaves every record that cites a file failed, since none
 *   can be shown to be unchanged.
 *
 * @returns each record's comparison, by path.
 */
export async function compareCitedObjects(params: {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /** The pull request's client. @example `createGitHubClient(target)` */
  client: Pick<GitHubClient, "readObjectIds">;

  /**
   * The records as the head holds them.
   *
   * @example `new Map([["kb/a.md", { bytes, sha: "78981922", type: "file" }]])`
   */
  files: ReadonlyMap<string, RepoFile>;

  /** The head the records were read at. @example "4c2a9f0e8b1d…" */
  head: string;

  /**
   * The records to compare, each with its line's commit.
   *
   * @example `[{ commit: "e8da3644…", path: "kb/a.md" }]`
   */
  targets: readonly CitedTarget[];
}): Promise<Map<string, CitedComparison>> {
  const { bundleDirs, client, files, head, targets } = params;
  const cited = targets.map((target) => ({
    ...target,
    paths: listCitedPaths({
      bundleDirs,
      filePath: target.path,
      text: readRepoText(files.get(target.path)),
    }),
  }));
  const expressions = cited.flatMap(({ commit, paths }) =>
    paths.length === 0
      ? []
      : [
          commit,
          ...paths.flatMap((path) => [`${commit}:${path}`, `${head}:${path}`]),
        ]
  );
  const read =
    expressions.length === 0
      ? { isOk: true as const, value: new Map<string, string | undefined>() }
      : await client.readObjectIds(expressions);

  return new Map(
    cited.map(({ commit, path, paths }): [string, CitedComparison] => {
      if (paths.length === 0) {
        return [path, { kind: "unchanged" }];
      }

      if (!read.isOk) {
        return [path, { kind: "failed", reason: read.reason }];
      }

      if (read.value.get(commit) === undefined) {
        return [path, { kind: "gone" }];
      }

      const changed = paths.filter(
        (cites) =>
          read.value.get(`${commit}:${cites}`) !==
          read.value.get(`${head}:${cites}`)
      );

      return [
        path,
        changed.length === 0
          ? { kind: "unchanged" }
          : { changed, kind: "changed" },
      ];
    })
  );
}

/**
 * Take every path as present at the head: `readCheckedFile` keeps this for
 * the rules that check links, none of which run here, and no tree is read
 * that it could be checked against.
 */
export function isTakenAsPresent(_filePath: string): boolean {
  return true;
}

/**
 * List the paths in the repo a record's `sources` cite, sorted, as
 * `okf check` resolves them for `T007`, or none when its text can't be
 * read or it's in no bundle.
 */
export function listCitedPaths(params: {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /** The record, from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /**
   * The record's text, or why it couldn't be read.
   *
   * @example `{ isOk: true, value: "---\nsources: …\n---\n" }`
   */
  text: Outcome<string>;
}): string[] {
  const { bundleDirs, filePath, text } = params;
  const bundleDir = findOwningBundle({ bundleDirs, filePath });

  if (!text.isOk || bundleDir === undefined) {
    return [];
  }

  const parsed = readParsed(
    readCheckedFile({
      bundleDir,
      doesExist: isTakenAsPresent,
      filePath,
      text: text.value,
    })
  );

  return parsed === undefined
    ? []
    : [...new Set(readCitedSources(parsed).map(({ path }) => path))].sort();
}
