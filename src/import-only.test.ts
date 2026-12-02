import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { record, useTestRepo } from "#test/repo";

import type { FileChange, UnseenCommits } from "./check-engine.ts";

import { readCheckedFile } from "./check-engine.ts";
import { readSourceHistory } from "./check-history.ts";
import { markImportOnlyPaths, splitImports } from "./import-only.ts";
import { readSourcePaths } from "./source-rules.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** A record generated in 2026 that cites `src/a.ts`. */
const CITING = record([
  "type: Decision",
  "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
  "sources: [{ resource: ../src/a.ts }]",
]);

/** A module that imports a helper and calls it. */
const MODULE = [
  'import { helper } from "./helper.ts";',
  "",
  "export function run(): number {",
  "  return helper();",
  "}",
  "",
].join("\n");

/**
 * Commit a record citing `src/a.ts` beside the file's first text, then
 * commit the file's second text, as a later change lands.
 */
function changeCited(params: {
  /**
   * The file's text when the record is added.
   *
   * @example "export const a = 1;"
   */
  before: string;

  /** The file's text after. @example MODULE.replace("./", "./lib/") */
  now: string;
}): void {
  const { before, now } = params;

  repo.write("src/a.ts", before);
  repo.write("kb/a.md", CITING);
  repo.commitAll("add the record");
  repo.write("src/a.ts", now);
  repo.commitAll("edit a");
}

/**
 * Read the history of records in the scratch repo, as `okf check` does, and
 * say which cited paths each changed only in where its named imports come
 * from, sorted.
 *
 * @param records - The records, from the repo root.
 */
function readImportOnly(records: readonly string[]): {
  /**
   * Why git couldn't say, one line each.
   *
   * @example `["Couldn't tell which sources of kb/a.md …"]`
   */
  failures: string[];

  /**
   * Each record's import-only paths, by its path from the repo root.
   *
   * @example `new Map([["kb/a.md", ["src/a.ts"]]])`
   */
  importOnly: Map<string, readonly string[]>;
} {
  const history = new Map<string, readonly FileChange[]>();
  const unseen = new Map<string, UnseenCommits>();
  const cited = records.map((filePath) => {
    const file = readCheckedFile({
      bundleDir: "kb",
      doesExist: (target) => existsSync(path.join(repo.root, target)),
      filePath,
      readChanges: (target) => history.get(target) ?? [],
      text: repo.read(filePath),
    });

    return { file, paths: readSourcePaths(file) };
  });

  const failures = readSourceHistory({
    cited,
    hasHead: true,
    history,
    repoRoot: repo.root,
    unseen,
  });

  return {
    failures,
    importOnly: new Map(
      [...unseen].map(([filePath, { importOnlyPaths }]) => [
        filePath,
        [...importOnlyPaths].sort(),
      ])
    ),
  };
}

