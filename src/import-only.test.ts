import path from "node:path";
import { describe, expect, test } from "vitest";

import {
  changeCited,
  MODULE,
  readImportOnly,
  writeHelpers,
} from "#test/import-only";
import { record, useTestRepo } from "#test/repo";
import { CITING } from "#test/source-history";

import {
  type FileChange,
  readCheckedFile,
  type UnseenCommits,
} from "./check-file.ts";
import { markImportOnlyPaths } from "./import-only.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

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
      description: "names moved together, in a new group",
      now: [
        "import {",
        "  helper,",
        "  type Count,",
        '} from "./lib/helper.ts";',
        "",
        "export function run(): Count {",
        "  return helper();",
        "}",
        "",
      ].join("\n"),
    },
    {
      before: `import { DateTime } from "luxon";\n${MODULE}`,
      description: "a module moved beside a package import",
      now: `import { DateTime } from "luxon";\n${MODULE.replace(
        "./helper.ts",
        "./lib/helper.ts"
      )}`,
    },
    {
      before: MODULE,
      description: "blank lines",
      now: MODULE.replace("export function", "\n\nexport function").replace(
        "  return",
        "\n  return"
      ),
    },
    {
      before: MODULE,
      description: "reindented code, beside a module move",
      now: MODULE.replace(
        "  return helper();",
        "    return helper( );"
      ).replace("./helper.ts", "./lib/helper.ts"),
    },
    {
      before: [
        'import type { Count } from "./helper.ts";',
        'import { helper } from "./helper.ts";',
        "",
        "export function run(): Count {",
        "  return helper();",
        "}",
        "",
      ].join("\n"),
      description: "an import type merged into a value import",
      now: [
        'import { type Count, helper } from "./helper.ts";',
        "",
        "export function run(): Count {",
        "  return helper();",
        "}",
        "",
      ].join("\n"),
    },
    {
      before: [
        'import { helper } from "./helper.ts";',
        'import type Count from "./helper.ts";',
        "",
        "export function run(): Count {",
        "  return helper();",
        "}",
        "",
      ].join("\n"),
      description: "a default import type merged into a value import",
      now: [
        'import { type default as Count, helper } from "./helper.ts";',
        "",
        "export function run(): Count {",
        "  return helper();",
        "}",
        "",
      ].join("\n"),
    },
  ])("marks a source whose only change is $description", ({ before, now }) => {
    // Given - a record, then its cited module's imports changed
    changeCited({ before, now, repo });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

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
    {
      description: "a layout change beside a change to the code",
      now: MODULE.replace("  return helper();", "    return helper() + 1;"),
    },
    {
      before: [
        'import type { Count } from "./helper.ts";',
        "",
        "export const one: Count = 1;",
        "",
      ].join("\n"),
      description: "a lone import type made inline, which loads its module",
      now: [
        'import { type Count } from "./helper.ts";',
        "",
        "export const one: Count = 1;",
        "",
      ].join("\n"),
    },
    {
      before: `${MODULE}export type { Count } from "./helper.ts";\n`,
      description: "a type-only re-export pointed at another module",
      now: `${MODULE}export type { Count } from "./other.ts";\n`,
    },
  ])(
    "doesn't mark a source changed by $description",
    ({ before = MODULE, now }) => {
      // Given - a record, then its cited module changed past its named imports
      changeCited({ before, now, repo });

      // When - reading its history
      const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

      // Then - the module's change counts
      expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
    }
  );

  test("doesn't mark names split across modules", () => {
    // Given - a record, then one of its cited module's names imported from
    // a module holding only part of the one it came from
    const before = [
      'import { helper, type Count } from "./helper.ts";',
      "",
      "export function run(): Count {",
      "  return helper();",
      "}",
      "",
    ].join("\n");

    changeCited({
      before,
      now: before.replace(
        'import { helper, type Count } from "./helper.ts";',
        'import { type Count } from "./count.ts";\nimport { helper } from "./helper.ts";'
      ),
      repo,
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - a part of a module may not be what the name named, so it counts
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });

  test("doesn't mark a module the lexer can't read", () => {
    // Given - a record, then its cited module, unreadable before and after,
    // changed only in an import
    const broken = `${MODULE}function open() {\n`;

    changeCited({
      before: broken,
      now: broken.replace("./helper.ts", "./lib/helper.ts"),
      repo,
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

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
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - the change counts
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });

  test("doesn't mark a module with uncommitted changes", () => {
    // Given - a record, then its cited module's import changed and
    // committed, then changed again in the working tree
    const moved = MODULE.replace("./helper.ts", "./lib/helper.ts");

    changeCited({ before: MODULE, now: moved, repo });
    repo.write("src/a.ts", moved.replace("./lib/", "./util/"));

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - the uncommitted change counts
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });

  test("doesn't mark a module for a record no commit re-stamped", () => {
    // Given - a committed module, then an uncommitted record citing it
    repo.write("src/a.ts", MODULE);
    repo.commitAll("add a");
    repo.write("kb/a.md", CITING);

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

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
    const { importOnly } = readImportOnly({
      records: ["kb/a.md", "kb/b.md"],
      repo,
    });

    // Then - neither has a version to compare with
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });

  test("marks a module whose branch was squash-merged with an import change alone", () => {
    // Given - a record, then a branch that changed its cited module's code
    // and put it back, moving an import, squash-merged
    repo.write("src/a.ts", MODULE);
    writeHelpers(repo);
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
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - the squash commit changed only an import
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", ["src/a.ts"]]]));
  });

  test("skips a module with a line break in its path", () => {
    // Given - a record citing two modules changed only in imports, one with
    // a line break in its name, which git cat-file can't name
    repo.write("src/a.ts", MODULE);
    writeHelpers(repo);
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
    const { failures, importOnly } = readImportOnly({
      records: ["kb/a.md"],
      repo,
    });

    // Then - only the other module is marked
    expect(failures).toStrictEqual([]);
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", ["src/a.ts"]]]));
  });

  test("doesn't mark a name moved to a module with other code under it", () => {
    // Given - a record, then its cited module's helper imported from a
    // module that already held a helper of its own
    repo.write(
      "src/other.ts",
      "export function helper(): number {\n  return 2;\n}\n"
    );

    changeCited({
      before: MODULE,
      now: MODULE.replace("./helper.ts", "./other.ts"),
      repo,
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - the name now names other code, so the change counts
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });

  test.each([
    {
      description: "a package",
      now: MODULE.replace("./helper.ts", "helper-package"),
    },
    {
      description: "a module that isn't there",
      now: MODULE.replace("./helper.ts", "./gone.ts"),
    },
    {
      description: "a module outside the repo",
      now: MODULE.replace("./helper.ts", "../../helper.ts"),
    },
  ])("doesn't mark a name moved to $description", ({ now }) => {
    // Given - a record, then its cited module's helper imported from a
    // module whose code can't be read
    changeCited({ before: MODULE, now, repo });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - the change counts
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });

  test("doesn't mark imports that run in another order", () => {
    // Given - a record, then its cited module's imports reordered
    const before = `import "./setup.ts";\n${MODULE}`;

    changeCited({
      before,
      now: MODULE.replace(
        './helper.ts";',
        './helper.ts";\nimport "./setup.ts";'
      ),
      repo,
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - the order counts
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });

  test("skips a source whose history git couldn't read", () => {
    // Given - a record whose cited module an unseen commit changed, with no
    // history read for the module
    const { file, unseen } = fabricateUnseen();

    // When - marking its import-only paths
    const failures = markImportOnlyPaths({
      cited: [{ file, paths: ["src/a.ts"] }],
      isLinear: true,
      pathChanges: new Map(),
      repoRoot: repo.root,
      unseen,
    });

    // Then - it reads nothing, and marks nothing
    expect(failures).toStrictEqual([]);
    expect(unseen.get("kb/a.md")?.importOnlyPaths).toStrictEqual(new Set());
  });

  test("doesn't mark a source whose commits git lists none of", () => {
    // Given - a record whose cited module an unseen commit changed, after a
    // merge, with the re-stamp at `HEAD`, so git lists no commit to judge
    const { changed, file, unseen } = fabricateUnseen();
    const head = repo.git("rev-parse", "HEAD").trim();

    for (const [filePath, commits] of unseen) {
      unseen.set(filePath, { ...commits, restamps: [head] });
    }

    // When - marking its import-only paths
    const failures = markImportOnlyPaths({
      cited: [{ file, paths: ["src/a.ts"] }],
      isLinear: false,
      pathChanges: new Map([
        [
          "src/a.ts",
          {
            commits: [{ committedAt: 1790000000, parents: [], ...changed }],
            isAdded: false,
            isDirty: false,
          },
        ],
      ]),
      repoRoot: repo.root,
      unseen,
    });

    // Then - nothing judged it, so it isn't marked
    expect(failures).toStrictEqual([]);
    expect(unseen.get("kb/a.md")?.importOnlyPaths).toStrictEqual(new Set());
  });

  test("says when git can't read the modules", () => {
    // Given - a record whose cited module an unseen commit changed, in a
    // folder git can't run in
    const { changed, file, unseen } = fabricateUnseen();

    // When - marking its import-only paths
    const failures = markImportOnlyPaths({
      cited: [{ file, paths: ["src/a.ts"] }],
      isLinear: true,
      pathChanges: new Map([
        [
          "src/a.ts",
          {
            commits: [{ committedAt: 1790000000, parents: [], ...changed }],
            isAdded: false,
            isDirty: false,
          },
        ],
      ]),
      repoRoot: path.join(repo.root, "missing"),
      unseen,
    });

    // Then - it says so, and marks nothing
    const question = String.raw`^Couldn't tell which sources of kb\/a\.md`;
    const change = String.raw` changed only in their layout and imports: `;

    expect(failures).toStrictEqual([
      expect.stringMatching(new RegExp(String.raw`${question}${change}`, "u")),
    ]);

    expect(unseen.get("kb/a.md")?.importOnlyPaths).toStrictEqual(new Set());
  });
});

/**
 * Fabricate a record citing `src/a.ts` with one unseen commit to it, and a
 * re-stamp before that.
 */
function fabricateUnseen(): {
  /** The unseen commit. @example `{ hash: "aaaa…", shortHash: "aaaaaaa" }` */
  changed: NonNullable<FileChange["commit"]>;

  /** The record, as read. @example `readCheckedFile({ … })` */
  file: ReturnType<typeof readCheckedFile>;

  /**
   * Its unseen commits, by its path.
   *
   * @example `new Map([["kb/a.md", { … }]])`
   */
  unseen: Map<string, UnseenCommits>;
} {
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
        comparedStamp: undefined,
        hasUncommittedStamp: false,
        importOnlyPaths: new Set(),
        importOnlyRenames: new Set(),
        lastSeen: {
          hash: "b".repeat(40),
          path: "kb/a.md",
          shortHash: "bbbbbbb",
        },
        renamedPaths: new Map(),
        restamps: ["b".repeat(40)],
        splitOrigins: new Map(),
        splitPaths: new Set(),
        splitTargets: new Map(),
        unseen: new Set([changed.hash]),
      },
    ],
  ]);

  return { changed, file, unseen };
}
