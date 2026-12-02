import { describe, expect, test } from "vitest";

import { isMovedCode, listModulePaths } from "./moved-code.ts";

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

describe("isMovedCode", () => {
  /** A module with two functions. */
  const BEFORE = [
    'import { log } from "./log.ts";',
    "",
    "function a(): number {",
    "  return 1;",
    "}",
    "",
    "export function b(): number {",
    "  return a();",
    "}",
    "",
  ].join("\n");

  test.each([
    {
      description: "code moved with a comment added at a line's end",
      isWanted: false,
      now: [
        'import { log } from "../log.ts";',
        "",
        "/**",
        " * One.",
        " */",
        "export function a(): number {",
        "  return 1; // one",
        "}",
        "",
      ].join("\n"),
    },
    {
      description: "code moved with a doc comment and an export",
      isWanted: true,
      now: [
        'import { log } from "../log.ts";',
        "",
        "/**",
        " * One.",
        " */",
        "export function a(): number {",
        "  return 1;",
        "}",
      ].join("\n"),
    },
    {
      description: "code changed as it moved",
      isWanted: false,
      now: "export function a(): number {\n  return 2;\n}\n",
    },
    {
      description: "a module the lexer can't read",
      isWanted: false,
      now: "export function a(): number {\n",
    },
    {
      description: "a module that isn't there",
      isWanted: false,
      now: undefined,
    },
  ])("says whether $description is moved code", ({ isWanted, now }) => {
    // Given - a module's code before, and a module a name moved to

    // When - judging the move
    const isMoved = isMovedCode({ before: BEFORE, now });

    // Then - only lines the old module held pass
    expect(isMoved).toBe(isWanted);
  });

  test("says false when the old module can't be read", () => {
    // Given - an old module the lexer can't read

    // When - judging the move
    const isMoved = isMovedCode({
      before: "function a() {\n",
      now: "export const a = 1;\n",
    });

    // Then - nothing to compare with
    expect(isMoved).toBe(false);
  });
});
