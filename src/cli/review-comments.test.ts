import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { useCli } from "#test/cli";

import { run } from "../cli.ts";
import { EXIT_CODES } from "../exit-codes.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo } = useCli();

describe("run as okf review-comments", () => {
  beforeEach(() => {
    vi.stubEnv("GITHUB_TOKEN", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  /** Run `okf review-comments` from the repo root. */
  function runReviewComments(args: string[]): Promise<number> {
    return run({
      args: ["review-comments", ...args],
      cwd: repo.root,
      isInteractive: false,
      program: "okf",
    });
  }

  test("prints its usage for --help", async () => {
    // When - asking for help
    const code = await runReviewComments(["--help"]);

    // Then - its own usage on stdout
    expect(code).toBe(EXIT_CODES.ok);
    expect(infos.join("\n")).toContain(
      "[okf] usage: okf review-comments <file>"
    );
  });

  test("prints why and its usage for a usage error", async () => {
    // When - naming no file
    const code = await runReviewComments([]);

    // Then - a usage error, with the usage
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toMatch(
      /Name one file[\s\S]*usage: okf review-comments/u
    );
  });

  test("annotates the drafts outside GitHub Actions", async () => {
    // Given - a drafts file, and no token
    repo.write("drafts.json", "[]\n");

    // When - posting them
    const code = await runReviewComments(["drafts.json"]);

    // Then - it says why it can't post, and passes
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([
      "[okf] GITHUB_TOKEN and GITHUB_REPOSITORY must be set; each draft is an annotation instead.",
    ]);
  });
});
