import { rmSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { useCheck } from "#test/check";
import { record } from "#test/records";
import { GENERATED_LINE } from "#test/source-history";

import { readCheckedFile, type UnseenCommits } from "./check-file.ts";
import { readWorkingTree } from "./git-renames.ts";
import { markSplitSources } from "./split-sources.ts";

/** The current test's scratch repo, and `okf check` over it. */
const { check, data, repo } = useCheck();

/** The declaration each split moves out of `src/a.ts`. */
const HELPER = [
  "/** Count one. */",
  "export function helper(): number {",
  "  return 1;",
  "}",
  "",
].join("\n");

/** The declaration that stays in `src/a.ts`. */
const RUN = [
  "/** Count two. */",
  "export function run(): number {",
  "  return helper() + helper();",
  "}",
  "",
].join("\n");

/** A declaration neither of the two uses. */
const OTHER = "export const other = 3;\n";

/** `src/a.ts` as the record read it. */
const WHOLE = `/*\n * Counting.\n */\n\n${HELPER}\n${RUN}`;

/** `src/a.ts` once `helper` moved out to `src/b.ts`. */
const LEFT = `import { helper } from "./b.ts";\n\n${RUN}`;

/** `src/b.ts` once `helper` moved there. */
const MOVED = `/*\n * Counting once.\n */\n\n${HELPER}`;

/** `src/b.ts` once `run` moved there, and `helper` to `src/c.ts`. */
const RUN_ALONE = `import { helper } from "./c.ts";\n\n${RUN}`;

/** A record citing modules in `src/`. @param names - Their names. */
function cite(...names: readonly string[]): string {
  const sources = names.map((name) => `{ resource: ../src/${name}.ts }`);

  return record([
    "type: Decision",
    GENERATED_LINE,
    `sources: [${sources.join(", ")}]`,
  ]);
}

/**
 * Commit modules in `src/` beside `kb/a.md`, a module given `undefined`
 * deleted.
 */
function commit(params: {
  /** The commit's message. @example "split a" */
  message: string;

  /** Each module's text, by its name. @example `{ a: LEFT, b: MOVED }` */
  modules: Readonly<Record<string, string | undefined>>;

  /** The record's text, or `undefined` to leave it. @example `cite("a")` */
  recordText?: string;
}): void {
  const { message, modules, recordText } = params;

  write(modules);

  if (recordText !== undefined) {
    repo.write("kb/a.md", recordText);
  }

  repo.commitAll(message);
}

/** Run `okf check`, and read its source findings, as `<code> <message>`. */
function readFindings(): string[] {
  data.length = 0;
  check({ format: "json" });

  const report = JSON.parse(data.join("\n")) as {
    /** The findings. @example `[{ code: "T007", message: "source …" }]` */
    findings: readonly {
      /** The rule's code. @example "T007" */
      code: string;

      /** What it found. @example "source ../src/a.ts changed in …" */
      message: string;
    }[];
  };

  return report.findings
    .filter(({ code }) => code === "T007" || code === "T008")
    .map(({ code, message }) => `${code} ${message}`);
}

/** Write modules in `src/`. @param modules - Each text, by its name. */
function write(modules: Readonly<Record<string, string | undefined>>): void {
  for (const [name, text] of Object.entries(modules)) {
    const filePath = `src/${name}.ts`;

    if (text === undefined) {
      rmSync(path.join(repo.root, filePath));
    } else {
      repo.write(filePath, text);
    }
  }
}

describe("markSplitSources", () => {
  test.each([
    {
      after: { a: LEFT, b: MOVED },
      before: { a: WHOLE },
      description: "cited beside the module it came from",
      now: ["a", "b"],
      was: ["a"],
    },
    {
      after: { a: LEFT, b: MOVED },
      before: { a: WHOLE },
      description: "cited in place of the module it came from",
      now: ["b"],
      was: ["a"],
    },
    {
      after: { a: undefined, b: RUN_ALONE, c: HELPER },
      before: { a: WHOLE },
      description: "cited in place of a module the split deleted",
      now: ["b", "c"],
      was: ["a"],
    },
    {
      after: { a: LEFT, b: `${MOVED}\n${OTHER}` },
      before: { a: WHOLE, b: OTHER },
      description: "cited all along beside the module it came from",
      now: ["a", "b"],
      was: ["a", "b"],
    },
    {
      after: { a: LEFT, b: `${MOVED}\nexport const KINDS = new Set([1]);\n` },
      before: { a: `${WHOLE}\nexport const KINDS = new Set([1]);\n` },
      description: "holding code that runs as it loads",
      now: ["a", "b"],
      was: ["a"],
    },
    {
      after: { a: undefined, b: `${HELPER}\n${RUN}`, c: OTHER },
      before: { a: `${WHOLE}\n${OTHER}` },
      description: "cited without another the split made, which none imports",
      now: ["b"],
      was: ["a"],
    },
  ])("keeps a sign-off with a module $description", (row) => {
    // Given - a record, then a split of a module it cites
    const { after, before, now, was } = row;

    commit({
      message: "add the record",
      modules: before,
      recordText: cite(...was),
    });

    commit({ message: "split a", modules: after });

    // When - it cites where the code went, uncommitted and then committed,
    // with no re-stamp
    repo.write("kb/a.md", cite(...now));
    const uncommitted = readFindings();
    repo.git("add", "--all");
    repo.git("commit", "--quiet", "--allow-empty", "-m", "cite the split");
    const committed = readFindings();

    // Then - neither has a notice
    expect(uncommitted).toStrictEqual([]);
    expect(committed).toStrictEqual([]);
  });

  test("says where the code went until the record cites it there", () => {
    // Given - a record, then a split of the module it cites
    commit({
      message: "add the record",
      modules: { a: WHOLE },
      recordText: cite("a"),
    });

    // When - the record still cites only that module
    commit({ message: "split a", modules: { a: LEFT, b: MOVED } });
    const findings = readFindings();

    // Then - the notice names the module its code went to
    expect(findings).toStrictEqual([
      expect.stringMatching(/^T007 source \.\.\/src\/a\.ts changed in /u),
    ]);

    expect(findings[0]).toContain(
      "; a split moved code from it to src/b.ts, from the repo root, so cite there each claim about that code; check the record still holds, "
    );
  });

  test("says where a deleted module's code went", () => {
    // Given - a record, then its module split in two and deleted
    commit({
      message: "add the record",
      modules: { a: WHOLE },
      recordText: cite("a"),
    });

    commit({
      message: "split a",
      modules: { a: undefined, b: RUN_ALONE, c: HELPER },
    });

    // When - the record still cites it
    const findings = readFindings();

    // Then - the error names both modules
    expect(findings).toStrictEqual([
      "T008 source ../src/a.ts no longer exists, though git history has it; a split moved its code to src/b.ts and src/c.ts, from the repo root, so cite there each claim about that code, and remove this source",
    ]);
  });

  test.each([
    {
      description: "edits the module it left, cited beside it",
      edit: { a: LEFT.replace("helper() +", "2 *") },
      noted: ["a"],
      now: ["a", "b"],
    },
    {
      description: "edits the module it left, no longer cited",
      edit: { a: LEFT.replace("helper() +", "2 *") },
      noted: [],
      now: ["b"],
    },
    {
      description: "adds a declaration to the module it left",
      edit: { a: `${LEFT}\n${OTHER}` },
      noted: ["a"],
      now: ["a", "b"],
    },
    {
      description: "adds a statement to the module it left",
      edit: { a: `${LEFT}\nrun();\n` },
      noted: ["a"],
      now: ["a", "b"],
    },
    {
      description: "edits the declaration the other module uses",
      edit: { b: MOVED.replace("return 1", "return 2") },
      noted: ["a", "b"],
      now: ["a", "b"],
    },
  ])(
    "notes only what changed when a commit after a split $description",
    ({ edit, noted, now }) => {
      // Given - a record that followed a split, with no notice
      commit({
        message: "add the record",
        modules: { a: WHOLE },
        recordText: cite("a"),
      });

      commit({
        message: "split a",
        modules: { a: LEFT, b: MOVED },
        recordText: cite(...now),
      });

      const followed = readFindings();

      // When - a later commit changes one of the split's modules
      commit({ message: "change one", modules: edit });
      const findings = readFindings();

      // Then - only a module whose own code changed is noted, with no advice
      // to cite a module the record cites
      expect(followed).toStrictEqual([]);

      expect(findings).toStrictEqual(
        noted.map((name): unknown =>
          expect.stringContaining(`T007 source ../src/${name}.ts changed in `)
        )
      );

      expect(findings.join("\n")).not.toContain("a split moved");
    }
  );

  test("notes a split that leaves the second name of a `const` behind", () => {
    // Given - a record, then code moved away from a name it uses
    const names = 'export const size = 1, name = "x";\n';
    const run = "export function run(): string {\n  return name;\n}\n";

    commit({
      message: "add the record",
      modules: { a: `${names}\n${run}` },
      recordText: cite("a"),
    });

    commit({ message: "split a", modules: { a: names, b: run } });

    // When - it cites both modules
    repo.write("kb/a.md", cite("a", "b"));
    const findings = readFindings();

    // Then - both are noted, since `name` no longer means what it did
    expect(findings).toHaveLength(2);
  });

  test("names only the modules a record doesn't cite yet", () => {
    // Given - a record, then its module split in three
    commit({
      message: "add the record",
      modules: { a: `${WHOLE}\n${OTHER}` },
      recordText: cite("a"),
    });

    commit({ message: "split a", modules: { a: LEFT, b: MOVED, c: OTHER } });

    // When - it cites two of them
    repo.write("kb/a.md", cite("a", "b"));
    const findings = readFindings();

    // Then - the notice names the third alone
    expect(findings).toStrictEqual([
      expect.stringContaining(
        "; a split moved code from it to src/c.ts, from the repo root, so "
      ),
    ]);
  });

  test("keeps a sign-off across two splits in a row", () => {
    // Given - a record, then its module split twice
    commit({
      message: "add the record",
      modules: { a: `${WHOLE}\n${OTHER}` },
      recordText: cite("a"),
    });

    commit({
      message: "split a",
      modules: { a: LEFT, b: `${MOVED}\n${OTHER}` },
    });

    commit({ message: "split b", modules: { b: MOVED, c: OTHER } });

    // When - it cites all three modules
    repo.write("kb/a.md", cite("a", "b", "c"));
    const findings = readFindings();

    // Then - it has no notice
    expect(findings).toStrictEqual([]);
  });

  test("notes only the edited module beside a split one", () => {
    // Given - a record citing two modules, then one split and one edited
    commit({
      message: "add the record",
      modules: { a: WHOLE, c: OTHER },
      recordText: cite("a", "c"),
    });

    commit({
      message: "split a and edit c",
      modules: { a: LEFT, b: MOVED, c: OTHER.replace("3", "4") },
    });

    // When - it cites the split's modules too
    repo.write("kb/a.md", cite("a", "b", "c"));
    const findings = readFindings();

    // Then - only the edit has a notice
    expect(findings).toStrictEqual([
      expect.stringMatching(/^T007 source \.\.\/src\/c\.ts changed in /u),
    ]);
  });

  test.each([
    {
      after: { a: LEFT, b: MOVED.replace("return 1", "return 2") },
      before: { a: WHOLE },
      description: "whose code the split edited",
      noted: ["a", "b"],
    },
    {
      after: { a: LEFT, b: `${MOVED}\n${OTHER}` },
      before: { a: WHOLE, b: OTHER },
      description: "that held code the record didn't cite",
      noted: ["b"],
    },
    {
      after: { a: LEFT, b: MOVED, c: "run();\n" },
      before: { a: WHOLE, c: "export const c = 1;\n" },
      description: "beside one that no longer holds only declarations",
      noted: ["c"],
    },
    {
      after: { a: `${WHOLE}\n${OTHER}`, b: "export {};\n" },
      before: { a: WHOLE, b: OTHER },
      description: "that took code from a module it didn't cite",
      noted: ["a", "b"],
    },
    {
      after: { a: RUN, b: "export const b = 1;\n" },
      before: { a: WHOLE },
      description: "whose code went nowhere",
      noted: ["a", "b"],
    },
    {
      after: {
        a: "/* Moved. */\n\n// The end.\n",
        b: `${HELPER}\n${RUN}`,
      },
      before: { a: `${WHOLE}\n// The end.\n` },
      description: "left with only comments",
      noted: ["a"],
    },
  ])("still notes a module $description", ({ after, before, noted }) => {
    // Given - a record citing `a`, and `c` when there's one, then a change
    const others = "c" in before ? ["c"] : [];

    commit({
      message: "add the record",
      modules: before,
      recordText: cite("a", ...others),
    });

    commit({ message: "split a", modules: after });

    // When - it cites `b` too
    repo.write("kb/a.md", cite("a", "b", ...others));
    const findings = readFindings();

    // Then - what it didn't read is noted
    expect(findings).toStrictEqual(
      noted.map((name): unknown =>
        expect.stringContaining(`T007 source ../src/${name}.ts changed in `)
      )
    );
  });

  test("notes a split module whose record drops where its code went", () => {
    // Given - a record citing both modules, then code moved between them
    commit({
      message: "add the record",
      modules: { a: WHOLE, b: OTHER },
      recordText: cite("a", "b"),
    });

    commit({
      message: "split a",
      modules: { a: LEFT, b: `${MOVED}\n${OTHER}` },
    });

    // When - it no longer cites the one the code went to
    repo.write("kb/a.md", cite("a"));
    const findings = readFindings();

    // Then - the one it still cites is noted, with where its code went
    expect(findings).toStrictEqual([
      expect.stringContaining(
        "; a split moved code from it to src/b.ts, from the repo root, "
      ),
    ]);
  });

  test("notes a split module with uncommitted changes", () => {
    // Given - a record citing a committed split
    commit({
      message: "add the record",
      modules: { a: WHOLE },
      recordText: cite("a"),
    });

    commit({
      message: "split a",
      modules: { a: LEFT, b: MOVED },
      recordText: cite("a", "b"),
    });

    // When - one of its modules is edited, uncommitted
    write({ b: MOVED.replace("return 1", "return 2") });
    const findings = readFindings();

    // Then - both are noted, since the code isn't what the split left
    expect(findings).toStrictEqual([
      expect.stringContaining("T007 source ../src/a.ts changed in "),
      expect.stringContaining(
        "T007 source ../src/b.ts has uncommitted changes "
      ),
    ]);
  });

  test("notes a split across more than 32 modules", () => {
    // Given - a record, then each declaration of its module moved to its own
    const parts = Array.from({ length: 33 }, (_each, index) => ({
      name: `part-${index}`,
      text: `export const part${index} = ${index};\n`,
    }));

    commit({
      message: "add the record",
      modules: { a: parts.map(({ text }) => text).join("\n") },
      recordText: cite("a"),
    });

    commit({
      message: "split a",
      modules: {
        a: undefined,
        ...Object.fromEntries(parts.map(({ name, text }) => [name, text])),
      },
    });

    // When - it cites one of them
    repo.write("kb/a.md", cite("part-0"));
    const findings = readFindings();

    // Then - it's noted, since the group is too large to read
    expect(findings).toStrictEqual([
      expect.stringContaining("T007 source ../src/part-0.ts changed in "),
    ]);
  });

  test("doesn't note a split in a history with a merge", () => {
    // Given - a record, then a split merged from a branch
    commit({
      message: "add the record",
      modules: { a: WHOLE },
      recordText: cite("a"),
    });

    repo.git("switch", "--quiet", "--create", "split");
    commit({ message: "split a", modules: { a: LEFT, b: MOVED } });
    repo.git("switch", "--quiet", "main");
    commit({ message: "touch a", modules: { a: `${WHOLE}\n` } });
    repo.git("merge", "--quiet", "--strategy-option=theirs", "split");

    // When - it cites the split's modules
    repo.write("kb/a.md", cite("a", "b"));
    const findings = readFindings();

    // Then - neither is noted, since the merge took the split whole
    expect(findings).toStrictEqual([]);
  });

  test("says why git couldn't read the record", () => {
    // Given - a record whose newest re-stamp git doesn't have
    const hash = "0".repeat(40);
    const file = readCheckedFile({
      bundleDir: "kb",
      doesExist: () => true,
      filePath: "kb/a.md",
      readChanges: () => [{ at: 0, commit: { hash, shortHash: "0000000" } }],
      text: cite("a"),
    });
    const stamp = { hash, path: "kb/a.md", shortHash: "0000000" };
    const commits: UnseenCommits = {
      comparedStamp: stamp,
      hasUncommittedStamp: false,
      importOnlyPaths: new Set(),
      importOnlyRenames: new Set(),
      lastSeen: stamp,
      renamedPaths: new Map(),
      restamps: [hash],
      splitOrigins: new Map(),
      splitPaths: new Set(),
      splitTargets: new Map(),
      unseen: new Set([hash]),
    };
    const unseen = new Map([["kb/a.md", commits]]);

    // When - marking its split modules in a folder with no repo
    const failures = markSplitSources({
      cited: [{ file, paths: ["src/a.ts"] }],
      readSinceHead: () => readWorkingTree(repo.root),
      repoRoot: path.join(repo.root, "missing"),
      unseen,
    });

    // Then - git's reason, and the record keeps its findings
    expect(failures).toStrictEqual([
      expect.stringMatching(/^Couldn't tell which sources of kb\/a\.md were /u),
    ]);

    expect(failures[0]).toMatch(/; T006 to T008 judge them as before\.$/u);
    expect(unseen.get("kb/a.md")).toBe(commits);
  });
});
