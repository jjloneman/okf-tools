/*
 * Records citing a source, and dated commits, for the tests of how `okf
 * check` reads a cited source's history.
 */

import { execFileSync } from "node:child_process";

import type { TestRepo } from "./repo.ts";

import { record } from "./records.ts";

/** A `generated` from 2026-10-01. */
export const GENERATED_LINE =
  "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }";

/** A record generated in 2026 that cites `src/a.ts`. */
export const CITING: string = record([
  "type: Decision",
  GENERATED_LINE,
  "sources: [{ resource: ../src/a.ts }]",
]);

/** The same record, citing `src/lib/a.ts` with the same stamp. */
export const CITING_NEW: string = CITING.replace(
  "../src/a.ts",
  "../src/lib/a.ts"
);

/**
 * Commit everything in the scratch repo, authored and committed at a time,
 * as a rebase or a back-dated commit leaves it.
 */
export function commitAtTime(params: {
  /** When it was authored and committed. @example "2026-10-05T15:00:00Z" */
  at: string;

  /** The commit message. @example "edit a" */
  message: string;

  /** The scratch repo. @example repo */
  repo: TestRepo;
}): void {
  const { at, message, repo } = params;

  repo.git("add", "--all");

  execFileSync("git", ["commit", "--quiet", "-m", message], {
    cwd: repo.root,
    env: { ...process.env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/** Read a commit's subject. */
export function readSubject(params: {
  /** The commit. @example "HEAD" */
  hash: string;

  /** The scratch repo. @example repo */
  repo: TestRepo;
}): string {
  const { hash, repo } = params;

  return repo.git("log", "-1", "--format=%s", hash).trim();
}
