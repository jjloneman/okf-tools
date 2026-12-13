import { mkdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { useOutput } from "#test/output";
import { useTestRepo } from "#test/repo";
import { CHECK_PATH, renderCheck } from "#test/workflows";

import { findOtherCallers, reportOtherCallers } from "./other-callers.ts";
import { CHECK_WORKFLOW, SIGN_OFF_WORKFLOW } from "./reusable-workflows.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** The lines each test's run prints. */
const { infos, output } = useOutput();

/** A `uses:` naming okf-check.yml, at some commit. */
const CHECK_USES = "jjloneman/okf-tools/.github/workflows/okf-check.yml@abc";

describe("findOtherCallers", () => {
  test("finds nothing in a repo with no workflows folder", () => {
    // Given - no .github/workflows

    // When - finding the other callers
    const others = findOtherCallers(repo.root);

    // Then - none
    expect(others).toStrictEqual([]);
  });

  test("finds each workflow file that calls a reusable workflow", () => {
    /*
     * Given - the workflows folder holding:
     *
     * - okf's own check caller, which is skipped;
     *
     * - a .yml file calling okf-check.yml, and a .yaml one calling
     *   okf-sign-off.yml;
     *
     * - one calling neither, a non-workflow file naming the path, and a
     *   folder named like a workflow, which can't be read.
     */
    repo.write(CHECK_PATH, renderCheck());

    repo.write(
      ".github/workflows/ci.yml",
      `jobs:\n  okf:\n    uses: ${CHECK_USES}\n`
    );

    repo.write(
      ".github/workflows/sign.yaml",
      "jobs:\n  s:\n    uses: jjloneman/okf-tools/.github/workflows/okf-sign-off.yml@abc\n"
    );

    repo.write(".github/workflows/other.yml", "jobs: {}\n");
    repo.write(".github/workflows/notes.md", `uses: ${CHECK_USES}\n`);
    mkdirSync(path.join(repo.root, ".github/workflows/folder.yml"));

    // When - finding the other callers
    const others = findOtherCallers(repo.root);

    // Then - the two calling files, sorted, each with its workflow
    expect(others).toStrictEqual([
      { filePath: ".github/workflows/ci.yml", workflow: CHECK_WORKFLOW },
      { filePath: ".github/workflows/sign.yaml", workflow: SIGN_OFF_WORKFLOW },
    ]);
  });

  test.each([
    { description: "a uses", isFound: true, line: `    uses: ${CHECK_USES}` },
    {
      description: "a double-quoted uses",
      isFound: true,
      line: `    uses: "${CHECK_USES}"`,
    },
    {
      description: "a single-quoted uses",
      isFound: true,
      line: `    uses: '${CHECK_USES}'`,
    },
    {
      description: "a step's uses",
      isFound: true,
      line: `      - uses: ${CHECK_USES}`,
    },
    {
      description: "a uses on a Windows line",
      isFound: true,
      line: `    uses: ${CHECK_USES}\r`,
    },
    {
      description: "a commented-out uses",
      isFound: false,
      line: `    # uses: ${CHECK_USES}`,
    },
    {
      description: "the path outside a uses",
      isFound: false,
      line: `    # see ${CHECK_USES}`,
    },
    {
      description: "another repo's workflow",
      isFound: false,
      line: "    uses: someone/okf-tools/.github/workflows/okf-check.yml@abc",
    },
  ])("finds a file by $description: $isFound", ({ isFound, line }) => {
    // Given - a workflow file with the line
    repo.write(".github/workflows/ci.yml", `jobs:\n  okf:\n${line}\n`);

    // When - finding the other callers
    const others = findOtherCallers(repo.root);

    // Then - the file found only for a uses line
    expect(others).toStrictEqual(
      isFound
        ? [{ filePath: ".github/workflows/ci.yml", workflow: CHECK_WORKFLOW }]
        : []
    );
  });
});

describe("reportOtherCallers", () => {
  test("says which caller replaces each file's job", () => {
    // Given - one file calling each reusable workflow
    const others = [
      { filePath: ".github/workflows/ci.yml", workflow: CHECK_WORKFLOW },
      { filePath: ".github/workflows/sign.yml", workflow: SIGN_OFF_WORKFLOW },
    ];

    // When - reporting them
    reportOtherCallers({ others, output });

    // Then - a line for each
    expect(infos).toStrictEqual([
      ".github/workflows/ci.yml also calls okf-check.yml, so both run; remove its job once .github/workflows/okf-check-caller.yml is committed.",
      ".github/workflows/sign.yml also calls okf-sign-off.yml, so both run; remove its job once .github/workflows/okf-sign-off-caller.yml is committed.",
    ]);
  });
});
