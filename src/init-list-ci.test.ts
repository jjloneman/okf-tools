import { afterEach, describe, expect, test, vi } from "vitest";

import { useTestRepo } from "#test/repo";

import { type CiFacts, readCi } from "./init-list-ci.ts";
import { CHECK_WORKFLOW, SIGN_OFF_WORKFLOW } from "./reusable-workflows.ts";

/** The current test's scratch repo. */
const { repo } = useTestRepo();

/** The workflow file the tests write. */
const CI_PATH = ".github/workflows/ci.yml";

/** A `package.json` with a script that checks, and ones that don't. */
const MANIFEST = {
  scripts: {
    check: "pnpm lint && okf check --strict",
    indirect: "pnpm run check",
    lint: "eslint .",
    "okf:check": "okf check",
  },
};

/** Read what the scratch repo's workflows do, with the manifest's scripts. */
function read(isSource = false): CiFacts {
  return readCi({ isSource, manifest: MANIFEST, repoRoot: repo.root });
}

/** Write a workflow whose one job runs one step. */
function writeStep(run: string): void {
  repo.write(
    CI_PATH,
    JSON.stringify({
      jobs: { check: { steps: [{ uses: "a/b@v1" }, { run }] } },
    })
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("readCi", () => {
  test("prints no warning for a tag yaml doesn't know", () => {
    // Given - a job with a tag of its own
    const warn = vi.spyOn(process, "emitWarning").mockReturnValue();
    repo.write(CI_PATH, "jobs:\n  a: !own\n    steps: [{ run: okf check }]\n");

    // When - reading it
    const { checks } = read();

    // Then - it's read, quietly
    expect(checks).toStrictEqual([CI_PATH]);
    expect(warn).not.toHaveBeenCalled();
  });

  test.each([
    { description: "okf check", run: "okf check" },
    { description: "pnpm exec", run: "pnpm exec okf check --strict" },
    {
      description: "npx after another command",
      run: "npm ci && npx okf check",
    },
    { description: "the bin's path", run: "node_modules/.bin/okf check" },
    { description: "okf-tools' source", run: "node src/okf-bin.ts check" },
    { description: "a later line", run: "npm ci\nokf check\n" },
    { description: "a continued line", run: "okf \\\n  check" },
    { description: "a script", run: "pnpm okf:check" },
    { description: "a script by run", run: "npm run check -- --strict" },
    { description: "a script after flags", run: "pnpm run --silent check" },
    { description: "a quoted script", run: 'npm run "okf:check"' },
    { description: "a script after a bare yarn", run: "yarn\nyarn okf:check" },
    {
      description: "a command after a # in double quotes",
      run: String.raw`echo "build \"a\" #1" && okf check`,
    },
    {
      description: "a command after a # in single quotes",
      run: "echo 'build #1' && pnpm okf:check",
    },
  ])("finds a step that checks through $description", ({ run }) => {
    // Given - a workflow with that step
    writeStep(run);

    // When/Then - its file counts
    expect(read()).toStrictEqual({ calls: [], checks: [CI_PATH] });
  });

  test.each([
    { description: "another command", run: "okf status" },
    { description: "a longer word", run: "okf check-links" },
    { description: "another tool", run: "book check" },
    { description: "a comment", run: "pnpm lint # then okf check" },
    { description: "a comment that quotes it", run: "ls # don't 'okf check'" },
    { description: "two lines' words", run: "which okf\ncheck links" },
    { description: "a script that doesn't check", run: "pnpm lint" },
    { description: "a script that runs one that does", run: "pnpm indirect" },
    { description: "a script that isn't there", run: "pnpm run missing" },
  ])("doesn't count $description", ({ run }) => {
    // Given - a workflow with that step
    writeStep(run);

    // When/Then - nothing is found
    expect(read()).toStrictEqual({ calls: [], checks: [] });
  });

  test.each([
    { description: "isn't YAML", text: "jobs: [" },
    { description: "has no jobs", text: "on: push\n" },
    { description: "has a job that isn't one", text: "jobs:\n  a: 1\n" },
  ])("finds nothing in a file that $description", ({ text }) => {
    // Given - a file GitHub wouldn't run
    repo.write(CI_PATH, text);

    // When/Then - it holds nothing
    expect(read()).toStrictEqual({ calls: [], checks: [] });
  });

  test("finds the jobs that call a reusable workflow, with their inputs", () => {
    // Given - a job for each, one commented out, and another repo's
    repo.write(
      CI_PATH,
      [
        "jobs:",
        "  okf:",
        "    uses: jjloneman/okf-tools/.github/workflows/okf-check.yml@abc",
        "    with:",
        "      strict: true",
        "  sign:",
        "    uses: jjloneman/okf-tools/.github/workflows/okf-sign-off.yml@abc",
        "  other:",
        "    uses: someone/else/.github/workflows/okf-check.yml@abc",
        "  # old:",
        "  #   uses: jjloneman/okf-tools/.github/workflows/okf-check.yml@abc",
        "",
      ].join("\n")
    );

    // When/Then - okf-tools' two are found
    expect(read().calls).toStrictEqual([
      { filePath: CI_PATH, inputs: { strict: true }, workflow: CHECK_WORKFLOW },
      { filePath: CI_PATH, inputs: undefined, workflow: SIGN_OFF_WORKFLOW },
    ]);
  });

  test("counts a local call only in okf-tools' own repo", () => {
    // Given - a job that calls a workflow in the same repo
    repo.write(
      CI_PATH,
      "jobs:\n  okf:\n    uses: ./.github/workflows/okf-check.yml\n"
    );

    // When - reading it as okf-tools, and as any other repo
    const own = read(true);
    const other = read();

    // Then - only okf-tools' is its reusable workflow
    expect(own.calls).toHaveLength(1);
    expect(other.calls).toStrictEqual([]);
  });
});
