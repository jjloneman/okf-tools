import { rmSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";

import { useCli } from "#test/cli";

/** One bundle and one signer. */
const CONFIG = JSON.stringify({
  okf: { bundles: ["kb"], verifiedBy: "human:a" },
});

/** The current test's scratch repo, the lines each run prints, and `okf`. */
const { infos, repo, runOkf } = useCli(CONFIG);

/** The record, signed off, that cites the workflow. */
const RECORD = "kb/a.md";

/** The workflow it cites. */
const WORKFLOW = ".github/workflows/ci.yml";

/** Where `okf check` writes what the sign-off comment lists. */
const REVIEW_FILE = "review.json";

/** What each reader says when the workflow's change counts. */
const COUNTS = { check: true, review: true, status: true, verify: true };

/** What each reader says when it doesn't. */
const TRIVIAL = { check: false, review: false, status: false, verify: false };

/**
 * Write the workflow, its one action pinned to a version.
 *
 * @param version - The version, such as `7.0.1`.
 */
function pin(version: string): void {
  const sha = version.replaceAll(/\D/gu, "").padEnd(40, "0");

  repo.write(
    WORKFLOW,
    [
      "on: push",
      "jobs:",
      "  build:",
      "    runs-on: ubuntu-latest",
      "    steps:",
      `      - uses: actions/checkout@${sha} # v${version}`,
      "",
    ].join("\n")
  );
}

/** Run `okf`, and give what it printed. */
async function print(...args: string[]): Promise<string> {
  infos.length = 0;
  await runOkf({ args });

  return infos.join("\n");
}

/** Read whether each command asks for the record to be verified again. */
async function readEveryReader(): Promise<{
  /** Whether `okf check` notes `T007` on it. @example true */
  check: boolean;

  /** Whether the sign-off comment asks for it. @example true */
  review: boolean;

  /** Whether `okf status` says a file it cites changed. @example true */
  status: boolean;

  /** Whether `okf verify` signs it off again. @example true */
  verify: boolean;
}> {
  const checked = await print("check", "--review-file", REVIEW_FILE);
  const review = repo.read(REVIEW_FILE);

  rmSync(path.join(repo.root, REVIEW_FILE));

  const status = await print("status");
  const text = repo.read(RECORD);

  await print("verify", "--yes", RECORD);

  return {
    check: checked.includes("T007"),
    review: review.includes('"T007"'),
    status: status.includes("Cited file changed since sign-off"),
    verify: repo.read(RECORD) !== text,
  };
}

beforeEach(() => {
  repo.write("kb/index.md", '---\nokf_version: "0.3"\n---\n\n# KB\n');
  pin("7.0.1");

  repo.write(
    RECORD,
    [
      "---",
      "type: Decision",
      'title: "A"',
      'description: "About A."',
      "sources:",
      `  - { id: ci, resource: ../${WORKFLOW}, title: ${WORKFLOW} }`,
      "status: stable",
      "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
      "verified: [{ by: human:a, at: 2026-10-02T13:30:00Z }]",
      `---\n\n# A\n\nClaim A.[^ci]\n\n[^ci]: \`${WORKFLOW}\`.\n`,
    ].join("\n")
  );

  repo.commitAll("sign off a");
});

describe("every reader of a cited workflow's change", () => {
  test.each([
    {
      change: (): void => {
        pin("7.1.0");
        repo.commitAll("bump checkout");
      },
      description: "a pin moved within its major",
      expected: TRIVIAL,
    },
    {
      change: (): void => {
        pin("7.1.0");
        repo.commitAll("bump checkout");
        pin("7.2.0");
        repo.commitAll("bump checkout again");
      },
      description: "two bumps within its major",
      expected: TRIVIAL,
    },
    {
      change: (): void => {
        repo.git("switch", "--quiet", "--create", "side");
        pin("7.1.0");
        repo.commitAll("bump checkout");
        repo.git("switch", "--quiet", "main");
        repo.write("c.md", "c\n");
        repo.commitAll("add c");
        repo.git("merge", "--quiet", "--no-edit", "side");
      },
      description: "a bump within its major, merged",
      expected: TRIVIAL,
    },
    {
      change: (): void => {
        pin("8.0.0");
        repo.commitAll("bump checkout");
        pin("7.0.1");
        repo.commitAll("revert the bump");
      },
      description: "a major bump that was reverted",
      expected: TRIVIAL,
    },
    {
      change: (): void => {
        pin("8.0.0");
        repo.commitAll("bump checkout");
      },
      description: "a major bump",
      expected: COUNTS,
    },
    {
      change: (): void => {
        pin("8.0.0");
        repo.commitAll("bump checkout");
        pin("8.1.0");
        repo.commitAll("bump checkout again");
      },
      description: "a major bump, then a minor one",
      expected: COUNTS,
    },
    {
      change: (): void => {
        pin("7.1.0");
        repo.write(WORKFLOW, repo.read(WORKFLOW).replace("build:", "test:"));
        repo.commitAll("bump checkout and rename the job");
      },
      description: "a bump in the same commit as another change",
      expected: COUNTS,
    },
    {
      change: (): void => {
        repo.git("switch", "--quiet", "--create", "side");
        pin("8.0.0");
        repo.commitAll("bump checkout");
        repo.git("switch", "--quiet", "main");
        repo.write("c.md", "c\n");
        repo.commitAll("add c");
        repo.git("merge", "--quiet", "--no-edit", "side");
      },
      description: "a major bump, merged",
      expected: COUNTS,
    },
  ])("agrees on $description", async ({ change, expected }) => {
    // Given - a signed-off record, then its cited workflow changed
    change();

    // When - asking each command about the record
    const readers = await readEveryReader();

    // Then - every one says the same
    expect(readers).toStrictEqual(expected);
  });

  test("counts a workflow added after the record was signed off", async () => {
    // Given - a signed-off record whose cited workflow wasn't there then
    repo.git("rm", "--quiet", "--cached", WORKFLOW);
    repo.git("commit", "--quiet", "--amend", "--no-edit");
    repo.commitAll("add the workflow");

    // When - asking each command about the record
    const readers = await readEveryReader();

    // Then - there's no earlier text to compare, so it counts
    expect(readers).toStrictEqual(COUNTS);
  });
});
