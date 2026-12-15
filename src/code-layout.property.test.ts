/*
 * A property test of `isLayoutOnlyChange` against TypeScript's own parser:
 * insert whitespace, or a line break and what opens a comment's next line,
 * anywhere in a module, inside strings, templates, regexes and comments too,
 * and whenever the change reads as layout only, the module must transpile to
 * the same code.
 *
 * - Comments are left out of the transpiled code, since their text is the
 *   one thing the comparison reads apart from what the code does.
 *
 * - The seed is fixed so CI is deterministic; a failure prints its seed and
 *   path, which `RUN_OPTIONS` takes to replay it.
 */

import fc from "fast-check";
import ts from "typescript";
import { describe, expect, test } from "vitest";

import { isLayoutOnlyChange } from "./code-layout.ts";

/** The modules whitespace is inserted into, each a few lines of code. */
const MODULES: readonly string[] = [
  [
    "function run(a: string | undefined, n: number): number {",
    "  const total = a!.length;",
    '  const ratio = total! / n + "/ x y"; // "',
    "  if (!/a b/u.test(a ?? '')) {",
    "    return",
    "      total;",
    "  }",
    "  return ratio;",
    "}",
  ].join("\n"),
  [
    "/**",
    " * Say hello.",
    " */",
    "export const hello = (name: string): string =>",
    "  `Hello, ${name}!\\n\\n${[1, 2].map((n) => n * 2).join(' ')}`;",
    "let a = 1",
    "let b = a",
    "(a + b).toString()",
    "a /* one\n two */ ++b",
  ].join("\n"),
  [
    "class Box<T> {",
    "  #value: T;",
    "  constructor(value: T) { this.#value = value; }",
    "  get value(): T { return this.#value; }",
    "}",
    "const box = new Box<number>(1)",
    "const half = box.value / 2 / 1;",
    "throw new Error(`${half}`)",
  ].join("\n"),
  [
    "// Count the",
    "// jobs left.",
    "let left = 2 // two jobs",
    "// and no more",
    "const read = () => {",
    "  return /* the jobs left */ left",
    "}",
    "left /* take one */ --",
    "// then read",
    "read()",
  ].join("\n"),
];

/** The whitespace inserted, and the line breaks that wrap a comment. */
const INSERTS: readonly string[] = [
  " ",
  "  ",
  "\t",
  "\n",
  "\n\n",
  "\r\n",
  "\n * ",
  "\n// ",
];

/** The seed and run count; put a failure's seed and path here to replay. */
const RUN_OPTIONS = { numRuns: 500, seed: 311 };

/** Transpile a module to JavaScript with its comments left out. */
function transpile(text: string): string {
  return ts.transpileModule(text, {
    compilerOptions: {
      removeComments: true,
      target: ts.ScriptTarget.ESNext,
    },
    reportDiagnostics: false,
  }).outputText;
}

describe("isLayoutOnlyChange", () => {
  test("never calls a change layout when it transpiles differently", () => {
    // Given - a module with whitespace and wraps inserted at random places
    const edits = fc.record({
      inserts: fc.array(
        fc.record({
          at: fc.nat(),
          text: fc.constantFrom(...INSERTS),
        }),
        { maxLength: 6, minLength: 1 }
      ),
      module: fc.constantFrom(...MODULES),
    });

    fc.assert(
      fc.property(edits, ({ inserts, module }) => {
        let changed = module;

        for (const { at, text } of inserts) {
          const index = at % (changed.length + 1);

          changed = changed.slice(0, index) + text + changed.slice(index);
        }

        // When - comparing the two
        const isLayoutOnly = isLayoutOnlyChange({
          after: changed,
          before: module,
        });

        // Then - a change read as layout transpiles to the same code
        const want = transpile(module);

        expect(isLayoutOnly ? transpile(changed) : want).toBe(want);
      }),
      RUN_OPTIONS
    );
  });
});
