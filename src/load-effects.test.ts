import { describe, expect, test } from "vitest";

import { readLayoutTokens } from "./code-layout.ts";
import { isInert } from "./load-effects.ts";

/**
 * Say whether a declaration's text runs no code as it loads, read from its
 * tokens as `module-chunks.ts` passes them.
 *
 * @param text - The declaration, from its keyword.
 */
function isInertText(text: string): boolean {
  const tokens = (readLayoutTokens(text) ?? []).filter(
    (token) => token !== "\n" && !token.startsWith("MultiLineComment")
  );
  const keyword = String(tokens[0]).slice(String(tokens[0]).indexOf(" ") + 1);

  return isInert({ keyword, tokens });
}

describe("isInert", () => {
  test.each([
    { description: "a function", text: "function run() { start(); }" },
    { description: "a type", text: "type A = ReturnType<typeof f>;" },
    { description: "an interface", text: "interface A { run(): void; }" },
    { description: "a constant", text: "const a = 1;" },
    {
      description: "a constant with a generic type",
      text: 'const a: Record<B, string> = { c: "c" };',
    },
    { description: "a `let` with no value", text: "let a: number;" },
    { description: "an arrow", text: "const run = () => start();" },
    {
      description: "an arrow with a block body",
      text: "const run = () => { start(); };",
    },
    {
      description: "an arrow with no `;` after it",
      text: "const run = () => start()",
    },
    {
      description: "an arrow with an expression body in an object",
      text: "const a = { run: () => start(), b: 1 };",
    },
    {
      description: "an async arrow",
      text: "const run = async (a: number) => start(a);",
    },
    {
      description: "a generic arrow",
      text: "const run = <T,>(a: T): T => start(a);",
    },
    {
      description: "an arrow with a return type",
      text: "const run = (a: number): number => start(a);",
    },
    {
      description: "a function expression",
      text: "const run = function () { return start(); };",
    },
    {
      description: "a method in an object",
      text: "const a = { run(b: number) { return start(b); } };",
    },
    {
      description: "a method with a return type",
      text: "const a = { run(): number { return start(); } };",
    },
    {
      description: "a getter in an object",
      text: "const a = { get b() { return start(); } };",
    },
    {
      description: "a generic arrow with two type parameters",
      text: "const run = <T, U>(a: T, b: U): T => start(a, b);",
    },
    {
      description:
        "an unclosed function body, which readDeclarations refuses first",
      text: "const a = function () { run();",
    },
    {
      description: "a generator method",
      text: "const a = { *run() { yield start(); } };",
    },
    {
      description: "an async generator method",
      text: "class A { async *run() { yield start(); } }",
    },
    {
      description: "a generic arrow with nested type parameters",
      text: "const a = <T extends Map<string, number>>(b: T) => start(b);",
    },
    {
      description: "a class with a method and a field",
      text: "class A { b = 1; run() { return start(); } }",
    },
    {
      description: "a class with a method's return type",
      text: "class A { static run(): number { return start(); } }",
    },
    {
      description: "an enum of constants",
      text: "enum A { B = 1, C = 2 }",
    },
    {
      description: "an untagged template",
      text: "const a = `b ${c} d`;",
    },
    {
      description: "a `typeof` before brackets",
      text: "const a = typeof (b);",
    },
    {
      description: "a regular expression",
      text: "const a = /b(c)/u;",
    },
  ])("passes $description", ({ text }) => {
    // Given - a declaration that runs nothing as it loads
    // When - judging it
    const isQuiet = isInertText(text);

    // Then - it's inert
    expect(isQuiet).toBe(true);
  });

  test.each([
    { description: "a call", text: "const a = start();" },
    { description: "an optional call", text: "const a = b?.();" },
    { description: "a call's result called", text: "const a = b()();" },
    { description: "a generic call", text: "const a = b<number>(1);" },
    { description: "a non-null call", text: "const a = b!(1);" },
    { description: "a `new`", text: "const a = new Map();" },
    { description: "an `await`", text: "const a = await b;" },
    { description: "a tagged template", text: "const a = tag`b`;" },
    {
      description: "a tagged template with a substitution",
      text: "const a = tag`b ${c} d`;",
    },
    { description: "two names", text: "let a, b;" },
    { description: "two names with values", text: "const a = 1, b = 2;" },
    { description: "a second name last", text: "let a = 1, b" },
    { description: "two names with no value", text: "let a, b" },
    {
      description: "two names, one destructured",
      text: "let a, { b } = c;",
    },
    {
      description: "a second name destructured",
      text: "const a = 1, { b } = c;",
    },
    {
      description: "a second name destructured from an array",
      text: "const a = 1, [b] = c;",
    },
    {
      description: "a class field's call, read conservatively",
      text: "class A { b = start(); }",
    },
    {
      description: "a call in an object's value",
      text: "const a = { b: start() };",
    },
    {
      description: "a call after an arrow in an object",
      text: "const a = { run: () => 1, b: start() };",
    },
    {
      description: "a call in a ternary after a call-like name",
      text: "const a = b ? c(d) : e;",
    },
    {
      description: "a call whose result is read",
      text: "const a = b(c).d;",
    },
    {
      description: "a call in a ternary with no `;` after it",
      text: "const a = b ? c(d) : e",
    },
    { description: "an unclosed call", text: "const a = b(" },
    {
      description: "a function expression called where it stands",
      text: "const a = function () { run(); }();",
    },
    {
      description: "a function expression tagged where it stands",
      text: "const a = function () { run(); }`x`;",
    },
    {
      description: "a decorator",
      text: "class A { @observable count = 0; }",
    },
    {
      description: "a call before a ternary's bare-parameter arrow",
      text: "const a = flag ? run() : (v) => v;",
    },
    {
      description: "a call before a ternary's arrow with no brackets",
      text: "const a = flag ? run() : v => v;",
    },
    {
      description: "a call after `*` before an arrow with a block",
      text: "const a = flag ? 2 * run() : () => {};",
    },
    {
      description: "a call after a comparison's `>`",
      text: "const a = b > (c)(d);",
    },
    {
      description: "a call after a shift's `>>`",
      text: "const a = b >> c(d);",
    },
    {
      description: "a call in a class's `extends`",
      text: "class A extends mix(B) {}",
    },
    {
      description: "a class's static block",
      text: "class A { static { start(); } }",
    },
    {
      description: "a call in a computed key",
      text: "class A { [start()]() {} }",
    },
    { description: "a call in an enum", text: "enum A { B = start() }" },
    {
      description: "a function expression called at once",
      text: "const a = (function () { return 1; })();",
    },
    {
      description: "an unclosed function expression",
      text: "const a = function",
    },
  ])("fails $description", ({ text }) => {
    // Given - a declaration that runs code as it loads
    // When - judging it
    const isQuiet = isInertText(text);

    // Then - it isn't inert
    expect(isQuiet).toBe(false);
  });
});
