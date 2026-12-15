import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";

import { useCli } from "#test/cli";
import { MOVE_FROM } from "#test/records";
import { OKF_BIN } from "#test/repo";

import { EXIT_CODES } from "./exit-codes.ts";
import { readStubTarget } from "./mv-stub.ts";

/** One bundle, whose records the driver merges. */
const CONFIG = JSON.stringify({ okf: { bundles: ["docs/decisions"] } });

/** The current test's scratch repo, the lines each run prints, and `okf`. */
const { errors, repo, runOkf } = useCli(CONFIG);

/** The body every fabricated record here starts with. */
const BODY = "\n# A\n\nFirst.\n\nLast.\n";

/** A signed-off record with a body, the common ancestor in most tests. */
const BASE = signed({});

/** The record's stub, as `okf mv --stub` writes one. */
const STUB = stub("/c.md");

/**
 * Run the driver on three versions, as git passes them.
 *
 * @returns its exit code.
 */
function merge(params: {
  /** The common ancestor's text. @example `BASE` */
  base: string;

  /** The current side's text. @example `STUB` */
  ours: string;

  /** The other side's text. @example `BASE` */
  theirs: string;
}): Promise<number> {
  const { base, ours, theirs } = params;

  repo.write("base", base);
  repo.write("ours", ours);
  repo.write("theirs", theirs);

  return runOkf({
    args: [
      "merge-driver",
      "--",
      ...["base", "ours", "theirs"].map((name) => path.join(repo.root, name)),
      MOVE_FROM,
    ],
  });
}

/** A fabricated record, signed off by each signer in turn. */
function signed(params: {
  /** Its body, after the frontmatter. @example `"\n# A\n"` */
  body?: string;

  /** When it was signed off again, if it was. @example "2026-10-05" */
  renewedAt?: string;

  /** Its `status` lines. @example ["status: stable"] */
  status?: readonly string[];
}): string {
  const { body = BODY, renewedAt, status = ["status: stable"] } = params;

  return [
    "---",
    "type: Decision",
    "title: A",
    "description: About A.",
    ...status,
    "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
    "verified:",
    "  - { by: human:a, at: 2026-10-02T13:30:00Z }",
    ...(renewedAt === undefined
      ? []
      : [`  - { by: human:b, at: ${renewedAt} }`]),
    `---\n${body}`,
  ].join("\n");
}

/** A fabricated stub of the record, moved to `target`. */
function stub(target: string): string {
  return [
    "---",
    "type: Decision",
    'title: "A (moved)"',
    'description: "Moved; superseded_by names where it is now."',
    "status: deprecated",
    `superseded_by: ${target}`,
    'generated: { by: "okf-tools/0.6.0", at: "2026-10-04T00:00:00Z" }',
    "---\n",
  ].join("\n");
}

