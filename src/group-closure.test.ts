import { describe, expect, test } from "vitest";

import { useTestRepo } from "#test/repo";

import { judgeClosed, makeModuleReader, traceClosed } from "./group-closure.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** A module that builds a set as it loads. */
const KINDS = "export const KINDS = new Set([1]);\n";

/** A module that only declares a function. */
const RUN = "export function run(): number {\n  return 1;\n}\n";

/** Commit a split of `src/a.ts`. @returns the commit before it. */
function commitSplit(): string {
  repo.write("src/a.ts", `${RUN}\n${KINDS}`);
  repo.commitAll("add a");
  repo.write("src/a.ts", `import { KINDS } from "./b.ts";\n\n${RUN}`);
  repo.write("src/b.ts", KINDS);
  repo.commitAll("split a");

  return repo.git("rev-parse", "HEAD~1").trim();
}

describe("judgeClosed", () => {
  test("fails a split of code that runs on load", () => {
    // Given - a module split into one that runs code as it loads
    const before = commitSplit();

    // When - judging the split from the module it left alone
    const judged = judgeClosed({
      comparison: { after: "HEAD", before },
      group: new Set(["src/a.ts"]),
      ...makeModuleReader(repo.root),
    });

    // Then - it isn't the same code to a module that imports it
    expect(judged).toBeUndefined();
  });
});

describe("makeModuleReader", () => {
  test("reads a file once, and a missing one as undefined", () => {
    // Given - a reader that has read a module
    repo.write("src/a.ts", RUN);
    repo.commitAll("add a");
    const { read, texts } = makeModuleReader(repo.root);
    read(["HEAD:src/a.ts", "HEAD:src/b.ts"]);

    // When - the module changes, and it's read again
    repo.write("src/a.ts", KINDS);
    repo.commitAll("change a");
    const failure = read(["HEAD:src/a.ts"]);

    // Then - it keeps what it read first
    expect(failure).toBeUndefined();

    expect([...texts]).toStrictEqual([
      ["HEAD:src/a.ts", RUN],
      ["HEAD:src/b.ts", undefined],
    ]);
  });
});

describe("traceClosed", () => {
  test.each([
    {
      description: "finds code that runs on load in a module it takes in",
      sameIn: ["src/b.ts"],
      uncommitted: [],
    },
    {
      description: "finds nothing in a module with uncommitted changes",
      sameIn: [],
      uncommitted: ["src/b.ts"],
    },
  ])("$description", ({ sameIn, uncommitted }) => {
    // Given - a module split into one that runs code as it loads
    const before = commitSplit();

    // When - tracing the split from the module it left alone
    const trace = traceClosed({
      comparison: { after: "HEAD", before },
      group: new Set(["src/a.ts"]),
      uncommitted: new Set(uncommitted),
      ...makeModuleReader(repo.root),
    });

    // Then - the declaration that stayed is found, and the moved one in `b`
    expect(trace?.before).toStrictEqual([
      { filePath: "src/a.ts", name: "run", sameIn: ["src/a.ts"] },
      { filePath: "src/a.ts", name: "KINDS", sameIn },
    ]);
  });

  test.each([
    {
      count: 31,
      description: "goes without the changed modules it has no room for",
      expected: [{ filePath: "src/a.ts", name: "a", sameIn: ["src/a.ts"] }],
    },
    {
      count: 32,
      description: "gives up on a group with too many modules",
      expected: undefined,
    },
  ])("$description", ({ count, expected }) => {
    // Given - a module that imports another, both changed
    repo.write("src/a.ts", 'import { b } from "./b.ts";\n\nconst a = b;\n');
    repo.write("src/b.ts", "export const b = 1;\n");
    repo.commitAll("add a and b");
    repo.write("src/a.ts", 'import { b } from "./b.ts";\n\nconst a = b; \n');
    repo.write("src/b.ts", "export const b = 2;\n");
    repo.commitAll("change both");

    // When - tracing it beside many others
    const trace = traceClosed({
      comparison: { after: "HEAD", before: "HEAD~1" },
      group: new Set([
        "src/a.ts",
        ...Array.from({ length: count }, (_each, index) => `src/${index}.ts`),
      ]),
      uncommitted: new Set(),
      ...makeModuleReader(repo.root),
    });

    // Then - only a group with room for its own modules is traced
    expect(trace?.after).toStrictEqual(expected);
  });
});
