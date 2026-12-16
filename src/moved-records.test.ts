import { rmSync } from "node:fs";
import path from "node:path";
import { describe, expect, test, vi } from "vitest";

import { useCheck } from "#test/check";
import { record, ROOT_INDEX } from "#test/records";

import * as trivialEdit from "./trivial-edit.ts";

vi.mock(import("./trivial-edit.ts"), { spy: true });

/** The current test's scratch repo, and `okf check` over it. */
const { check, data, repo } = useCheck();

/** Build a signed-off record that cites some files. */
function citing(resources: readonly string[]): string {
  return record([
    "type: Decision",
    'generated: { by: "claude-code/1", at: "2026-01-01T00:00:00Z" }',
    'verified: [{ by: "human:a", at: "2026-01-02T00:00:00Z" }]',
    "sources:",
    ...resources.map((resource) => `  - { resource: ${resource} }`),
  ]);
}

/** Say how many `T006` findings the last check printed. */
function countHits(): number {
  return data.join("\n").split('"T006"').length - 1;
}

/**
 * Move some records no one signed off, and the paths a signed-off one cites
 * them by, then count the bodies a check reads.
 *
 * @param count - How many records move.
 */
function countReads(count: number): number {
  const names = Array.from(
    { length: count },
    (_, index) => `n${String(index)}`
  );

  repo.write("kb/index.md", ROOT_INDEX);
  repo.write("kb/a.md", citing(names.map((name) => `${name}.md`)));

  for (const name of names) {
    repo.write(`kb/${name}.md`, unsigned({ link: "a.md", name }));
  }

  repo.git("switch", "--quiet", "main");
  repo.commitAll(`add ${String(count)} records`);
  repo.git("switch", "--quiet", "--force-create", "branch");

  for (const name of names) {
    repo.write(`kb/sub/${name}.md`, unsigned({ link: "../a.md", name }));
    rmSync(path.join(repo.root, `kb/${name}.md`));
  }

  repo.write("kb/a.md", citing(names.map((name) => `sub/${name}.md`)));
  vi.mocked(trivialEdit.normalizeBody).mockClear();
  data.length = 0;
  check({ format: "json" });

  return vi.mocked(trivialEdit.normalizeBody).mock.calls.length;
}

/** Build a record no one signed off, which links to another. */
function unsigned(params: {
  /** The link's target. @example "a.md" */
  link: string;

  /** Its title and body. @example "n0" */
  name: string;
}): string {
  const { link, name } = params;

  return `${record(["type: Guide", `title: ${name}`])}\n${name}. See [a](${link}).\n`;
}

describe("readRecordMoves", () => {
  test("reads each body once for a folder of records moved together", () => {
    // When - three records move, then six
    const few = countReads(3);
    const fewHits = countHits();
    const many = countReads(6);

    // Then - each is followed, and twice the records cost at most twice the
    // reads, where a read for each pair would cost four times as many
    expect([fewHits, countHits()]).toStrictEqual([0, 0]);
    expect(many).toBeLessThanOrEqual(2 * few);
  });

  test("follows a stub to its record, not to a file the stub cites", () => {
    // Given - a signed-off record that cites another
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/a.md", citing(["b.md"]));
    repo.write("kb/b.md", unsigned({ link: "a.md", name: "B" }));
    repo.write("kb/c.md", unsigned({ link: "a.md", name: "C" }));
    repo.commitAll("add the records");
    repo.git("switch", "--quiet", "--create", "branch");

    // When - it moves, leaving a stub, and the citation names the stub's
    // source instead
    repo.write("kb/sub/b.md", unsigned({ link: "a.md", name: "Rewritten" }));

    repo.write(
      "kb/b.md",
      "---\ntype: Guide\nstatus: deprecated\nsuperseded_by: /sub/b.md\nsources: [{ resource: c.md }]\n---\n"
    );

    repo.write("kb/a.md", citing(["c.md"]));
    check({ format: "json" });

    // Then - it fails, though it passes when it names where the record went
    expect(countHits()).toBe(1);

    data.length = 0;
    repo.write("kb/a.md", citing(["sub/b.md"]));
    check({ format: "json" });

    expect(countHits()).toBe(0);
  });

  test("follows no stub whose record went to a URL", () => {
    // Given - a signed-off record that cites another
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/a.md", citing(["b.md"]));
    repo.write("kb/b.md", unsigned({ link: "a.md", name: "B" }));
    repo.write("kb/c.md", unsigned({ link: "a.md", name: "C" }));
    repo.commitAll("add the records");
    repo.git("switch", "--quiet", "--create", "branch");

    // When - a stub sends its readers to a page, and the citation is repointed
    repo.write(
      "kb/b.md",
      "---\ntype: Guide\nstatus: deprecated\nsuperseded_by: https://example.com/b\n---\n"
    );

    repo.write("kb/a.md", citing(["c.md"]));
    check({ format: "json" });

    // Then - it fails
    expect(countHits()).toBe(1);
  });

  test("fails a path repointed from a file the base never held", () => {
    // Given - a signed-off record that cites a file no one wrote
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/a.md", citing(["missing.md"]));
    repo.commitAll("add the record");
    repo.git("switch", "--quiet", "--create", "branch");

    // When - the citation names a new record
    repo.write("kb/c.md", unsigned({ link: "a.md", name: "C" }));
    repo.write("kb/a.md", citing(["c.md"]));
    check({ format: "json" });

    // Then - it fails, since nothing pairs the two
    expect(countHits()).toBe(1);
  });
});
