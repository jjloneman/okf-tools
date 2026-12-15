/*
 * What the tests of `runInteractive` share: the scratch repo's records and the
 * run's context, over `#test/clack`'s stand-in for the prompts.
 */

import { confirm, multiselect } from "@clack/prompts";
import { afterEach, beforeEach, vi } from "vitest";

import type { RunContext } from "../src/run-context.ts";

import { createOutput } from "../src/output.ts";
import {
  draftRecord,
  useTestRepo,
  VERIFIED_BY,
  verifiedRecord,
} from "./repo.ts";

/**
 * Gives each test a scratch repo of three records on a `feature` branch, with
 * the prompts picking every selectable record and confirming, and clears the
 * mocks after it.
 *
 * - Call it at the top of a file that mocks clack with `mockClack`.
 *
 * @returns The scratch repo, and `context`, the context for both bundles in it.
 * @example `const { context, repo } = useInteractiveRepo()`
 */
export function useInteractiveRepo(): {
  /**
   * The context for both bundles in the scratch repo, over the overrides.
   *
   * @example `context({ shouldCommit: false })`
   */
  context: (overrides?: Partial<RunContext>) => RunContext;

  /**
   * The current test's scratch repo, fresh for each test.
   *
   * @example `repo.root`
   */
  repo: ReturnType<typeof useTestRepo>["repo"];
} {
  const { repo } = useTestRepo();

  beforeEach(() => {
    repo.write("docs/decisions/a.md", draftRecord("A"));

    repo.write(
      "docs/decisions/b.md",
      verifiedRecord({ by: VERIFIED_BY, title: "B" })
    );

    repo.write("docs/references/c.md", draftRecord("C"));
    repo.commitAll("add records");
    repo.git("checkout", "--quiet", "-b", "feature");

    // By default the person picks every selectable record and confirms.
    vi.mocked(multiselect).mockImplementation(({ options }) =>
      Promise.resolve(
        options
          .filter((option) => option.disabled !== true)
          .map(({ value }) => value)
      )
    );

    vi.mocked(confirm).mockResolvedValue(true);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  return {
    context: (overrides = {}) => ({
      bundleDirs: ["docs/decisions", "docs/references"],
      cwd: repo.root,
      excludeGlobs: [],
      output: createOutput("okf"),
      repoRoot: repo.root,
      shouldCommit: true,
      staleIn: undefined,
      style: "match",
      verifiedBy: VERIFIED_BY,
      ...overrides,
    }),
    repo,
  };
}
