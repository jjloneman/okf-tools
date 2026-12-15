import { describe, expect, test } from "vitest";

import { readDeclarations } from "./module-chunks.ts";

describe("readDeclarations", () => {
  test.each([
    {
      description: "an exported function and a type",
      names: ["Count", "helper"],
      text: [
        "export type Count = number;",
        "",
        "/** Count one. */",
        "export function helper(): Count {",
        "  return 1;",
        "}",
        "",
      ].join("\n"),
    },
    {
      description: "a header before the imports, left out",
      names: ["run"],
      text: [
        "/*",
        " * What the module does.",
        " */",
        'import { helper } from "./helper.ts";',
        "",
        "export const run = (): number => helper();",
        "",
      ].join("\n"),
    },
    {
      description: "imports after the code",
      names: ["run"],
      text: [
        "export const run = (): number => helper();",
        'import { helper } from "./helper.ts";',
        "",
      ].join("\n"),
    },
    {
      description: "an async generator, a class, an interface and an enum",
      names: ["walk", "Walker", "Step", "Kind"],
      text: [
        "async function* walk(): AsyncGenerator<number> {",
        "  yield 1;",
        "}",
        "class Walker {",
        "  step = `a ${walk.name} b`;",
        "}",
        "interface Step { size: number }",
        "enum Kind { A, B }",
      ].join("\n"),
    },
    {
      description: "a let, a union over lines and a trailing comment",
      names: ["count", "Shape"],
      text: [
        "let count = [1, 2].length; // two",
        "type Shape =",
        "  | { kind: 1 }",
        "  | { kind: 2 };",
        "// the end",
        "",
      ].join("\n"),
    },
    {
      description: "comments between declarations, kept with the next",
      names: ["a", "b"],
      text: ["const a = 1;", "// first", "// second", "const b = 2;"].join(
        "\n"
      ),
    },
    { description: "an empty module", names: [], text: "" },
  ])("reads $description", ({ names, text }) => {
    // When - its declarations are read
    const read = readDeclarations({ isInertRequired: true, text });

    // Then - each declaration's name is found, a comment alone naming none
    expect(
      read?.chunks.flatMap(({ name }) => (name === undefined ? [] : [name]))
    ).toStrictEqual(names);
  });

  test.each([
    { description: "a statement", text: "run();" },
    {
      description: "a statement after a declaration",
      text: "const a = 1;\nrun();",
    },
    {
      description: "a statement after a function",
      text: "function a() {}\nrun();",
    },
    { description: "a declaration with no semicolon", text: "const a = 1" },
    { description: "a closing bracket too many", text: "const a = 1;\n}" },
    { description: "a bracket left open", text: "function a() {" },
    { description: "a side-effect import", text: 'import "./setup.ts";' },
    { description: "a re-export", text: 'export { a } from "./a.ts";' },
    { description: "a dynamic import", text: 'const a = import("./a.ts");' },
    { description: "an import.meta", text: "const a = import.meta.url;" },
    { description: "a default export", text: "export default 1;" },
    { description: "a var", text: "var a = 1;" },
    { description: "a destructured const", text: "const { a } = b;" },
    { description: "a keyword with no name", text: "let" },
    { description: "an async class", text: "async class A {}" },
    {
      description: "a division the lexer may misread",
      text: "const a = b! / 2;",
    },
    { description: "text the lexer can't read", text: 'import { a } from "' },
  ])("fails on $description", ({ text }) => {
    // When - its declarations are read
    const read = readDeclarations({ isInertRequired: true, text });

    // Then - it isn't whole declarations
    expect(read).toBeUndefined();
  });

  test.each([
    { description: "a TypeScript pragma", pragma: "/* @ts-nocheck */" },
    { description: "a test runner's", pragma: "/* @vitest-environment */" },
    { description: "a lint directive", pragma: "/* eslint-disable */" },
    { description: "a license", pragma: "/*! Licensed. */" },
  ])("keeps $description header", ({ pragma }) => {
    // Given - a module whose first comment is a pragma
    const text = `${pragma}\nimport { a } from "./a.ts";\nconst b = a;`;

    // When - its declarations are read
    const read = readDeclarations({ isInertRequired: true, text });

    // Then - the pragma stays, with the declaration after it
    expect(read?.chunks.map(({ name }) => name)).toStrictEqual(["b"]);
    expect(read?.chunks[0]?.key).toContain(pragma);
  });

  test("leaves out the header of a module with no imports", () => {
    // Given - a module whose header no import follows
    const text = "/*\n * Counting.\n */\n\nexport const b = 1;\n";

    // When - its declarations are read
    const read = readDeclarations({ isInertRequired: true, text });

    // Then - the header is left out
    expect(read?.chunks[0]?.key).not.toContain("Counting");
  });

  test("keeps a first declaration's doc comment in a module with no imports", () => {
    // Given - a module that opens with a declaration's doc comment
    const text = "/** One. */\nexport const b = 1;\n";

    // When - its declarations are read
    const read = readDeclarations({ isInertRequired: true, text });

    // Then - the doc comment stays with its declaration
    expect(read?.chunks[0]?.key).toContain("One.");
  });

  test("fails a declaration that runs code as the module loads", () => {
    // Given - a module that calls a function as it loads
    const text = "export const started = Date.now();\n";

    // When - its declarations are read
    const read = readDeclarations({ isInertRequired: true, text });

    // Then - it isn't whole inert declarations
    expect(read).toBeUndefined();
  });

  test.each([
    {
      description: "reads a declaration that runs code",
      names: ["KINDS"],
      text: "export const KINDS = new Set([1]);\n",
    },
    {
      description: "fails a `const` with two names",
      names: undefined,
      text: "export const a = 1, b = 2;\n",
    },
  ])("$description with no need for inert code", ({ names, text }) => {
    // When - its declarations are read
    const read = readDeclarations({ isInertRequired: false, text });

    // Then - only one whose every name is read passes
    expect(read?.chunks.map(({ name }) => name)).toStrictEqual(names);
  });

  test("reads the names a module imports and a declaration uses", () => {
    // Given - a module importing a renamed name and a type
    const text = [
      'import { type Count, helper as help } from "./helper.ts";',
      "",
      "export function run(): Count {",
      "  return help(this.helper, a?.b);",
      "}",
    ].join("\n");

    // When - its declarations are read
    const read = readDeclarations({ isInertRequired: true, text });

    // Then - each import is read, and a property's name isn't a use
    expect([...(read?.imports ?? [])]).toStrictEqual([
      ["help", { imported: "helper", specifier: "./helper.ts" }],
      ["Count", { imported: "Count", specifier: "./helper.ts" }],
    ]);

    expect(read?.chunks[0]?.uses).toStrictEqual([
      "function",
      "run",
      "Count",
      "return",
      "help",
      "this",
      "a",
    ]);
  });

  test("keys a declaration the same when its comments are wrapped", () => {
    // Given - a module after a comment at a line's end, and one wrapped
    const text = "const a = 1; // One.\n// Two, twice.\nconst b = 2;\n";
    const wrapped = "const a = 1; // One.\n// Two,\n// twice.\nconst b = 2;\n";

    // When - their declarations are read
    const [was, is] = [text, wrapped].map((version) =>
      readDeclarations({ isInertRequired: true, text: version })
    );

    // Then - the same two, each with its own comment
    expect(is?.chunks).toStrictEqual(was?.chunks);
    expect(was?.chunks[0]?.key).toContain("// One.");
    expect(was?.chunks[1]?.key).toContain("// Two, twice.");
  });

  test("keys a declaration the same with or without its export", () => {
    // Given - a helper, private and exported
    const [privately, exported] = ["const a = 1;", "export const a = 1;"].map(
      (text) => readDeclarations({ isInertRequired: true, text })?.chunks[0]
    );

    // Then - the two share a key, and only the second is exported
    expect(exported?.key).toBe(privately?.key);

    expect([privately?.isExported, exported?.isExported]).toStrictEqual([
      false,
      true,
    ]);
  });
});
