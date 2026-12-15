/*
 * The check `okf sign-off` makes on the files a record cites: each must be
 * the same at the head as at the commit the record's line in the sign-off
 * comment names, so a sign-off doesn't sign over a change to one the
 * comment didn't show, as `T007` notes one.
 *
 * - `cited-objects.ts` compares them, as `okf review-comments` does before
 *   it keeps a line's commit, so a change the sign-off refuses moves the
 *   line to the head at the next OKF check, and asking again then passes.
 */

import type { GitHubClient } from "./github-client.ts";
import type { RepoFile } from "./github-contents.ts";
import type { Refusal, SignTarget } from "./sign-off-plan.ts";

import { compareCitedObjects } from "./cited-objects.ts";
import { formatOwnText } from "./draft-wording.ts";

/** What the check let through, and what it refused. */
export type SourcesChecked = {
  /**
   * The records it refused, in the order given.
   *
   * @example `[{ path: "docs/a.md", reason: "cites `src/a.ts`, which …" }]`
   */
  refused: readonly Refusal[];

  /** The records it let through, in the order given. @example ["docs/b.md"] */
  unchanged: readonly string[];
};

/** How many changed files a refusal names before it counts the rest. */
const NAMED_FILES = 3;

/** Joins the files a refusal names, as "a, b, and c". */
const LIST_FORMAT = new Intl.ListFormat("en-US", { type: "conjunction" });

/** What a refusal adds for a record whose line the next OKF check moves. */
const AFTER_CHECK =
  "once the OKF check has run, which lists it again at the head, or verify it in a terminal: run `okf verify` and push";

/**
 * Check each record's cited files at the head against the commit its line
 * in the sign-off comment names, refusing each record one of them changed
 * for.
 *
 * - A record whose text can't be read, or that cites nothing in the repo,
 *   passes, since there's nothing to compare, and the sign-off refuses a
 *   record it can't read on its own.
 *
 * - A failed read refuses every record that cites a file, since none can be
 *   shown to be unchanged.
 */
export async function checkCitedSources(params: {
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

  /** How to ask again, as a clause. @example "post the command again" */
  retry: string;

  /**
   * The records to check, each with its comment's commit.
   *
   * @example `[{ commit: "e8da3644…", path: "kb/a.md" }]`
   */
  targets: readonly SignTarget[];
}): Promise<SourcesChecked> {
  const { retry, targets } = params;
  const compared = await compareCitedObjects(params);
  const refused: Refusal[] = [];
  const unchanged: string[] = [];

  for (const { commit, path } of targets) {
    const comparison = compared.get(path);

    switch (comparison?.kind) {
      case "changed": {
        const { changed } = comparison;

        refused.push({
          path,
          reason: `cites ${nameChanged(changed)} after the sign-off comment listed it; check the record against ${changed.length === 1 ? "it" : "them"}, then ${retry} ${AFTER_CHECK}`,
        });

        break;
      }

      case "failed": {
        refused.push({
          path,
          reason: `couldn't have the files it cites checked against its line in the sign-off comment: ${formatOwnText(comparison.reason)}; ${retry}`,
        });

        break;
      }

      case "gone": {
        refused.push({
          path,
          reason: `has a line in the sign-off comment written for commit ${commit.slice(0, 7)}, which GitHub no longer has, as after a force-push, so the files it cites can't be checked against it; check the record against them, then ${retry} ${AFTER_CHECK}`,
        });

        break;
      }

      default: {
        unchanged.push(path);
      }
    }
  }

  return { refused, unchanged };
}

/**
 * Name the changed files a refusal lists, at most a few by path, with a
 * count of the rest.
 */
function nameChanged(paths: readonly string[]): string {
  const named = paths.slice(0, NAMED_FILES).map((path) => formatOwnText(path));
  const rest = paths.length - named.length;
  const more =
    rest === 0 ? [] : [`${String(rest)} more ${rest === 1 ? "file" : "files"}`];

  return `${LIST_FORMAT.format([...named, ...more])}, which changed`;
}
