/*
 * A runner for `okf check` over a scratch repo, for its tests, imported as
 * `#test/check`.
 *
 * - The lines a run prints are kept in arrays emptied before each test, so a
 *   test file reads them from one `useCheck()` at its top.
 */

import { beforeEach } from "vitest";

import type { DraftPolicy } from "../src/config.ts";
import type { HouseRules } from "../src/house-rules-config.ts";
import type { BundleContext } from "../src/run-context.ts";

import { runCheck } from "../src/check.ts";
import { type TestRepo, useTestRepo } from "./repo.ts";

/** How a test runs `okf check`, each flag off unless it's set. */
export type CheckParams = {
  /**
   * The bundles, from the repo root.
   *
   * @example `["kb"]`
   */
  bundleDirs?: readonly string[];

  /**
   * How a draft is reported, from `okf.drafts`.
   *
   * @example "block"
   */
  drafts?: DraftPolicy | undefined;

  /**
   * The `okf.exclude` globs.
   *
   * @example `["kb/drafts"]`
   */
  excludeGlobs?: readonly string[];

  /**
   * How to print the report.
   *
   * @example "text"
   */
  format?: "json" | "text";

  /**
   * The house rules turned on, from `okf.rules`.
   *
   * @example `{ "tags-sorted": "error" }`
   */
  houseRules?: HouseRules;

  /**
   * Whether `--changed` scopes the report to changed files.
   *
   * @example true
   */
  isChanged?: boolean;

  /**
   * Whether `--dry-run` writes none of the fixes.
   *
   * @example true
   */
  isDryRun?: boolean;

  /**
   * Whether `--fix` fixes what it can first.
   *
   * @example true
   */
  isFix?: boolean;

  /**
   * Whether it runs in GitHub Actions.
   *
   * @example false
   */
  isGitHubActions?: boolean;

  /**
   * Whether a warning fails the run.
   *
   * @example false
   */
  isStrict?: boolean;

  /** Where to write the drafts' findings. @example "/tmp/drafts.json" */
  reviewFile?: string;

  /** The pull request's head, for the review file. @example "e8da3644…" */
  reviewHead?: string;

  /** Every actor whose sign-off counts. @example ["human:jjloneman"] */
  signers?: readonly string[];
};

/**
 * Give each test a fresh scratch repo and a way to run `okf check` over it,
 * keeping the lines each run prints.
 */
export function useCheck(): {
  /** Run `okf check` over the repo's bundles. @example `check({})` */
  check: (params: CheckParams) => number;

  /** The run's data lines, printed as they are. @example [] */
  data: string[];

  /** The run's error lines. @example [] */
  errors: string[];

  /** The run's info lines. @example [] */
  infos: string[];

  /** The current test's scratch repo. @example `createTestRepo()` */
  repo: TestRepo;
} {
  const { repo } = useTestRepo();
  const data: string[] = [];
  const errors: string[] = [];
  const infos: string[] = [];

  beforeEach(() => {
    data.length = 0;
    errors.length = 0;
    infos.length = 0;
  });

  const check = (params: CheckParams): number => {
    const {
      bundleDirs = ["kb"],
      drafts,
      excludeGlobs = [],
      format = "text",
      houseRules = {},
      isChanged = false,
      isDryRun = false,
      isFix = false,
      isGitHubActions = false,
      isStrict = false,
      reviewFile,
      reviewHead,
      signers = [],
    } = params;
    const context: BundleContext = {
      bundleDirs,
      cwd: repo.root,
      excludeGlobs,
      output: {
        data: (text) => data.push(text),
        error: (message) => errors.push(message),
        info: (message) => infos.push(message),
      },
      repoRoot: repo.root,
    };

    return runCheck({
      context,
      drafts,
      format,
      houseRules,
      isChanged,
      isDryRun,
      isFix,
      isGitHubActions,
      isStrict,
      reviewFile,
      reviewHead,
      signers,
    });
  };

  return { check, data, errors, infos, repo };
}
