/*
 * The commands that read a cited file's history beside `okf check`, over one
 * renamed in a history with a merge.
 */

import { beforeEach, describe, expect, test } from "vitest";

import { useCli } from "#test/cli";
import { record } from "#test/records";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli(
  JSON.stringify({
    okf: { bundles: ["docs/decisions"], verifiedBy: "human:jjloneman" },
  })
);

/** The record's path. */
const RECORD = "docs/decisions/e.md";

/** A signed-off record citing a file in `src/`. @param name - Its name. */
function cite(name: string): string {
  return record([
    "type: Decision",
    "title: E",
    "status: stable",
    "generated: { by: claude-code/model, at: 2026-10-01T10:00:00Z }",
    "verified: [{ by: human:jjloneman, at: 2026-10-02T10:00:00Z }]",
    "sources:",
    `  - { resource: ../../src/${name}.ts }`,
  ]);
}

/** Commit an unrelated file, so a branch has something to merge. */
function commitNote(): void {
  repo.write("notes.txt", "note\n");
  repo.commitAll("add a note");
}

/** Run `okf` from the repo root, its earlier lines cleared. */
async function runLines(...args: string[]): Promise<{
  /** Its exit code. @example 0 */
  code: number;

  /** The lines it printed. @example `["[okf] …"]` */
  lines: string[];
}> {
  errors.length = 0;
  infos.length = 0;

  const code = await runOkf({ args });

  return { code, lines: [...errors, ...infos] };
}

beforeEach(() => {
  repo.write("src/a.ts", "export const a = 1;\n");
  repo.write(RECORD, cite("a"));
  repo.commitAll("add the record");
});

describe("a cited file renamed on a merged branch", () => {
  beforeEach(() => {
    repo.git("switch", "--quiet", "--create", "side");
    repo.git("mv", "src/a.ts", "src/b.ts");
    repo.commitAll("rename a");
    repo.git("switch", "--quiet", "main");
    commitNote();
    repo.git("merge", "--quiet", "--no-edit", "side");
  });

  test("is followed by okf format", async () => {
    // When - formatting the record, which still cites the old path
    const { code } = await runLines("format");

    // Then - it cites the new one, and nothing else changed
    expect(code).toBe(0);
    expect(repo.read(RECORD)).toBe(cite("b"));
  });

  test("leaves the record signed off for okf status and okf verify", async () => {
    // Given - the record following the rename
    repo.write(RECORD, cite("b"));
    repo.commitAll("follow a");

    // When - reading its state, and signing it off again
    const status = await runLines("status", "--format", "json");
    const verify = await runLines("verify", "--yes", RECORD);

    // Then - it's still signed off, so there's nothing to sign
    expect(status.lines.join("\n")).toContain('"state": "verified"');
    expect(status.lines.join("\n")).not.toContain('"state": "renew"');
    expect(verify.code).toBe(2);
  });
});

test("okf check passes a branch that follows a rename main made before it", async () => {
  // Given - a file renamed on main, then followed on a branch that merged a
  // newer main
  repo.git("mv", "src/a.ts", "src/b.ts");
  repo.commitAll("rename a");
  repo.git("switch", "--quiet", "--create", "side");
  repo.write(RECORD, cite("b"));
  repo.commitAll("follow a");
  repo.git("switch", "--quiet", "main");
  commitNote();
  repo.git("update-ref", "refs/remotes/origin/main", "main");

  repo.git(
    "symbolic-ref",
    "refs/remotes/origin/HEAD",
    "refs/remotes/origin/main"
  );

  repo.git("switch", "--quiet", "side");
  repo.git("merge", "--quiet", "--no-edit", "main");

  // When - checking the branch
  const { lines } = await runLines("check", "--format", "json");

  // Then - neither the path nor the record counts as changed
  expect(lines.join("\n")).toContain('"findings"');
  expect(lines.join("\n")).not.toMatch(/"T00[678]"/u);
});
