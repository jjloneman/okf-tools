import { describe, expect, test } from "vitest";

import { isMovedModule, listModulePaths } from "./moved-code.ts";

describe("listModulePaths", () => {
  test.each([
    {
      description: "a TypeScript file",
      specifier: "./b.ts",
      want: ["src/b.ts"],
    },
    {
      description: "a JavaScript name for a TypeScript file",
      specifier: "../lib/b.js",
      want: ["lib/b.ts", "lib/b.js"],
    },
    {
      description: "a CommonJS name",
      specifier: "./b.cjs",
      want: ["src/b.cts", "src/b.cjs"],
    },
    {
      description: "a folder",
      specifier: "./lib/",
      want: [
        "src/lib.ts",
        "src/lib.js",
        "src/lib/index.ts",
        "src/lib/index.js",
      ],
    },
    {
      description: "a JSON file",
      specifier: "./data.json",
      want: ["src/data.json"],
    },
    {
      description: "the repo's root",
      specifier: "..",
      want: undefined,
    },
    {
      description: "a name with no extension",
      specifier: "./b",
      want: ["src/b.ts", "src/b.js", "src/b/index.ts", "src/b/index.js"],
    },
    { description: "a package", specifier: "luxon", want: undefined },
    { description: "an import alias", specifier: "#b", want: undefined },
    {
      description: "a path outside the repo",
      specifier: "../../b.ts",
      want: undefined,
    },
    {
      description: "the folder above the repo",
      specifier: "../..",
      want: undefined,
    },
    {
      description: "a path with a line break",
      specifier: "./b\nc.ts",
      want: undefined,
    },
    { description: "no specifier", specifier: undefined, want: undefined },
  ])("lists the paths for $description", ({ specifier, want }) => {
    // Given - a specifier imported by src/a.ts

    // When - listing the paths it may name
    const paths = listModulePaths({ from: "src/a.ts", specifier });

    // Then - they're the files TypeScript tries, or none
    expect(paths).toStrictEqual(want);
  });
});

describe("isMovedModule", () => {
  /** A module with a guard, its import, and a side-effect import. */
  const BEFORE = [
    'import "./setup.ts";',
    'import { log } from "./log.ts";',
    "",
    "/** Sort ascending. */",
    "export function sortAsc(x: number[]): number[] {",
    "  log(x);",
    "  return x.sort();",
    "}",
    "",
  ].join("\n");

  test.each([
    {
      description: "the module moved whole, its imports pointed back",
      filePath: "src/lib/sort.ts",
      isWanted: true,
      text: BEFORE.replace('"./setup.ts"', '"../setup.ts"').replace(
        '"./log.ts"',
        '"../log.ts"'
      ),
    },
    {
      description: "the module moved whole and reindented",
      filePath: "src/lib/sort.ts",
      isWanted: true,
      text: BEFORE.replace('"./setup.ts"', '"../setup.ts"')
        .replace('"./log.ts"', '"../log.ts"')
        .replace("  log(x);\n", "    log(x);\n\n"),
    },
    {
      description: "the module renamed in its folder",
      filePath: "src/order.ts",
      isWanted: true,
      text: BEFORE,
    },
    {
      description: "a line dropped",
      filePath: "src/order.ts",
      isWanted: false,
      text: BEFORE.replace("  log(x);\n", ""),
    },
    {
      description: "lines recombined",
      filePath: "src/order.ts",
      isWanted: false,
      text: BEFORE.replace("x.sort();", "x.sort().reverse();"),
    },
    {
      description: "a comment changed",
      filePath: "src/order.ts",
      isWanted: false,
      text: BEFORE.replace("Sort ascending.", "Sort."),
    },
    {
      description: "a name imported from elsewhere",
      filePath: "src/order.ts",
      isWanted: false,
      text: BEFORE.replace('"./log.ts"', '"./other-log.ts"'),
    },
    {
      description: "a relative path left as it was, from another folder",
      filePath: "src/lib/sort.ts",
      isWanted: false,
      text: BEFORE,
    },
    {
      description: "a side-effect import dropped",
      filePath: "src/order.ts",
      isWanted: false,
      text: BEFORE.replace('import "./setup.ts";\n', ""),
    },
    {
      description: "a path outside the repo",
      filePath: "order.ts",
      isWanted: false,
      text: BEFORE.replace('"./log.ts"', '"../log.ts"'),
    },
    {
      description: "a name imported from a package instead",
      filePath: "src/order.ts",
      isWanted: false,
      text: BEFORE.replace('"./log.ts"', '"log"'),
    },
    {
      description: "a dynamic import",
      filePath: "src/order.ts",
      isWanted: false,
      text: `${BEFORE}const later = import("./later.ts");\n`,
    },
    {
      description: "a module the lexer can't read",
      filePath: "src/order.ts",
      isWanted: false,
      text: `${BEFORE}function open() {\n`,
    },
    {
      description: "a module that isn't there",
      filePath: "src/order.ts",
      isWanted: false,
      text: undefined,
    },
  ])("says whether $description is a move", ({ filePath, isWanted, text }) => {
    // Given - src/sort.ts before, and the module a name moved to

    // When - judging the move
    const isMoved = isMovedModule({
      before: { filePath: "src/sort.ts", text: BEFORE },
      now: { filePath, text },
    });

    // Then - only the same module, importing the same files, passes
    expect(isMoved).toBe(isWanted);
  });

  test("says a type-only re-export left as it was isn't a move", () => {
    // Given - a module re-exporting a type, moved a folder deeper with only
    // its named import pointed back
    const before =
      'import { log } from "./log.ts";\nexport type { Entry } from "./types.ts";\nlog();\n';
    const now = before.replace('"./log.ts"', '"../log.ts"');

    // When - judging the move
    const isMoved = isMovedModule({
      before: { filePath: "src/a.ts", text: before },
      now: { filePath: "src/lib/a.ts", text: now },
    });

    // Then - the re-export names another file now, so it counts
    expect(isMoved).toBe(false);
  });

  test("says false when the old module isn't there", () => {
    // Given - no old module

    // When - judging a move
    const isMoved = isMovedModule({
      before: { filePath: "src/a.ts", text: undefined },
      now: { filePath: "src/lib/a.ts", text: "export const a = 1;\n" },
    });

    // Then - nothing to compare with
    expect(isMoved).toBe(false);
  });

  test("says a module importing the same package from elsewhere moved", () => {
    // Given - a module importing a package, moved to another folder
    const text = 'import { DateTime } from "luxon";\nDateTime.now();\n';

    // When - judging the move
    const isMoved = isMovedModule({
      before: { filePath: "src/a.ts", text },
      now: { filePath: "src/lib/a.ts", text },
    });

    // Then - a package names the same module from any folder
    expect(isMoved).toBe(true);
  });
});
