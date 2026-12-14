import { describe, expect, test } from "vitest";

import { MODULE, readImportOnly } from "#test/import-only";
import { type TestRepo, useTestRepo } from "#test/repo";
import { CITING } from "#test/source-history";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** A helper module with a type and a function, before a split. */
const HELPER_WHOLE: string = [
  "/*",
  " * Counting.",
  " */",
  'import { type Unit, unit } from "./unit.ts";',
  "",
  "export type Count = Unit;",
  "",
  "/** Count one. */",
  "export function helper(): Count {",
  "  return unit;",
  "}",
  "",
].join("\n");

/** What's left of `HELPER_WHOLE` once `helper` moves to `run.ts`. */
const HELPER_LEFT: string = [
  "/*",
  " * Counting's types.",
  " */",
  'import type { Unit } from "./unit.ts";',
  "",
  "export type Count = Unit;",
  "",
].join("\n");

/** The new module `helper` moves to. */
const RUN: string = [
  "/*",
  " * Counting one.",
  " */",
  'import type { Count } from "./helper.ts";',
  'import { unit } from "./unit.ts";',
  "",
  "/** Count one. */",
  "export function helper(): Count {",
  "  return unit;",
  "}",
  "",
].join("\n");

/** The module `HELPER_WHOLE` imports from. */
const UNIT = "export type Unit = number;\n\nexport const unit = 1;\n";

/**
 * Commit a record citing `src/a.ts` beside some files, then commit changes
 * to them, a file set to `undefined` deleted.
 */
function commitChanges(params: {
  /** Each file's text after, by path. @example `{ "src/a.ts": MODULE }` */
  after: Readonly<Record<string, string | undefined>>;

  /** Each file's text before, by path. @example `{ "src/a.ts": MODULE }` */
  before: Readonly<Record<string, string>>;

  /** The scratch repo. @example repo */
  repo: TestRepo;
}): void {
  const { after, before, repo } = params;

  for (const [filePath, text] of Object.entries(before)) {
    repo.write(filePath, text);
  }

  repo.write("kb/a.md", CITING);
  repo.commitAll("add the record");
  writeAll({ files: after, repo });
  repo.commitAll("change the files");
}

/** Write files to the scratch repo, a file set to `undefined` deleted. */
function writeAll(params: {
  /** Each file's text, by path. @example `{ "src/a.ts": MODULE }` */
  files: Readonly<Record<string, string | undefined>>;

  /** The scratch repo. @example repo */
  repo: TestRepo;
}): void {
  const { files, repo } = params;

  for (const [filePath, text] of Object.entries(files)) {
    if (text === undefined) {
      repo.git("rm", "--quiet", filePath);
    } else {
      repo.write(filePath, text);
    }
  }
}

