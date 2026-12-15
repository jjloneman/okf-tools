import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { unwrap, useTestRepo } from "#test/repo";

import { listCommitChanges, readWorkingTree } from "./git-renames.ts";
import { type Arrival, readRecordOrigins } from "./record-arrivals.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** How many bytes a damaged blob loses from its end, its checksum included. */
const CUT_BYTES = 20;

/** Commit the working tree, and give what it changed as an arrival. */
function arriveAt(filePath: string): Arrival {
  repo.commitAll("move");

  const [after = "", before = ""] = repo
    .git("rev-parse", "HEAD", "HEAD^")
    .split("\n");
  const changes = unwrap(
    listCommitChanges({ commits: [after], repoRoot: repo.root })
  ).get(after);

  return {
    after,
    before,
    changes: changes ?? { renames: [], touched: new Set() },
    filePath,
  };
}

/** Read where each record came from, each as its path and origin. */
function readOrigins(
  ...arrivals: readonly Arrival[]
): readonly (readonly [string, unknown])[] {
  return unwrap(readRecordOrigins({ arrivals, repoRoot: repo.root })).map(
    ({ arrival, origin }) => [arrival.filePath, origin] as const
  );
}

/** A signed-off record, by its title. */
function signed(title: string): string {
  return [
    "---",
    "type: Decision",
    `title: ${title}`,
    "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
    "verified: [{ by: human:a, at: 2026-10-02T13:30:00Z }]",
    `---\n\n${title}.\n`,
  ].join("\n");
}

describe("readRecordOrigins", () => {
  test("finds each record moved and edited in commits, read together", () => {
    // Given - two records, each moved and edited in a commit of its own
    repo.write("kb/a.md", signed("A"));
    repo.write("kb/b.md", signed("B"));
    repo.commitAll("add");
    repo.git("mv", "kb/a.md", "kb/c.md");
    repo.write("kb/c.md", `${signed("A")}\nMore.\n`);
    const first = arriveAt("kb/c.md");
    repo.git("mv", "kb/b.md", "kb/d.md");
    repo.write("kb/d.md", `${signed("B")}\nMore.\n`);
    const second = arriveAt("kb/d.md");

    // When/Then - each one's old path
    expect(readOrigins(first, second)).toStrictEqual([
      ["kb/c.md", { kind: "found", path: "kb/a.md" }],
      ["kb/d.md", { kind: "found", path: "kb/b.md" }],
    ]);
  });

  test("finds a record moved and edited in the working tree", () => {
    // Given - one moved and edited, not committed
    repo.write("kb/a.md", signed("A"));
    repo.commitAll("add");
    repo.git("mv", "kb/a.md", "kb/c.md");
    repo.write("kb/c.md", `${signed("A")}\nMore.\n`);
    const { changes, head } = unwrap(readWorkingTree(repo.root));

    // When/Then - its path in HEAD, the file there read as gone
    expect(
      readOrigins({
        after: undefined,
        before: head,
        changes,
        filePath: "kb/c.md",
      })
    ).toStrictEqual([["kb/c.md", { kind: "found", path: "kb/a.md" }]]);
  });

  test("finds two records swapped and edited in one commit", () => {
    // Given - two records signed off at different times, each put at the
    // other's path with an edit
    const other = signed("B").replace("10-02T13:30:00Z", "10-03T13:30:00Z");
    repo.write("kb/a.md", signed("A"));
    repo.write("kb/b.md", other);
    repo.commitAll("add");
    repo.write("kb/a.md", `${other}\nMore.\n`);
    repo.write("kb/b.md", `${signed("A")}\nMore.\n`);
    const arrival = arriveAt("kb/a.md");

    // When/Then - each at the other's path
    expect(
      readOrigins(arrival, { ...arrival, filePath: "kb/b.md" })
    ).toStrictEqual([
      ["kb/a.md", { kind: "found", path: "kb/b.md" }],
      ["kb/b.md", { kind: "found", path: "kb/a.md" }],
    ]);
  });

  test("leaves out a record that was there already", () => {
    // Given - one record edited as another is deleted
    repo.write("kb/a.md", signed("A"));
    repo.write("kb/b.md", signed("B"));
    repo.commitAll("add");
    repo.git("rm", "--quiet", "kb/b.md");
    repo.write("kb/a.md", `${signed("A")}\nMore.\n`);

    // When/Then - nothing to say of it
    expect(readOrigins(arriveAt("kb/a.md"))).toStrictEqual([]);
  });

  test("reads only other records that git didn't pair whole", () => {
    // Given - a record that arrives as one goes elsewhere whole, with an
    // index, a script and a file whose name has a line break changed too
    repo.write("kb/a.md", signed("A"));
    repo.write("kb/index.md", signed("I"));
    repo.write("kb/a\nb.md", signed("L"));
    repo.write("kb/x.ts", "export const x = 1;\n");
    repo.commitAll("add");
    repo.git("mv", "kb/a.md", "kb/d.md");
    repo.git("rm", "--quiet", "kb/index.md", "kb/a\nb.md", "kb/x.ts");
    repo.write("kb/c.md", `${signed("A")}\nMore.\n`);

    // When/Then - no other file to have come from, but the one added there
    expect(readOrigins(arriveAt("kb/c.md"))).toStrictEqual([
      ["kb/c.md", { kind: "none" }],
    ]);
  });

  test("leaves out a record whose path has a line break", () => {
    // Given - a record moved and edited to a path git can't name
    repo.write("kb/a.md", signed("A"));
    repo.commitAll("add");
    repo.git("mv", "kb/a.md", "kb/c\nd.md");
    repo.write("kb/c\nd.md", `${signed("A")}\nMore.\n`);

    // When/Then - nothing to say of it
    expect(readOrigins(arriveAt("kb/c\nd.md"))).toStrictEqual([]);
  });

  test("says why when git can't read another file a commit changed", () => {
    // Given - a record moved and edited, and the old one's blob cut
    // short, which git can find but not read
    repo.write("kb/a.md", signed("A"));
    repo.commitAll("add");
    const blob = repo.git("rev-parse", "HEAD:kb/a.md").trim();
    repo.git("mv", "kb/a.md", "kb/c.md");
    repo.write("kb/c.md", `${signed("A")}\nMore.\n`);
    const arrival = arriveAt("kb/c.md");
    const file = path.join(
      repo.root,
      ".git/objects",
      blob.slice(0, 2),
      blob.slice(2)
    );
    chmodSync(file, 0o644);
    writeFileSync(file, readFileSync(file).subarray(0, -CUT_BYTES));

    // When
    const read = readRecordOrigins({
      arrivals: [arrival],
      repoRoot: repo.root,
    });

    // Then - git's reason
    expect(read.isOk ? undefined : read.reason).toMatch(/\S/u);
  });

  test("says why when git can't read the records", () => {
    // Given - an arrival, and a folder git can't run in
    const read = readRecordOrigins({
      arrivals: [
        {
          after: "1".repeat(40),
          before: "2".repeat(40),
          changes: { renames: [], touched: new Set(["kb/a.md", "kb/c.md"]) },
          filePath: "kb/c.md",
        },
      ],
      repoRoot: `${repo.root}/missing`,
    });

    // When/Then - a reason
    expect(read.isOk ? undefined : read.reason).toMatch(/\S/u);
  });
});
