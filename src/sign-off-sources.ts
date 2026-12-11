/*
 * The check `okf sign-off` makes on the files a record cites: each must be
 * the same at the head as at the commit the record's draft comment was
 * written for, so a sign-off doesn't sign over a change to one the comment
 * didn't show, as `T007` warns of one under `--strict`.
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
 * - The comment's commit is read too, so a commit GitHub no longer has, as
 *   after a force-push, isn't read as every path missing on both sides.
 */
import type { GitHubClient } from "./github-client.ts";
import type { Outcome } from "./outcome.ts";
import type { Refusal, SignTarget } from "./sign-off-plan.ts";

import { readCheckedFile } from "./check-engine.ts";
import { readCitedSources } from "./cited-sources.ts";
import { formatOwnText } from "./draft-wording.ts";
import { readRepoText, type RepoFile } from "./github-contents.ts";
import { findOwningBundle } from "./repo-paths.ts";
import { readParsed } from "./spec-readers.ts";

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

/**
 * Check each record's cited files at the head against the commit its draft
 * comment was written for, refusing each record one of them changed for.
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
  const { bundleDirs, client, files, head, retry, targets } = params;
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
  const refused: Refusal[] = [];
  const unchanged: string[] = [];

  for (const { commit, path, paths } of cited) {
    if (paths.length === 0) {
      unchanged.push(path);
    } else if (!read.isOk) {
      refused.push({
        path,
        reason: `couldn't have the files it cites checked against its line in the sign-off comment: ${formatOwnText(read.reason)}; ${retry}`,
      });
    } else if (read.value.get(commit) === undefined) {
      refused.push({
        path,
        reason: `has a line in the sign-off comment written for commit ${commit.slice(0, 7)}, which GitHub no longer has, as after a force-push, so the files it cites can't be checked against it; check the record against them, re-stamp it with \`okf touch\`, and push, then ${retry} once the OKF check has run`,
      });
    } else {
      const changed = paths.filter(
        (cites) =>
          read.value.get(`${commit}:${cites}`) !==
          read.value.get(`${head}:${cites}`)
      );

      if (changed.length === 0) {
        unchanged.push(path);
      } else {
        refused.push({
          path,
          reason: `cites ${nameChanged(changed)} after the sign-off comment listed it; check the record against ${changed.length === 1 ? "it" : "them"}, re-stamp it with \`okf touch\`, and push, then ${retry} once the OKF check has run`,
        });
      }
    }
  }

  return { refused, unchanged };
}

/**
 * Take every path as present at the head: `readCheckedFile` keeps this for
 * the rules that check links, none of which run here, and the sign-off reads
 * no tree it could check against.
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