describe("judgeMoves", () => {
  test("follows a name a split moved to a new module", () => {
    // Given - a record, then its cited module's helper split out of the
    // module it came from into a new one
    commitChanges({
      after: {
        "src/a.ts": MODULE.replace("./helper.ts", "./run.ts"),
        "src/helper.ts": HELPER_LEFT,
        "src/run.ts": RUN,
      },
      before: {
        "src/a.ts": MODULE,
        "src/helper.ts": HELPER_WHOLE,
        "src/unit.ts": UNIT,
      },
      repo,
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - the name names the same code, so only an import changed
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", ["src/a.ts"]]]));
  });

  test("follows a name moved into a module that was there", () => {
    // Given - a record, then its cited module's helper moved into a module
    // that held code of its own
    const other = 'export const other = "other";\n';

    commitChanges({
      after: {
        "src/a.ts": MODULE.replace("./helper.ts", "./run.ts"),
        "src/helper.ts": HELPER_LEFT,
        "src/run.ts": `${RUN}\n${other}`,
      },
      before: {
        "src/a.ts": MODULE,
        "src/helper.ts": HELPER_WHOLE,
        "src/run.ts": other,
        "src/unit.ts": UNIT,
      },
      repo,
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - only an import changed
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", ["src/a.ts"]]]));
  });

  test("follows a split whose new module imports another new one", () => {
    /*
     * Given - a record, then its cited module's helper moved to a new
     * module, and the constant it returns to a second new module only the
     * first imports
     */
    const before = [
      "export type Count = number;",
      "",
      "const unit = 1;",
      "",
      "/** Count one. */",
      "export function helper(): Count {",
      "  return unit;",
      "}",
      "",
    ].join("\n");

    commitChanges({
      after: {
        "src/a.ts": MODULE.replace("./helper.ts", "./run.ts"),
        "src/helper.ts": "export type Count = number;\n",
        "src/one.ts": "export const unit = 1;\n",
        "src/run.ts": [
          'import type { Count } from "./helper.ts";',
          'import { unit } from "./one.ts";',
          "",
          "/** Count one. */",
          "export function helper(): Count {",
          "  return unit;",
          "}",
          "",
        ].join("\n"),
      },
      before: { "src/a.ts": MODULE, "src/helper.ts": before },
      repo,
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - only an import changed
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", ["src/a.ts"]]]));
  });

  test("follows a split that took a type out of a module still there", () => {
    /*
     * Given - a record, then its cited module's helper moved to a new
     * module, and the type it returns moved out of `unit.ts`, which the new
     * module still imports, into a second new module
     */
    commitChanges({
      after: {
        "src/a.ts": MODULE.replace("./helper.ts", "./run.ts"),
        "src/helper.ts": undefined,
        "src/run.ts": [
          'import type { Unit } from "./unit-types.ts";',
          'import { unit } from "./unit.ts";',
          "",
          "export type Count = Unit;",
          "",
          "/** Count one. */",
          "export function helper(): Count {",
          "  return unit;",
          "}",
          "",
        ].join("\n"),
        "src/unit-types.ts": "export type Unit = number;\n",
        "src/unit.ts": "export const unit = 1;\n",
      },
      before: {
        "src/a.ts": MODULE,
        "src/helper.ts": HELPER_WHOLE.replace(
          ["/*", " * Counting.", " */", ""].join("\n"),
          ""
        ),
        "src/unit.ts": UNIT,
      },
      repo,
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - only an import changed
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", ["src/a.ts"]]]));
  });

  test("lets a split's modules stand anywhere in the import order", () => {
    // Given - a record, then its cited module's names split between the
    // module they came from and a new one, with another module between
    const before = [
      'import { helper, type Count } from "./helper.ts";',
      'import { other } from "./other.ts";',
      "",
      "export function run(): Count {",
      "  return helper() + other;",
      "}",
      "",
    ].join("\n");

    commitChanges({
      after: {
        "src/a.ts": before.replace(
          'import { helper, type Count } from "./helper.ts";\nimport { other } from "./other.ts";',
          'import { type Count } from "./helper.ts";\nimport { other } from "./other.ts";\nimport { helper } from "./run.ts";'
        ),
        "src/helper.ts": HELPER_LEFT,
        "src/run.ts": RUN,
      },
      before: {
        "src/a.ts": before,
        "src/helper.ts": HELPER_WHOLE,
        "src/other.ts": "export const other = 2;\n",
        "src/unit.ts": UNIT,
      },
      repo,
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - only imports changed
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", ["src/a.ts"]]]));
  });

  test.each([
    {
      description: "a moved declaration edited",
      run: RUN.replace("return unit;", "return unit + 1;"),
    },
    {
      description: "a statement in the new module",
      run: `${RUN}\nconsole.log(helper());\n`,
    },
  ])("doesn't follow a split with $description", ({ run }) => {
    // Given - a record, then its cited module's helper split out with more
    // than a move
    commitChanges({
      after: {
        "src/a.ts": MODULE.replace("./helper.ts", "./run.ts"),
        "src/helper.ts": HELPER_LEFT,
        "src/run.ts": run,
      },
      before: {
        "src/a.ts": MODULE,
        "src/helper.ts": HELPER_WHOLE,
        "src/unit.ts": UNIT,
      },
      repo,
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - the change counts
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });

  test("doesn't follow a split across too many modules", () => {
    // Given - a record, then its cited module's helper moved to a new
    // module that imports 32 other new modules
    const count = 32;
    const parts = Array.from({ length: count }, (_, index) => index);

    commitChanges({
      after: {
        "src/a.ts": MODULE.replace("./helper.ts", "./run.ts"),
        "src/helper.ts": HELPER_LEFT,
        "src/run.ts": [
          ...parts.map(
            (index) =>
              `import { part${String(index)} } from "./part${String(index)}.ts";`
          ),
          RUN,
        ].join("\n"),
        ...Object.fromEntries(
          parts.map((index) => [
            `src/part${String(index)}.ts`,
            `export const part${String(index)} = ${String(index)};\n`,
          ])
        ),
      },
      before: {
        "src/a.ts": MODULE,
        "src/helper.ts": HELPER_WHOLE,
        "src/unit.ts": UNIT,
      },
      repo,
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - the group is too large to judge, so the change counts
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });

  test.each([
    {
      description: "a module moved whole",
      edited: "src/lib/helper.ts",
      moved: {
        "src/a.ts": MODULE.replace("./helper.ts", "./lib/helper.ts"),
        "src/helper.ts": undefined,
        "src/lib/helper.ts": HELPER_WHOLE.replaceAll("./unit.ts", "../unit.ts"),
      },
    },
    {
      description: "a split",
      edited: "src/run.ts",
      moved: {
        "src/a.ts": MODULE.replace("./helper.ts", "./run.ts"),
        "src/helper.ts": HELPER_LEFT,
        "src/run.ts": RUN,
      },
    },
  ])(
    "follows $description, then judges a later edit to the moved code alone",
    ({ edited, moved }) => {
      // Given - a record, then its cited module's helper moved, then the
      // moved helper edited in a later commit
      commitChanges({
        after: moved,
        before: {
          "src/a.ts": MODULE,
          "src/helper.ts": HELPER_WHOLE,
          "src/unit.ts": UNIT,
        },
        repo,
      });

      const text = repo.read(edited);

      repo.write(
        edited,
        text.replace("return unit;", "return unit > 0 ? unit : 0;")
      );

      repo.commitAll("edit the moved helper");

      // When - reading its history
      const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

      // Then - the commit that moved it changed only an import, and the
      // later edit didn't touch the cited module
      expect(importOnly).toStrictEqual(new Map([["kb/a.md", ["src/a.ts"]]]));
    }
  );

  test("still counts a later edit to the cited module itself", () => {
    // Given - a record, then its cited module's helper moved, then the
    // cited module's own code edited
    commitChanges({
      after: {
        "src/a.ts": MODULE.replace("./helper.ts", "./run.ts"),
        "src/helper.ts": HELPER_LEFT,
        "src/run.ts": RUN,
      },
      before: {
        "src/a.ts": MODULE,
        "src/helper.ts": HELPER_WHOLE,
        "src/unit.ts": UNIT,
      },
      repo,
    });

    repo.write(
      "src/a.ts",
      repo.read("src/a.ts").replace("return helper();", "return helper() + 1;")
    );

    repo.commitAll("edit a");

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - the change counts
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });

  test("follows two names a split moved together", () => {
    // Given - a record, then its cited module's two names moved to a module
    // that isn't the old one moved whole, since its header changed
    const before = [
      'import { helper, type Count } from "./helper.ts";',
      "",
      "export function run(): Count {",
      "  return helper();",
      "}",
      "",
    ].join("\n");

    commitChanges({
      after: {
        "src/a.ts": before.replace("./helper.ts", "./run.ts"),
        "src/helper.ts": undefined,
        "src/run.ts": HELPER_WHOLE.replace("Counting.", "Counting, moved."),
      },
      before: {
        "src/a.ts": before,
        "src/helper.ts": HELPER_WHOLE,
        "src/unit.ts": UNIT,
      },
      repo,
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - only an import changed
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", ["src/a.ts"]]]));
  });

  test("follows a split whose module imports a package and a missing file", () => {
    // Given - a record, then its cited module's helper split out to a new
    // module that also imports a package and a file that isn't there
    const imports = [
      'import type { DateTime } from "luxon";',
      'import type { Ghost } from "./ghost.ts";',
      "",
    ].join("\n");

    commitChanges({
      after: {
        "src/a.ts": MODULE.replace("./helper.ts", "./run.ts"),
        "src/helper.ts": HELPER_LEFT.replace(" */\n", ` */\n${imports}`),
        "src/run.ts": RUN,
      },
      before: {
        "src/a.ts": MODULE,
        "src/helper.ts": HELPER_WHOLE.replace(" */\n", ` */\n${imports}`),
        "src/unit.ts": UNIT,
      },
      repo,
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - only an import changed
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", ["src/a.ts"]]]));
  });

  test("follows a split that deletes a module it moves code out of", () => {
    // Given - a record, then its cited module's helper split out to a new
    // module that also takes in all of `unit.ts`, which is deleted
    const run = RUN.replace('import { unit } from "./unit.ts";\n', `\n${UNIT}`);

    commitChanges({
      after: {
        "src/a.ts": MODULE.replace("./helper.ts", "./run.ts"),
        "src/helper.ts": HELPER_LEFT.replace("./unit.ts", "./run.ts"),
        "src/run.ts": run,
        "src/unit.ts": undefined,
      },
      before: {
        "src/a.ts": MODULE,
        "src/helper.ts": HELPER_WHOLE,
        "src/unit.ts": UNIT,
      },
      repo,
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - only an import changed
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", ["src/a.ts"]]]));
  });

  test("follows a split after which a chain of inert modules no longer loads", () => {
    // Given - a record, then its cited module's helper split out, the old
    // module having loaded `mid.ts`, which loads `deep.ts`, both inert
    const mid = 'import { mid } from "./mid.ts";\n';

    commitChanges({
      after: {
        "src/a.ts": MODULE.replace("./helper.ts", "./run.ts"),
        "src/helper.ts": HELPER_LEFT,
        "src/run.ts": RUN,
      },
      before: {
        "src/a.ts": MODULE,
        "src/deep.ts": "export const deep = 1;\n",
        "src/helper.ts": HELPER_WHOLE.replace(" */\n", ` */\n${mid}`),
        "src/mid.ts":
          'import { deep } from "./deep.ts";\n\nexport const mid = deep;\n',
        "src/unit.ts": UNIT,
      },
      repo,
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - only an import changed, since the chain ran nothing
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", ["src/a.ts"]]]));
  });

  test("follows a split whose modules load one module twice", () => {
    // Given - a record, then its cited module's helper split out to a new
    // module that loads `unit.ts` itself and through what's left
    const loadsUnit = (text: string): string =>
      text.replace("import type { Unit }", "import { type Unit }");

    commitChanges({
      after: {
        "src/a.ts": MODULE.replace("./helper.ts", "./run.ts"),
        "src/helper.ts": loadsUnit(HELPER_LEFT),
        "src/run.ts": RUN.replace(
          'import type { Count } from "./helper.ts";',
          'import { type Count } from "./helper.ts";'
        ),
      },
      before: {
        "src/a.ts": MODULE,
        "src/helper.ts": HELPER_WHOLE,
        "src/unit.ts": UNIT,
      },
      repo,
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - only an import changed
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", ["src/a.ts"]]]));
  });

  test("follows a split beside a module found at two paths", () => {
    // Given - a record, then its cited module's helper split out, both
    // modules loading `./extra`, which is at `extra.ts` and `extra.js`
    const extra = 'import { extra } from "./extra";\n';

    commitChanges({
      after: {
        "src/a.ts": MODULE.replace("./helper.ts", "./run.ts"),
        "src/helper.ts": HELPER_LEFT,
        "src/run.ts": RUN.replace(" */\n", ` */\n${extra}`),
      },
      before: {
        "src/a.ts": MODULE,
        "src/extra.js": "export const extra = 1;\n",
        "src/extra.ts": "export const extra = 1;\n",
        "src/helper.ts": HELPER_WHOLE.replace(" */\n", ` */\n${extra}`),
        "src/unit.ts": UNIT,
      },
      repo,
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - only an import changed
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", ["src/a.ts"]]]));
  });

  test("doesn't follow a split after which a package no longer loads", () => {
    // Given - a record, then its cited module's helper split out, leaving
    // the package the old module loaded in a module only types come from
    const imports = 'import { DateTime } from "luxon";\n';

    commitChanges({
      after: {
        "src/a.ts": MODULE.replace("./helper.ts", "./run.ts"),
        "src/helper.ts": HELPER_LEFT.replace(" */\n", ` */\n${imports}`),
        "src/run.ts": RUN,
      },
      before: {
        "src/a.ts": MODULE,
        "src/helper.ts": HELPER_WHOLE.replace(" */\n", ` */\n${imports}`),
        "src/unit.ts": UNIT,
      },
      repo,
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - the change counts, since loading `src/a.ts` runs less
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });

  test("doesn't follow a split whose new module runs code as it loads", () => {
    // Given - a record, then its cited module's helper split out to a new
    // module that also calls a function as it loads
    commitChanges({
      after: {
        "src/a.ts": MODULE.replace("./helper.ts", "./run.ts"),
        "src/helper.ts": HELPER_LEFT,
        "src/run.ts": `${RUN}\nexport const started = Date.now();\n`,
      },
      before: {
        "src/a.ts": MODULE,
        "src/helper.ts": `${HELPER_WHOLE}\nexport const started = Date.now();\n`,
        "src/unit.ts": UNIT,
      },
      repo,
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - the change counts
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });

  test("doesn't follow a name whose own group changed, beside one that held", () => {
    // Given - a record, then one of its cited module's names split out
    // unchanged, and another moved with its code edited
    const before = [
      'import { helper } from "./helper.ts";',
      'import { other } from "./other.ts";',
      "",
      "export function run(): number {",
      "  return helper() + other;",
      "}",
      "",
    ].join("\n");

    commitChanges({
      after: {
        "src/a.ts": before
          .replace("./helper.ts", "./run.ts")
          .replace("./other.ts", "./elsewhere.ts"),
        "src/elsewhere.ts": "export const other = 3;\n",
        "src/helper.ts": HELPER_LEFT,
        "src/other.ts": undefined,
        "src/run.ts": RUN,
      },
      before: {
        "src/a.ts": before,
        "src/helper.ts": HELPER_WHOLE,
        "src/other.ts": "export const other = 2;\n",
        "src/unit.ts": UNIT,
      },
      repo,
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - one name names other code, so the change counts
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });
});
