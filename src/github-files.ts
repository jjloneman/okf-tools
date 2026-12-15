/*
 * The GitHub call that lists the files a pull request changes, for
 * `okf review-comments`, over the client's session.
 */

import type { Session } from "./github-client.ts";

/** The files a pull request changes, as `okf review-comments` reads them. */
export type ChangedFiles = {
  /**
   * The files the pull request adds, which its base doesn't hold at their
   * paths, as GitHub's diff says; a renamed file isn't one.
   *
   * @example `new Set(["docs/new.md"])`
   */
  added: Set<string>;

  /**
   * Each changed file's blob: at the head, or the base's for a file the
   * pull request removes.
   *
   * @example `new Map([["docs/a.md", "3b18e51…"]])`
   */
  blobs: Map<string, string>;

  /** The files the pull request removes. @example `new Set(["docs/b.md"])` */
  removed: Set<string>;
};

/** GitHub lists at most 3,000 files of a pull request: 30 pages. */
const MAX_FILE_PAGES = 30;

/** The page size GitHub's lists take at most. */
const PAGE_SIZE = 100;

/**
 * List each file the pull request changes, with its blob, which it adds,
 * and which it removes, since a removed file's blob is the base's, not one
 * at the head.
 *
 * - GitHub gives no blob for a file it can't diff, such as one too large;
 *   no comment can be made on it either, so it's left out.
 */
export async function listChangedFiles(
  session: Session
): Promise<ChangedFiles> {
  const { number, owner, repo } = session.target;
  const files: ChangedFiles = {
    added: new Set(),
    blobs: new Map(),
    removed: new Set(),
  };

  for (let page = 1; page <= MAX_FILE_PAGES; page += 1) {
    const { data } = await session.octokit.request(
      "GET /repos/{owner}/{repo}/pulls/{pull_number}/files",
      { owner, page, per_page: PAGE_SIZE, pull_number: number, repo }
    );

    for (const { filename, sha, status } of data) {
      if (typeof sha === "string") {
        files.blobs.set(filename, sha);
      }

      if (status === "added") {
        files.added.add(filename);
      }

      if (status === "removed") {
        files.removed.add(filename);
      }
    }

    if (data.length < PAGE_SIZE) {
      break;
    }
  }

  return files;
}
