import { describe, expect, test } from "vitest";

import type { ModuleText } from "./moved-code.ts";

import { judgeSplit } from "./moved-split.ts";

/** The module a split takes `helper` and `Count` out of. */
const WHOLE: string = [
  "/*",
  " * Counting.",
  " */",
  'import { DateTime } from "luxon";',
  "",
  "export type Count = number;",
  "",
  "/** Count one. */",
  "export function helper(): Count {",
  "  return DateTime.now().day > 0 ? 1 : 1;",
  "}",
  "",
  "/** Count two. */",
  "export function twice(): Count {",
  "  return helper() + helper();",
  "}",
  "",
].join("\n");

/** What's left of `WHOLE` once `helper` and `Count` move to `b.ts`. */
const LEFT: string = [
  "/*",
  " * Counting, twice.",
  " */",
  'import { type Count, helper } from "./b.ts";',
  "",
  "/** Count two. */",
  "export function twice(): Count {",
  "  return helper() + helper();",
  "}",
  "",
].join("\n");

/** The new module `helper` and `Count` move to. */
const MOVED: string = [
  "/*",
  " * Counting once.",
  " */",
  'import { DateTime } from "luxon";',
  "",
  "/** Count one. */",
  "export function helper(): Count {",
  "  return DateTime.now().day > 0 ? 1 : 1;",
  "}",
  "",
  "export type Count = number;",
  "",
].join("\n");

/**
 * Judge a split of `src/a.ts` into `src/a.ts` and `src/b.ts`.
 *
 * @returns what judgeSplit returns.
 */
function judge(params: {
  /** `src/a.ts` and `src/b.ts` at the later commit. @example [LEFT, MOVED] */
  after: readonly [string | undefined, string | undefined];

  /**
   * `src/a.ts` and `src/b.ts` at the earlier commit.
   *
   * @example [WHOLE, undefined]
   */
  before: readonly [string | undefined, string | undefined];
}): ReturnType<typeof judgeSplit> {
  const { after, before } = params;
  const modules = (texts: readonly (string | undefined)[]): ModuleText[] =>
    ["src/a.ts", "src/b.ts"].map((filePath, index) => ({
      filePath,
      text: texts[index],
    }));

  return judgeSplit({ after: modules(after), before: modules(before) });
}

