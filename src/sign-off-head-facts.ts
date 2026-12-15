/*
 * What `okf review-comments` reads at the head beside the diff, before it
 * writes the sign-off comment, so a record a cited file changed for is
 * listed where a sign-off can verify it.
 *
 * - A signed-off record the pull request doesn't change is read for its
 *   blob, which its line names.
 *
 * - Each line kept from the earlier comment has its record's cited files
 *   compared between its commit and the head, by the same code `okf
 *   sign-off` checks them with, so a line whose files changed, or whose
 *   commit is gone, moves to the head, and a sign-off of it then passes.
 *
 * - A record's read GitHub fails fails the comment, as any other read
 *   does; a config the head's package.json doesn't give moves no line,
 *   since `okf sign-off` reads the same config and can't sign without it.
 *
 * - Whether the head holds a `T007` commit comes from `okf check`, in the
 *   finding, never from GitHub (see `review-head.ts`).
 */

import type { CheckFinding } from "./check-report.ts";
import type { GitHubClient } from "./github-client.ts";
import type { RepoFile } from "./github-contents.ts";
import type { ChangedFiles } from "./github-files.ts";
import type { Outcome } from "./outcome.ts";
import type { HeadFacts } from "./sign-off-comment.ts";
import type { DraftLine } from "./sign-off-lines.ts";

import { type CitedTarget, compareCitedObjects } from "./cited-objects.ts";
import { readRecordFiles, readSignOffConfig } from "./sign-off-records.ts";

/** What the comparison says of a line whose commit moves to the head. */
const MOVES: ReadonlySet<string> = new Set(["changed", "gone"]);

/**
 * Read what the comment needs at the head beside the diff: the blobs of
 * signed-off records outside the diff, and the lines whose commits move.
 */
export async function readHeadFacts(params: {
  /** The pull request's client. @example `createGitHubClient(target)` */
  client: Pick<GitHubClient, "readFile" | "readObjectIds">;

  /** The head commit the run checked. @example "e8da3644c0b1" */
  commitId: string;

  /**
   * The findings `okf check` reported for the comment.
   *
   * @example `[{ code: "T007", sourceChange: { commit: "1a2b…" }, … }]`
   */
  drafts: readonly CheckFinding[];

  /**
   * The earlier comment's lines, by path, as the bot alone wrote them.
   *
   * @example `new Map([["docs/a.md", { blob: "3b18e51…", … }]])`
   */
  earlier: ReadonlyMap<string, DraftLine>;

  /** The files the pull request changes. @example `{ blobs: …, removed: … }` */
  files: ChangedFiles;
}): Promise<Outcome<Required<HeadFacts>>> {
  const { client, commitId, drafts, earlier, files } = params;
  const drafted = new Set(
    drafts.flatMap(({ code, path }) => (code === "T001" ? [path] : []))
  );
  const renewed = new Set(
    drafts.flatMap(({ path, sourceChange }) =>
      drafted.has(path) || sourceChange?.signedOffAt === undefined ? [] : [path]
    )
  );
  const outside = [...renewed].filter((path) => !files.blobs.has(path));
  const listed = [...earlier.values()].filter(
    ({ path }) => drafted.has(path) || renewed.has(path)
  );
  const read = await readRecordFiles({
    client,
    paths: [...new Set([...listed.map(({ path }) => path), ...outside])].sort(),
    ref: commitId,
  });
  const [failed] = read.failed;

  if (failed !== undefined) {
    return { isOk: false, reason: `${failed.path} ${failed.reason}` };
  }

  const headBlobs = new Map(
    outside.flatMap((path) => {
      const file = read.files.get(path);

      return file === undefined ? [] : [[path, file.sha] as const];
    })
  );

  // A line at another blob moves to the head anyway.
  const targets = listed.flatMap(({ blob, commit, path }) =>
    blob === (files.blobs.get(path) ?? headBlobs.get(path))
      ? [{ commit, path }]
      : []
  );
  const moved = await listMovedPaths({
    client,
    commitId,
    files: read.files,
    targets,
  });

  return moved.isOk
    ? { isOk: true, value: { headBlobs, movedPaths: moved.value } }
    : moved;
}

/**
 * List the records whose lines move to the head: a file they cite changed
 * since the line's commit, or GitHub no longer has that commit.
 */
async function listMovedPaths(params: {
  /** The pull request's client. @example `createGitHubClient(target)` */
  client: Pick<GitHubClient, "readFile" | "readObjectIds">;

  /** The head commit. @example "e8da3644c0b1" */
  commitId: string;

  /**
   * The records as the head holds them.
   *
   * @example `new Map([["kb/a.md", { bytes, sha: "78981922", type: "file" }]])`
   */
  files: ReadonlyMap<string, RepoFile>;

  /**
   * Each line to compare, with its commit.
   *
   * @example `[{ commit: "1a2b…", path: "docs/a.md" }]`
   */
  targets: readonly CitedTarget[];
}): Promise<Outcome<Set<string>>> {
  const { client, commitId, files, targets } = params;

  if (targets.length === 0) {
    return { isOk: true, value: new Set() };
  }

  const config = await readSignOffConfig({ client, ref: commitId });

  /*
   * No line moves when the config can't be read, since `okf sign-off` can't
   * sign without it either, such as where only okf-check.yml's `bundles`
   * input names the bundles.
   */
  if (!config.isOk) {
    return { isOk: true, value: new Set() };
  }

  const compared = await compareCitedObjects({
    bundleDirs: config.value.bundleDirs,
    client,
    files,
    head: commitId,
    targets,
  });
  const moved = new Set<string>();

  for (const [path, comparison] of compared) {
    if (comparison.kind === "failed") {
      return {
        isOk: false,
        reason: `${path}'s cited files couldn't be compared: ${comparison.reason}`,
      };
    }

    if (MOVES.has(comparison.kind)) {
      moved.add(path);
    }
  }

  return { isOk: true, value: moved };
}
