import { mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { useCli } from "#test/cli";
import { record } from "#test/repo";

import { run } from "../cli.ts";
import { EXIT_CODES } from "../exit-codes.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo } = useCli();

describe("run as okf check", () => {
  /** A valid root `index.md`. */
  const rootIndex = '---\nokf_version: "0.3"\n---\n# Index\n';

  beforeEach(() => {
    vi.stubEnv("GITHUB_ACTIONS", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  /** Run `okf check` from the repo root. */
  function runCheck(args: string[]): Promise<number> {
    return run({
      args: ["check", ...args],
      cwd: repo.root,
      isInteractive: false,
      program: "okf",
    });
  }

  test("prints its usage for --help", async () => {
    // When - asking for help
    const code = await runCheck(["--help"]);

    // Then - its own usage on stdout
    expect(code).toBe(EXIT_CODES.ok);
    expect(infos.join("\n")).toContain("[okf] usage: okf check [options]");
    expect(errors).toStrictEqual([]);
  });

  test("prints why and its usage for a usage error", async () => {
    // When - passing a verify flag
    const code = await runCheck(["--yes"]);

    // Then - a usage error, with the usage
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toMatch(/--yes[\s\S]*usage: okf check/u);
  });

  test("checks the configured bundles", async () => {
    // Given - two clean bundles
    repo.write("docs/decisions/index.md", rootIndex);
    repo.write("docs/decisions/a.md", record(["type: Decision", 'title: "A"']));
    repo.write("docs/references/index.md", rootIndex);

    // When - checking them strictly
    const code = await runCheck(["--strict"]);

    // Then - the totals alone
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);
    expect(infos).toStrictEqual([
      "[okf] 3 files checked: 0 errors, 0 warnings, 0 info.",
    ]);
  });

  test("writes --review-file from where it was run", async () => {
    // Given - a draft record
    repo.write("docs/decisions/index.md", rootIndex);
    repo.write(
      "docs/decisions/a.md",
      record(["type: Decision", "status: draft"])
    );
    repo.write("docs/references/index.md", rootIndex);

    // When - checking with a review file
    const code = await runCheck(["--review-file", "drafts.json"]);

    // Then - the draft in the file at the repo root
    expect(code).toBe(EXIT_CODES.ok);
    expect(readFileSync(path.join(repo.root, "drafts.json"), "utf8")).toContain(
      '"code": "T001"'
    );
  });

  test("runs the house rules okf.rules turns on", async () => {
    // Given - a bundle whose record's tags are out of order, and the rule on
    repo.write(
      "package.json",
      `${JSON.stringify({
        okf: { bundles: ["kb"], rules: { "tags-sorted": "error" } },
      })}\n`
    );
    repo.write("kb/index.md", rootIndex);
    repo.write("kb/a.md", record(["type: Decision", "tags: [b, a]"]));

    // When - checking
    const code = await runCheck([]);

    // Then - the house rule's error
    expect(code).toBe(EXIT_CODES.failure);
    expect(infos).toStrictEqual([
      '[okf] kb/a.md:3: error H002 tags-sorted: tags aren\'t sorted: "a" comes after "b"',
      "[okf] 2 files checked: 1 error, 0 warnings, 0 info.",
    ]);
  });

  test.each([
    { args: ["check", "--fix"], description: "okf check --fix" },
    { args: ["format"], description: "okf format" },
  ])("fixes what it can under $description", async ({ args }) => {
    // Given - a record whose tags are out of order, and the rule on
    repo.write(
      "package.json",
      `${JSON.stringify({
        okf: { bundles: ["kb"], rules: { "tags-sorted": "error" } },
      })}\n`
    );
    repo.write("kb/index.md", rootIndex);
    repo.write("kb/a.md", record(["type: Decision", "tags: [b, a]"]));

    // When - fixing
    const code = await run({
      args,
      cwd: repo.root,
      isInteractive: false,
      program: "okf",
    });

    // Then - fixed, and nothing left
    expect(code).toBe(EXIT_CODES.ok);
    expect(infos).toStrictEqual([
      "[okf] Fixed kb/a.md.",
      "[okf] 2 files checked: 0 errors, 0 warnings, 0 info.",
    ]);
    expect(repo.read("kb/a.md")).toBe(
      record(["type: Decision", "tags: [a, b]"])
    );
  });

  test.each([
    { args: ["--help"], channel: "info", code: EXIT_CODES.ok },
    { args: ["--yes"], channel: "error", code: EXIT_CODES.failure },
    { args: ["kb/a.md"], channel: "error", code: EXIT_CODES.failure },
  ])("prints okf format's usage for $args", async ({ args, channel, code }) => {
    // When - asking okf format for help, or passing a verify flag
    const exitCode = await run({
      args: ["format", ...args],
      cwd: repo.root,
      isInteractive: false,
      program: "okf",
    });

    // Then - its own usage
    expect(exitCode).toBe(code);
    expect((channel === "info" ? infos : errors).join("\n")).toContain(
      "usage: okf format [options]"
    );
  });

  test("prints annotations in GitHub Actions", async () => {
    // Given - a bundle named with --bundle, with a bad log heading
    repo.write("notes/index.md", rootIndex);
    repo.write("notes/log.md", "## May 1\n");
    vi.stubEnv("GITHUB_ACTIONS", "true");

    // When - checking it
    const code = await runCheck(["--bundle", "notes"]);

    // Then - the annotation, unprefixed, and a failure
    expect(code).toBe(EXIT_CODES.failure);
    expect(infos).toStrictEqual([
      '::error file=notes/log.md,line=1,title=E005 log-date-heading::a log.md date heading must be YYYY-MM-DD (§9); found "May 1"',
      '[okf] notes/log.md:1: error E005 log-date-heading: a log.md date heading must be YYYY-MM-DD (§9); found "May 1"',
      "[okf] 2 files checked: 1 error, 0 warnings, 0 info.",
    ]);
  });

  test("fails when no bundles are configured", async () => {
    // Given - a config naming no bundles
    repo.write("package.json", "{}\n");

    // When - checking
    const code = await runCheck([]);

    // Then - why, and exit 1
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toContain("package.json");
    expect(infos).toStrictEqual([]);
  });

  test("reports an unexpected error instead of throwing", async () => {
    // Given - a package.json that's a folder, so reading it throws
    rmSync(path.join(repo.root, "package.json"));
    mkdirSync(path.join(repo.root, "package.json"));

    // When - checking
    const code = await runCheck([]);

    // Then - the error, and exit 1
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toContain("EISDIR");
  });
});