describe("okf merge-driver with a stub on one side", () => {
  const signedAgain = signed({ renewedAt: "2026-10-05T00:00:00Z" });
  const edited = signed({ body: BODY.replace("Last.", "Last, and more.") });
  const empty = signed({ body: "" });
  const restamped = BASE.replace(
    "2026-10-01T15:00:00Z",
    "2026-10-03T00:00:00Z"
  );

  test.each([
    { base: BASE, description: "a sign-off", other: signedAgain },
    { base: BASE, description: "a re-stamp", other: restamped },
    { base: BASE, description: "a body edit", other: edited },
    {
      base: empty,
      description: "a sign-off of a record with no body",
      other: signed({ body: "", renewedAt: "2026-10-05T00:00:00Z" }),
    },
  ])(
    "stops, naming the new path, when the other has $description",
    async ({ base, other }) => {
      // Given - each way round: the stub as ours, then as theirs
      const sides = [
        { ours: STUB, theirs: other },
        { ours: other, theirs: STUB },
      ];

      for (const { ours, theirs } of sides) {
        errors.length = 0;

        // When - merging
        const code = await merge({ base, ours, theirs });

        // Then - git stops, and the note says where the change belongs
        expect(code).toBe(EXIT_CODES.failure);

        expect(errors).toStrictEqual([
          "[okf] Stopped the merge of docs/decisions/a.md: one side moved the record to /c.md in its bundle, and left a stub here. Keep the stub, and make the other side's change at the new path.",
        ]);
      }
    }
  );

  test("stops at a merge git makes cleanly, naming the file it moved to", async () => {
    // Given - a field the other side added far from the stub's lines, and a
    // new path with a space
    const theirs = BASE.replace("---\n", "---\nowner: me\n");

    // When - merging
    const code = await merge({
      base: BASE,
      ours: stub("/my%20rec.md"),
      theirs,
    });

    // Then - git stops, with no markers, and the path as the disk has it
    expect(code).toBe(EXIT_CODES.failure);
    expect(repo.read("ours")).toContain("owner: me\n");
    expect(repo.read("ours")).not.toContain("<<<<<<<");

    expect(errors).toStrictEqual([
      "[okf] Stopped the merge of docs/decisions/a.md: one side moved the record to /my rec.md in its bundle, and left a stub here. Keep the stub, and make the other side's change at the new path.",
    ]);
  });

  test("merges two stubs as git would, when both sides moved the record", async () => {
    // Given - one moved to the same path on both sides, at two times
    const theirs = STUB.replace("2026-10-04", "2026-10-05");

    // When - merging
    const code = await merge({ base: BASE, ours: STUB, theirs });

    // Then - still a stub, with no conflict
    expect(code).toBe(EXIT_CODES.ok);
    expect(readStubTarget(repo.read("ours"))).toBe("/c.md");
  });

  test("merges a change to a stub the ancestor already was", async () => {
    // Given - a stub whose record moved on, signed off on the other side
    const theirs = STUB.replace(
      "---\n",
      "---\nverified: { by: human:b, at: 2026-10-05T00:00:00Z }\n"
    );

    // When - merging
    const code = await merge({ base: STUB, ours: stub("/d.md"), theirs });

    // Then - the new target, with no conflict
    expect(code).toBe(EXIT_CODES.ok);
    expect(readStubTarget(repo.read("ours"))).toBe("/d.md");
  });

  test.each([
    { body: BODY, description: "with a body" },
    { body: "", description: "with no body" },
  ])(
    "merges a sign-off with a record retired in place, $description",
    async ({ body }) => {
      // Given - a record one side retired for another, and one signed again
      const ours = signed({
        body,
        status: ["status: deprecated", "superseded_by: /other.md"],
      });
      const theirs = signed({ body, renewedAt: "2026-10-05T00:00:00Z" });

      // When - merging
      const code = await merge({ base: signed({ body }), ours, theirs });

      // Then - as before stubs: retired, with both sign-offs
      expect(code).toBe(EXIT_CODES.ok);
      expect(repo.read("ours")).toContain("status: deprecated\n");
      expect(repo.read("ours")).toContain("human:b");
    }
  );
});

describe("git merge past okf mv --stub", () => {
  beforeEach(() => {
    repo.git(
      "config",
      "merge.okf.driver",
      `node ${JSON.stringify(OKF_BIN)} merge-driver --marker-size=%L --base-label=%S --ours-label=%X --theirs-label=%Y -- %O %A %B %P`
    );

    repo.write(".gitattributes", "docs/decisions/*.md merge=okf\n");
    repo.write("docs/decisions/index.md", '---\nokf_version: "0.3"\n---\n');
    repo.write(MOVE_FROM, BASE);
    repo.commitAll("add the record");
  });

  test("stops rather than put the other branch's sign-off on the stub", async () => {
    // Given - a branch that signed the record off, and main that moved it
    repo.git("switch", "--quiet", "--create", "side");
    repo.write(MOVE_FROM, signed({ renewedAt: "2026-10-05T00:00:00Z" }));
    repo.commitAll("sign it off");
    repo.git("switch", "--quiet", "main");
    await runOkf({ args: ["mv", MOVE_FROM, "docs/decisions/c.md", "--stub"] });

    expect(errors).toStrictEqual([]);

    repo.commitAll("move it");

    // When - merging the branch
    const merging = (): string => repo.git("merge", "--no-edit", "side");

    // Then - the old path is left unmerged, and the moved record as it was
    expect(merging).toThrow("Command failed");

    expect(repo.git("diff", "--name-only", "--diff-filter=U").trim()).toBe(
      MOVE_FROM
    );

    expect(repo.read("docs/decisions/c.md")).toBe(BASE);
  });
});
