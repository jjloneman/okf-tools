import { rmSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";

import { useCheck } from "#test/check";
import { record, ROOT_INDEX } from "#test/records";

/** The current test's scratch repo, and `okf check` over it. */
const { check, data, repo } = useCheck();

/** The declaration a split moves out of `src/a.ts`. */
const HELPER = "export function helper(): number {\n  return 1;\n}\n";

/** The declaration that stays in `src/a.ts`. */
const RUN = "export function run(): number {\n  return 2;\n}\n";

/** Build a signed-off record. */
function build(params: {
  /** Its body. @example `"Counts.[^a]\n"` */
  body: string;

  /** Each source's `id`, with the module it cites. @example `{ a: "a" }` */
  cited: Readonly<Record<string, string>>;

  /** When it was signed off. @example "2026-01-02T00:00:00Z" */
  signedAt?: string;
}): string {
  const { body, cited, signedAt = "2026-01-02T00:00:00Z" } = params;
  const head = record([
    "type: Decision",
    "status: stable",
    'generated: { by: "claude-code/1", at: "2026-01-01T00:00:00Z" }',
    `verified: [{ by: "human:a", at: "${signedAt}" }]`,
    "sources:",
    ...Object.entries(cited).map(
      ([id, name]) =>
        `  - { id: ${id}, resource: ../src/${name}.ts, title: "src/${name}.ts, counting" }`
    ),
  ]);

  return `${head.slice(0, head.indexOf("\n---\n") + 5)}\n${body}`;
}

/** Commit everything on `branch`. @param message - The commit's message. */
function commitOnBranch(message: string): void {
  repo.commitAll(message);
}

/** List the trust and source findings, as `<code> <path>`. */
function readFindings(): string[] {
  data.length = 0;
  check({ format: "json" });

  const report = JSON.parse(data.join("\n")) as {
    /** The findings. @example `[{ code: "T006", path: "kb/a.md" }]` */
    findings: readonly {
      /** The rule's code. @example "T006" */
      code: string;

      /** The file it's on. @example "kb/a.md" */
      path: string;
    }[];
  };

  return report.findings
    .filter(({ code }) => code.startsWith("T"))
    .map(({ code, path: filePath }) => `${code} ${filePath}`);
}

/** Split `helper` out of `src/a.ts` into `src/b.ts`. */
function splitModule(): void {
  repo.write("src/a.ts", RUN);
  repo.write("src/b.ts", HELPER);
}

/** The record as it was signed off. */
const SIGNED = build({
  body: "Counts.[^a]\n\n[^a]: src/a.ts, counting\n",
  cited: { a: "a" },
});

/** The stub `okf mv --stub` leaves at the record's old path. */
const STUB = record([
  "type: Decision",
  "status: deprecated",
  'superseded_by: "sub/a.md"',
  'generated: { by: "okf-tools/0.6.0", at: "2026-01-03T00:00:00Z" }',
]);

beforeEach(() => {
  repo.write("kb/index.md", ROOT_INDEX);
  repo.write("kb/a.md", SIGNED);
  repo.write("src/a.ts", `${HELPER}\n${RUN}`);
  repo.commitAll("add the record");
  repo.git("switch", "--quiet", "--create", "branch");
});

describe("T006 and a footnote that follows its source", () => {
  test.each([
    {
      body: "Counts.[^b]\n\n[^b]: src/b.ts, counting\n",
      cited: { a: "a", b: "b" },
      description: "label to the module that took its code",
    },
    {
      body: "Counts.[^a]\n\n[^a]: src/b.ts, counting\n",
      cited: { a: "b" },
      description: "definition to its entry's new module",
    },
  ])("keeps a sign-off through a split's $description", (row) => {
    // Given - a split of the module a signed-off record cites
    const { body, cited } = row;

    splitModule();
    commitOnBranch("split a");

    // When - the record's footnote follows it, with no re-stamp
    repo.write("kb/a.md", build({ body, cited }));
    const uncommitted = readFindings();
    commitOnBranch("follow the split");
    const committed = readFindings();

    // Then - the sign-off holds, and no source is noted
    expect(uncommitted).toStrictEqual([]);
    expect(committed).toStrictEqual([]);
  });

  test("fails a label that follows a module whose code also changed", () => {
    // Given - a split that also edits the code it moves, which T007 notes
    repo.write("src/a.ts", RUN);
    repo.write("src/b.ts", HELPER.replace("1", "3"));
    commitOnBranch("split and edit a");

    // When - the record's footnote moves there
    repo.write(
      "kb/a.md",
      build({
        body: "Counts.[^b]\n\n[^b]: src/b.ts, counting\n",
        cited: { a: "a", b: "b" },
      })
    );

    commitOnBranch("cite b");

    // Then - the edit still counts as a change
    expect(readFindings()).toContain("T006 kb/a.md");
  });

  test("fails a label moved to a module the split didn't make", () => {
    // Given - a module that never held the record's code
    repo.write("src/x.ts", "export const other = 3;\n");
    commitOnBranch("add x");

    // When - the record's footnote moves there
    repo.write(
      "kb/a.md",
      build({
        body: "Counts.[^x]\n\n[^x]: src/x.ts, counting\n",
        cited: { a: "a", x: "x" },
      })
    );

    commitOnBranch("cite x");

    // Then - the edit counts as a change
    expect(readFindings()).toContain("T006 kb/a.md");
  });

  test("keeps a sign-off through a label that follows a split across a merge", () => {
    // Given - a split on a branch whose history has a merge
    splitModule();
    commitOnBranch("split a");
    repo.git("switch", "--quiet", "--create", "side", "HEAD~1");
    repo.write("src/a.ts", `// Counts.\n${HELPER}\n${RUN}`);
    repo.commitAll("edit a");
    repo.git("switch", "--quiet", "branch");
    repo.git("merge", "--quiet", "--strategy=ours", "--no-edit", "side");

    // When - the record's footnote follows the split
    repo.write(
      "kb/a.md",
      build({
        body: "Counts.[^b]\n\n[^b]: src/b.ts, counting\n",
        cited: { a: "a", b: "b" },
      })
    );

    commitOnBranch("follow the split");

    // Then - the branch as a whole says where the code went, so only the
    // commits T007 can't place are noted
    expect(readFindings()).toStrictEqual(["T007 kb/a.md", "T007 kb/a.md"]);
  });

  test("keeps a sign-off when its record swaps paths with another", () => {
    // Given - another signed-off record, and a split
    const other = build({
      body: "Other.\n",
      cited: { a: "a" },
      signedAt: "2026-01-03T00:00:00Z",
    });

    repo.write("kb/b.md", other);
    repo.commitAll("add the other record");
    repo.git("branch", "--force", "main");
    splitModule();
    commitOnBranch("split a");

    // When - the two swap paths, and one's footnote follows the split
    repo.write("kb/a.md", other);

    repo.write(
      "kb/b.md",
      build({
        body: "Counts.[^b]\n\n[^b]: src/b.ts, counting\n",
        cited: { a: "a", b: "b" },
      })
    );

    commitOnBranch("swap the records");

    // Then - its sign-off holds where it is now, and only the other record,
    // which doesn't follow the split, is noted
    expect(readFindings()).toStrictEqual(["T007 kb/a.md"]);
  });

  test.each([
    { description: "in its own commit", isStubLeft: false, steps: 2 },
    { description: "with the move", isStubLeft: false, steps: 1 },
    { description: "past a stub", isStubLeft: true, steps: 2 },
    { description: "with a move that left a stub", isStubLeft: true, steps: 1 },
  ])("keeps a moved record's sign-off $description", (row) => {
    // Given - a split, and the record moved to another folder
    const { isStubLeft, steps } = row;
    const moved = SIGNED.replaceAll("../src/", "../../src/");

    splitModule();
    commitOnBranch("split a");
    repo.write("kb/sub/a.md", moved);

    if (isStubLeft) {
      repo.write("kb/a.md", STUB);
    } else {
      rmSync(path.join(repo.root, "kb/a.md"));
    }

    if (steps === 2) {
      commitOnBranch("move the record");
    }

    // When - its footnote follows the split
    repo.write(
      "kb/sub/a.md",
      build({
        body: "Counts.[^b]\n\n[^b]: src/b.ts, counting\n",
        cited: { a: "a", b: "b" },
      }).replaceAll("../src/", "../../src/")
    );

    commitOnBranch("follow the split");

    // Then - the sign-off holds where the record is now
    expect(readFindings()).toStrictEqual([]);
  });

  test("fails a moved record's reworded claim", () => {
    // Given - a split, and the record moved to another folder
    splitModule();
    commitOnBranch("split a");
    rmSync(path.join(repo.root, "kb/a.md"));

    // When - its claim changes along with its footnote
    repo.write(
      "kb/sub/a.md",
      build({
        body: "Counts twice.[^b]\n\n[^b]: src/b.ts, counting\n",
        cited: { a: "a", b: "b" },
      }).replaceAll("../src/", "../../src/")
    );

    commitOnBranch("move and reword the record");

    // Then - the edit counts as a change
    expect(readFindings()).toContain("T006 kb/sub/a.md");
  });

  test("keeps a sign-off when okf format follows a rename", () => {
    // Given - a renamed module, which the record still cites by its old path
    repo.write("src/lib/a.ts", repo.read("src/a.ts"));
    rmSync(path.join(repo.root, "src/a.ts"));
    commitOnBranch("move a");
    const before = readFindings();

    // When - the fix repoints it
    check({ isFix: true });
    const fixed = repo.read("kb/a.md");
    commitOnBranch("format");

    // Then - its entry and its footnote name the new path, and T006 passes
    expect(before).toStrictEqual(["T008 kb/a.md"]);
    expect(fixed).toBe(SIGNED.replaceAll("src/a.ts", "src/lib/a.ts"));
    expect(readFindings()).toStrictEqual([]);
  });
});