describe("judgeSplit", () => {
  test("keeps a split into a new module, whatever its order and header", () => {
    // When - a module is split in two
    const resolve = judge({ after: [LEFT, MOVED], before: [WHOLE, undefined] });

    // Then - a moved name means the same declaration at both commits
    const was = resolve?.({
      imported: "helper",
      paths: ["src/a.ts"],
      side: "before",
    });

    expect(was).toMatch(/^declared /u);

    expect(
      resolve?.({ imported: "helper", paths: ["src/b.ts"], side: "after" })
    ).toBe(was);

    expect(
      resolve?.({ imported: "helper", paths: ["src/a.ts"], side: "after" })
    ).toBe("missing helper");

    expect(
      resolve?.({ imported: "helper", paths: ["src/c.ts"], side: "after" })
    ).toBe("file src/c.ts helper");
  });

  test("reads a namespace import as the module it names", () => {
    // Given - a module that reads `b.ts` as a namespace before and after
    // `helper` moves there
    const twice = [
      "/** Count two. */",
      "export function twice(): number {",
      "  return helper() + more.extra;",
      "}",
      "",
    ].join("\n");
    const helper = [
      "/** Count one. */",
      "export function helper(): number {",
      "  return 1;",
      "}",
      "",
    ].join("\n");
    const extra = "export const extra = 1;\n";
    const more = 'import * as more from "./b.ts";\n';

    // When - `helper` moves to `b.ts`
    const resolve = judge({
      after: [
        `${more}import { helper } from "./b.ts";\n\n${twice}`,
        `${extra}\n${helper}`,
      ],
      before: [`${more}\n${helper}\n${twice}`, extra],
    });

    // Then - the namespace names `b.ts` at both commits
    expect(
      resolve?.({ imported: "*", paths: ["src/b.ts"], side: "after" })
    ).toBe("namespace src/b.ts");
  });

  test("keeps a name moved into a module that was there", () => {
    // Given - `b.ts` already holds a declaration of its own
    const own = "export const other = 2;\n";

    // When - `helper` and `Count` move into it
    const resolve = judge({
      after: [LEFT, `${MOVED}\n${own}`],
      before: [WHOLE, own],
    });

    // Then - the split is kept
    expect(resolve).toBeDefined();
  });

  test("keeps an export added to a private helper moved out", () => {
    // Given - a helper private to the module it leaves
    const before = WHOLE.replace("export function helper", "function helper");

    // When - it's exported from its new module
    const resolve = judge({
      after: [LEFT, MOVED],
      before: [before, undefined],
    });

    // Then - the split is kept
    expect(resolve).toBeDefined();
  });

  test.each([
    {
      after: [LEFT, MOVED.replace("? 1 : 1", "? 1 : 2")],
      description: "a moved declaration edited",
    },
    {
      after: [LEFT, `${MOVED}\nrun();\n`],
      description: "a statement added",
    },
    {
      after: [LEFT, `${MOVED}\nexport const extra = 1;\n`],
      description: "a declaration added",
    },
    {
      after: [LEFT, MOVED.replace("export function helper", "function helper")],
      description: "an export taken off",
    },
    {
      after: [LEFT, MOVED.replace('from "luxon"', 'from "./luxon.ts"')],
      description: "a name the moved code uses imported from elsewhere",
    },
    {
      after: [LEFT, MOVED.replace('import { DateTime } from "luxon";', "")],
      description: "a name the moved code uses no longer imported",
    },
  ])("fails on $description", ({ after }) => {
    // When - a split changes more than where the code is
    const resolve = judge({
      after: [after[0], after[1]],
      before: [WHOLE, undefined],
    });

    // Then - it isn't kept
    expect(resolve).toBeUndefined();
  });

  test("fails a declaration moved where a name it uses means another", () => {
    // Given - two modules, each with a private `h` of its own
    const a = "function h(): number {\n  return 1;\n}\n";
    const b = "function h(): number {\n  return 2;\n}\n";
    const user = "export const x = (): number => h();\n";

    // When - the declaration using `h` moves from `a.ts` to `b.ts`
    const resolve = judge({
      after: [a, `${b}\n${user}`],
      before: [`${a}\n${user}`, b],
    });

    // Then - it isn't kept, since its `h` is now the other one
    expect(resolve).toBeUndefined();
  });

  test.each([
    {
      before: [WHOLE, WHOLE.replace("Counting.", "Counting again.")],
      description: "a declaration in two modules",
    },
    {
      before: [`${WHOLE}\nrun();\n`, undefined],
      description: "a module that isn't whole declarations",
    },
  ])("fails on $description at the earlier commit", ({ before }) => {
    // When - the earlier commit can't be split into declarations once each
    const resolve = judge({
      after: [LEFT, MOVED],
      before: [before[0], before[1]],
    });

    // Then - it isn't kept
    expect(resolve).toBeUndefined();
  });

  test("tells no declaration when two modules may be the file", () => {
    // Given - a module at `b.ts` and another at `b.js`
    const resolve = judgeSplit({
      after: [
        { filePath: "src/b.js", text: "export const b = 1;\n" },
        { filePath: "src/b.ts", text: "export const c = 1;\n" },
      ],
      before: [
        { filePath: "src/b.js", text: "export const b = 1;\n" },
        { filePath: "src/b.ts", text: "export const c = 1;\n" },
      ],
    });

    // When - a name is imported as `./b.js`, which may name either
    const read = resolve?.({
      imported: "b",
      paths: ["src/b.ts", "src/b.js"],
      side: "after",
    });

    // Then - it can't be told
    expect(resolve).toBeDefined();
    expect(read).toBeUndefined();
  });

  test("fails a moved declaration that uses a name two modules may be", () => {
    // Given - a declaration using a name imported as `./b.js`, with a module
    // at both `b.ts` and `b.js`
    const user = 'import { b } from "./b.js";\n\nexport const a = b;\n';
    const modules: ModuleText[] = [
      { filePath: "src/a.ts", text: user },
      { filePath: "src/b.js", text: "export const b = 1;\n" },
      { filePath: "src/b.ts", text: "export const c = 1;\n" },
    ];

    // When - the group is judged
    const resolve = judgeSplit({ after: modules, before: modules });

    // Then - it isn't kept
    expect(resolve).toBeUndefined();
  });
});