describe("splitImports", () => {
  test.each([
    {
      description: "a named import",
      text: 'import { a } from "./a.ts";\nrun(a);\n',
      want: { bindings: ["a=a"], rest: "\u0000run(a);\n" },
    },
    {
      description: "a default and a namespace import, without semicolons",
      text: 'import a from "a"\nimport * as b from "b"\nrun(a, b)\n',
      want: { bindings: ["a=default", "b=*"], rest: "\u0000run(a, b)\n" },
    },
    {
      description: "a default import beside named ones, with no spaces",
      text: 'import a,{b as c,"d-e" as f}from"a";\nrun(a, c, f);\n',
      want: {
        bindings: ["a=default", "c=b", 'f="d-e"'],
        rest: "\u0000run(a, c, f);\n",
      },
    },
    {
      description: "type-only imports",
      text: [
        'import type { A } from "./a.ts";',
        'import { type B } from "./b.ts";',
        'import type C from "./c.ts";',
        "let a: A | B | C;",
        "",
      ].join("\n"),
      want: {
        bindings: ["type A=A", "type B=B", "type C=default"],
        rest: "\u0000let a: A | B | C;\n",
      },
    },
    {
      description: "default imports named type and from",
      text: 'import type from "./a.ts";\nimport from from "./b.ts";\nrun(type, from);\n',
      want: {
        bindings: ["from=default", "type=default"],
        rest: "\u0000run(type, from);\n",
      },
    },
    {
      description: "a multi-line import, and the blank line after it",
      text: 'import {\n  a,\n  b,\n} from "./a.ts";\n\nrun(a, b);\n',
      want: { bindings: ["a=a", "b=b"], rest: "\u0000run(a, b);\n" },
    },
    {
      description: "an import with attributes",
      text: 'import data from "./a.json" with { type: "json" };\nrun(data);\n',
      want: {
        bindings: ['data=default { type: "json" }'],
        rest: "\u0000run(data);\n",
      },
    },
    {
      description: "an import moved into the code",
      text: 'foo\nimport { a } from "./a.ts"\n(bar)\n',
      want: { bindings: ["a=a"], rest: "foo\n\u0000(bar)\n" },
    },
    {
      description: "a side-effect import",
      text: 'import "./setup.ts";\nrun();\n',
      want: { bindings: [], rest: 'import "./setup.ts";\nrun();\n' },
    },
    {
      description: "a re-export",
      text: 'export { a } from "./a.ts";\nexport * from "./b.ts";\n',
      want: {
        bindings: [],
        rest: 'export { a } from "./a.ts";\nexport * from "./b.ts";\n',
      },
    },
    {
      description: "a dynamic import",
      text: 'const a = await import("./a.ts");\n',
      want: { bindings: [], rest: 'const a = await import("./a.ts");\n' },
    },
    {
      description: "a TypeScript import-equals",
      text: 'import a = require("a");\n',
      want: { bindings: [], rest: 'import a = require("a");\n' },
    },
    {
      description: "a defer-phase import",
      text: 'import defer * as a from "./a.ts";\nrun(a);\n',
      want: {
        bindings: [],
        rest: 'import defer * as a from "./a.ts";\nrun(a);\n',
      },
    },
    {
      description: "an import written in a string",
      text: "const text = 'import { a } from \"./a.ts\";';\n",
      want: {
        bindings: [],
        rest: "const text = 'import { a } from \"./a.ts\";';\n",
      },
    },
    {
      description: "an import with a comment in its names",
      text: 'import { a /* b */ } from "./a.ts";\nrun(a);\n',
      want: {
        bindings: [],
        rest: 'import { a /* b */ } from "./a.ts";\nrun(a);\n',
      },
    },
    {
      description: "an import with a comment before its names",
      text: 'import /* a */ a from "./a.ts";\nrun(a);\n',
      want: {
        bindings: [],
        rest: 'import /* a */ a from "./a.ts";\nrun(a);\n',
      },
    },
    {
      description: "a quoted name with no local name",
      text: 'import { "a-b" } from "./a.ts";\nrun();\n',
      want: {
        bindings: [],
        rest: 'import { "a-b" } from "./a.ts";\nrun();\n',
      },
    },
    {
      description: "an import of no names",
      text: 'import {} from "./a.ts";\nrun();\n',
      want: { bindings: [], rest: 'import {} from "./a.ts";\nrun();\n' },
    },
  ])("takes out $description, or keeps it", ({ text, want }) => {
    // Given - a module's text

    // When - splitting out its named imports
    const split = splitImports(text);

    // Then - only named imports it can read are gone, and their names listed
    expect(split).toStrictEqual(want);
  });

  test("says undefined for text the lexer can't read", () => {
    // Given - a module with an unclosed brace
    const text = 'import { a } from "./a.ts";\nfunction run() {\n';

    // When - splitting out its named imports
    const split = splitImports(text);

    // Then - nothing to compare
    expect(split).toBeUndefined();
  });
});

