import { describe, expect, test } from "vitest";

import { useTestRepo } from "#test/repo";

import { makeModuleReader } from "./group-closure.ts";
import { makeGroupFinder } from "./split-groups.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/**
 * Commit modules in `src/`, then the same modules changed.
 *
 * @returns the first commit's hash.
 */
function commitChange(params: {
  /** Each module's text after, by name. @example `{ a: "" }` */
  after: Readonly<Record<string, string>>;

  /** Each module's text before, by name. @example `{ a: "" }` */
  before: Readonly<Record<string, string>>;
}): string {
  const { after, before } = params;

  for (const [message, modules] of Object.entries({
    after,
    before,
  }).reverse()) {
    for (const [name, text] of Object.entries(modules)) {
      repo.write(`src/${name}.ts`, text);
    }

    repo.commitAll(message);
  }

  return repo.git("rev-parse", "HEAD~1").trim();
}

/** Declare a constant. @param name - Its name. */
function declare(name: string): string {
  return `export const ${name} = 1;\n`;
}

describe("makeGroupFinder", () => {
  test.each([
    {
      after: { a: declare("x"), b: declare("y") },
      before: { a: declare("x") + declare("y") },
      description: "joins a module with the one its code went to",
      expected: [["src/a.ts", "src/b.ts"]],
      modules: ["src/a.ts", "src/b.ts"],
    },
    {
      after: { a: declare("x"), b: declare("y") },
      before: { a: declare("x") + declare("y") },
      description: "finds a module the record doesn't cite",
      expected: [["src/a.ts", "src/b.ts"]],
      modules: ["src/a.ts"],
    },
    {
      after: { a: declare("x"), b: declare("y"), c: declare("z") },
      before: { a: declare("x") + declare("y") + declare("z") },
      description: "joins a chain of moves into one group",
      expected: [["src/a.ts", "src/b.ts", "src/c.ts"]],
      modules: ["src/a.ts", "src/b.ts", "src/c.ts"],
    },
    {
      after: { a: declare("x"), b: declare("y"), c: declare("z") + "\nlet w;" },
      before: { a: declare("x") + declare("y"), c: declare("z") },
      description: "keeps a module with a change of its own apart",
      expected: [["src/c.ts"], ["src/a.ts", "src/b.ts"]],
      modules: ["src/a.ts", "src/b.ts", "src/c.ts"],
    },
    {
      after: { a: "export const x = 2;\n", b: declare("x") },
      before: { a: declare("x") },
      description: "doesn't search for a declaration edited in place",
      expected: [["src/a.ts"]],
      modules: ["src/a.ts"],
    },
    {
      after: { a: "export const x = 2;\n", b: declare("y") },
      before: { a: declare("x") + declare("y") },
      description: "searches for code that left an edited module",
      expected: [["src/a.ts", "src/b.ts"]],
      modules: ["src/a.ts"],
    },
    {
      after: { a: declare("x") },
      before: { a: "run();\n" },
      description: "leaves out a module that held a statement",
      expected: [],
      modules: ["src/a.ts"],
    },
    {
      after: { a: "run();\n", b: declare("x") },
      before: { a: declare("x") },
      description: "joins a module that holds a statement now",
      expected: [["src/a.ts", "src/b.ts"]],
      modules: ["src/a.ts", "src/b.ts"],
    },
    {
      after: { a: "run();\n", b: declare("x") },
      before: { a: declare("x") },
      description: "doesn't search for the code of a module it can't read",
      expected: [["src/a.ts"]],
      modules: ["src/a.ts"],
    },
    {
      after: { a: `/* New. */\n\n${declare("x")}` },
      before: { a: declare("x") },
      description: "leaves out a module with only a new header",
      expected: [],
      modules: ["src/a.ts"],
    },
  ])("$description", ({ after, before, expected, modules }) => {
    // Given - modules changed since a commit
    const lastSeen = commitChange({ after, before });
    const reader = makeModuleReader(repo.root);

    // When - finding the groups among those a record cites
    const groups = makeGroupFinder({ reader, repoRoot: repo.root })({
      lastSeen,
      modules,
    });

    // Then - each group holds the modules code moved between
    expect(groups).toStrictEqual({
      isOk: true,
      value: expected.map((paths) => new Set(paths)),
    });
  });

  test("searches what changed since a commit once for every record", () => {
    // Given - code moved out of two modules, and a finder that has searched
    const lastSeen = commitChange({
      after: { a: declare("x"), b: declare("y"), c: declare("z") },
      before: {
        a: declare("x") + declare("y"),
        c: declare("z") + declare("w"),
      },
    });
    const reader = makeModuleReader(repo.root);
    const find = makeGroupFinder({ reader, repoRoot: repo.root });
    find({ lastSeen, modules: ["src/a.ts"] });

    // When - the branch moves on, and another record is searched for
    repo.write("src/d.ts", declare("w"));
    repo.commitAll("add w back elsewhere");
    const groups = find({ lastSeen, modules: ["src/c.ts"] });

    // Then - the list is the first search's, without the new module
    expect(groups).toStrictEqual({
      isOk: true,
      value: [new Set(["src/c.ts"])],
    });
  });
});