describe("markImportOnlyPaths", () => {
  test.each([
    {
      before: MODULE,
      description: "a module move",
      now: MODULE.replace("./helper.ts", "./lib/helper.ts"),
    },
    {
      before: [
        'import { helper, type Count } from "./helper.ts";',
        "",
        "export function run(): Count {",
        "  return helper();",
        "}",
        "",
      ].join("\n"),
      description: "names split across modules, in a new group",
      now: [
        'import type { Count } from "./count.ts";',
        "",
        "import {",
        "  helper,",
        '} from "./lib/helper.ts";',
        "",
        "export function run(): Count {",
        "  return helper();",
        "}",
        "",
      ].join("\n"),
    },
  ])("marks a source whose only change is $description", ({ before, now }) => {
    // Given - a record, then its cited module's imports changed
    changeCited({ before, now });

    // When - reading its history
    const { importOnly } = readImportOnly(["kb/a.md"]);

    // Then - the module changed only in its imports
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", ["src/a.ts"]]]));
  });

  test.each([
    {
      description: "an import beside a change to the code",
      now: MODULE.replace("./helper.ts", "./lib/helper.ts").replace(
        "helper();",
        "helper() + 1;"
      ),
    },
    {
      description: "a side-effect import",
      now: `import "./setup.ts";\n${MODULE}`,
    },
    {
      description: "an import that points a name at other code",
      now: MODULE.replace("{ helper }", "{ other as helper }"),
    },
    {
      description: "a value import made type-only",
      now: MODULE.replace("import {", "import type {"),
    },
    {
      description: "a new import that hides a global",
      now: `import { fetch } from "./mock-fetch.ts";\n${MODULE}`,
    },
    {
      description: "a re-export",
      now: `${MODULE}export { other } from "./other.ts";\n`,
    },
  ])("doesn't mark a source changed by $description", ({ now }) => {
    // Given - a record, then its cited module changed past its named imports
    changeCited({ before: MODULE, now });

    // When - reading its history
    const { importOnly } = readImportOnly(["kb/a.md"]);

    // Then - the module's change counts
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });

  test("doesn't mark a module the lexer can't read", () => {
    // Given - a record, then its cited module, unreadable before and after,
    // changed only in an import
    const broken = `${MODULE}function open() {\n`;

    changeCited({
      before: broken,
      now: broken.replace("./helper.ts", "./lib/helper.ts"),
    });

    // When - reading its history
    const { importOnly } = readImportOnly(["kb/a.md"]);

    // Then - the change counts
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });

  test("doesn't mark a file that isn't a module", () => {
    // Given - a record citing a Markdown file whose import line changed
    repo.write("docs/a.md", 'import { a } from "./a.ts";\n\nText.\n');
    repo.write(
      "kb/a.md",
      record([
        "type: Decision",
        "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
        "sources: [{ resource: ../docs/a.md }]",
      ])
    );
    repo.commitAll("add the record");
    repo.write("docs/a.md", 'import { a } from "./b.ts";\n\nText.\n');
    repo.commitAll("edit a");

    // When - reading its history
    const { importOnly } = readImportOnly(["kb/a.md"]);

    // Then - the change counts
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });

  test("doesn't mark a module with uncommitted changes", () => {
    // Given - a record, then its cited module's import changed and
    // committed, then changed again in the working tree
    const moved = MODULE.replace("./helper.ts", "./lib/helper.ts");

    changeCited({ before: MODULE, now: moved });
    repo.write("src/a.ts", moved.replace("./lib/", "./util/"));

    // When - reading its history
    const { importOnly } = readImportOnly(["kb/a.md"]);

    // Then - the uncommitted change counts
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });

  test("doesn't mark a module for a record no commit re-stamped", () => {
    // Given - a committed module, then an uncommitted record citing it
    repo.write("src/a.ts", MODULE);
    repo.commitAll("add a");
    repo.write("kb/a.md", CITING);

    // When - reading its history
    const { importOnly } = readImportOnly(["kb/a.md"]);

    // Then - nothing to compare with
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });

  test("doesn't mark a module added or deleted since the record", () => {
    // Given - a record citing a module added after it, and one citing a
    // module deleted after it, beside a record citing only a URL
    repo.write("src/b.ts", MODULE);
    repo.write(
      "kb/a.md",
      record([
        "type: Decision",
        "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
        "sources: [{ resource: ../src/a.ts }, { resource: ../src/b.ts }]",
      ])
    );
    repo.write(
      "kb/b.md",
      record([
        "type: Decision",
        "sources: [{ resource: https://example.com/a }]",
      ])
    );
    repo.commitAll("add the records");
    repo.write("src/a.ts", MODULE);
    repo.git("rm", "--quiet", "src/b.ts");
    repo.commitAll("add a, delete b");

    // When - reading their history
    const { importOnly } = readImportOnly(["kb/a.md", "kb/b.md"]);

    // Then - neither has a version to compare with
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });

  test("marks a module whose branch was squash-merged with an import change alone", () => {
    // Given - a record, then a branch that changed its cited module's code
    // and put it back, moving an import, squash-merged
    repo.write("src/a.ts", MODULE);
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    repo.git("switch", "--quiet", "-c", "side");
    repo.write("src/a.ts", MODULE.replace("helper();", "helper() + 1;"));
    repo.commitAll("change the code");
    repo.write("src/a.ts", MODULE.replace("./helper.ts", "./lib/helper.ts"));
    repo.commitAll("put it back, and move the import");
    repo.git("switch", "--quiet", "main");
    repo.git("merge", "--quiet", "--squash", "side");
    repo.commitAll("squash the branch");

    // When - reading its history
    const { importOnly } = readImportOnly(["kb/a.md"]);

    // Then - the squash commit changed only an import
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", ["src/a.ts"]]]));
  });

  test("skips a module with a line break in its path", () => {
    // Given - a record citing two modules changed only in imports, one with
    // a line break in its name, which git cat-file can't name
    repo.write("src/a.ts", MODULE);
    repo.write("src/b\nc.ts", MODULE);
    repo.write(
      "kb/a.md",
      record([
        "type: Decision",
        "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
        "sources: [{ resource: ../src/a.ts }, { resource: ../src/b%0Ac.ts }]",
      ])
    );
    repo.commitAll("add the record");
    repo.write("src/a.ts", MODULE.replace("./helper.ts", "./lib/helper.ts"));
    repo.write("src/b\nc.ts", MODULE.replace("./helper.ts", "./lib/helper.ts"));
    repo.commitAll("move the imports");

    // When - reading its history
    const { failures, importOnly } = readImportOnly(["kb/a.md"]);

    // Then - only the other module is marked
    expect(failures).toStrictEqual([]);
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", ["src/a.ts"]]]));
  });

  test("says when git can't read the modules", () => {
    // Given - a record whose cited module an unseen commit changed, in a
    // folder git can't run in
    const changed = { hash: "a".repeat(40), shortHash: "aaaaaaa" };
    const file = readCheckedFile({
      bundleDir: "kb",
      doesExist: () => true,
      filePath: "kb/a.md",
      readChanges: () => [{ at: 1790000000, commit: changed }],
      text: CITING,
    });
    const unseen = new Map<string, UnseenCommits>([
      [
        "kb/a.md",
        {
          hasUncommittedStamp: false,
          importOnlyPaths: new Set(),
          lastSeen: { hash: "b".repeat(40), shortHash: "bbbbbbb" },
          unseen: new Set([changed.hash]),
        },
      ],
    ]);

    // When - marking its import-only paths
    const failures = markImportOnlyPaths({
      cited: [{ file, paths: ["src/a.ts"] }],
      repoRoot: path.join(repo.root, "missing"),
      unseen,
    });

    // Then - it says so, and marks nothing
    expect(failures).toStrictEqual([
      expect.stringMatching(
        /^Couldn't tell which sources of kb\/a\.md changed only in their imports: /u
      ),
    ]);
    expect(unseen.get("kb/a.md")?.importOnlyPaths).toStrictEqual(new Set());
  });
});
