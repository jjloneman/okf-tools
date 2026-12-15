import { describe, expect, test } from "vitest";

import {
  GROWTH_FACTOR,
  LINEAR_TIME_OPTIONS,
  MAX_GROWTH_RATIO,
  measureGrowth,
  RUN_LENGTH,
} from "#test/timing";

import { haveSameCode, splitImports } from "./import-split.ts";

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
      want: { bindings: [], rest: 'import "\u0001";\nrun();\n' },
    },
    {
      description: "a re-export",
      text: 'export { a } from "./a.ts";\nexport * from "./b.ts";\n',
      want: {
        bindings: [],
        rest: 'export { a } from "\u0001";\nexport * from "\u0001";\n',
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
      want: { bindings: [], rest: 'import a = require("\u0001");\n' },
    },
    {
      description: "a defer-phase import",
      text: 'import defer * as a from "./a.ts";\nrun(a);\n',
      want: {
        bindings: [],
        rest: 'import defer * as a from "\u0001";\nrun(a);\n',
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
        rest: 'import { a /* b */ } from "\u0001";\nrun(a);\n',
      },
    },
    {
      description: "an import with a comment before its names",
      text: 'import /* a */ a from "./a.ts";\nrun(a);\n',
      want: {
        bindings: [],
        rest: 'import /* a */ a from "\u0001";\nrun(a);\n',
      },
    },
    {
      description: "a quoted name with no local name",
      text: 'import { "a-b" } from "./a.ts";\nrun();\n',
      want: {
        bindings: [],
        rest: 'import { "a-b" } from "\u0001";\nrun();\n',
      },
    },
    {
      description: "an import of no names",
      text: 'import {} from "./a.ts";\nrun();\n',
      want: { bindings: [], rest: 'import {} from "\u0001";\nrun();\n' },
    },
    {
      description: "a named import with Unicode whitespace around `from`",
      text: 'import { a }\u00A0from\u00A0"./a.ts";\nrun(a);\n',
      want: { bindings: ["a=a"], rest: "\u0000run(a);\n" },
    },
    {
      description: "an import whose last word only ends in `from`",
      text: 'import xfrom "./a.ts";\nrun();\n',
      want: { bindings: [], rest: 'import xfrom "\u0001";\nrun();\n' },
    },
    {
      description: "an import with a comment after `from`",
      text: 'import { a } from /* c */ "./a.ts";\nrun(a);\n',
      want: {
        bindings: [],
        rest: 'import { a } from /* c */ "\u0001";\nrun(a);\n',
      },
    },
  ])("takes out $description, or keeps it", ({ text, want }) => {
    // Given - a module's text

    // When - splitting out its named imports
    const split = splitImports(text);

    // Then - only named imports it can read are gone, and their names listed
    expect({ bindings: split?.bindings, rest: split?.rest }).toStrictEqual(
      want
    );
  });

  test.each([
    {
      description: "inside its names",
      textWith: (length: number) =>
        `import { a,${"\t ".repeat(length / 2)}b } from "./a.ts";\n`,
      want: ["a=a", "b=b"],
    },
    {
      description: "inside a comment after `from`",
      textWith: (length: number) =>
        `import { a } from /*${" ".repeat(length)}*/ "./a.ts";\n`,
      want: [],
    },
  ])(
    "splits an import with a long run of whitespace $description in linear time",
    LINEAR_TIME_OPTIONS,
    ({ textWith, want }) => {
      // Given - #352's probe, a module whose import holds a long run

      // When - splitting out its named imports, timed at two sizes
      const split = splitImports(textWith(RUN_LENGTH));
      const growth = measureGrowth({
        call: (length) => splitImports(textWith(length)),
        size: RUN_LENGTH / GROWTH_FACTOR,
      });

      // Then - the names it can read, and the time grew with the input
      expect(split?.bindings).toStrictEqual(want);

      expect(growth).toBeLessThan(MAX_GROWTH_RATIO);
    }
  );

  test("lists each name's module, and every module in the order it runs", () => {
    // Given - named imports around a side-effect import, one module twice
    const text = [
      'import { b } from "./b.ts";',
      'import "./setup.ts";',
      'import type { A } from "./a.ts";',
      'import { c } from "./b.ts";',
      "run(b, c);",
      "",
    ].join("\n");

    // When - splitting out its named imports
    const split = splitImports(text);

    // Then - each name has its module, and each module that runs its place
    expect(split?.bindings).toStrictEqual(["b=b", "c=c", "type A=A"]);
    expect(split?.sources).toStrictEqual(["./b.ts", "./b.ts", "./a.ts"]);
    expect(split?.order).toStrictEqual(["./b.ts", "./setup.ts"]);
    expect(split?.isStaticOnly).toBe(true);
  });

  test.each([
    {
      description: "a type-only re-export",
      text: 'export type { A } from "./a.ts";\n',
    },
    {
      description: "a type-only import-equals",
      text: 'import type A = require("./a.ts");\n',
    },
    {
      description: "a type-only import with a comment in its names",
      text: 'import type { A /* a */ } from "./a.ts";\nlet a: A;\n',
    },
  ])("keeps $description's module in the order", ({ text }) => {
    // Given - a type-only line whose module stays in the rest

    // When - splitting out its named imports
    const split = splitImports(text);

    // Then - its module is still compared, so a change to it counts
    expect(split?.order).toStrictEqual(["./a.ts"]);
  });

  test.each([
    {
      description: "a dynamic import",
      text: 'const a = await import("./a.ts");\n',
    },
    { description: "import.meta", text: "const url = import.meta.url;\n" },
  ])("says a module with $description isn't static only", ({ text }) => {
    // Given - a module that reads something only where it runs

    // When - splitting out its named imports
    const split = splitImports(text);

    // Then - it's marked, so a move of it counts
    expect(split?.isStaticOnly).toBe(false);
  });

  test("lists a phase import's module in the order", () => {
    // Given - a defer-phase import before a named one
    const text =
      'import defer * as a from "./a.ts";\nimport { b } from "./b.ts";\n';

    // When - splitting out its named imports
    const split = splitImports(text);

    // Then - both modules run, in order
    expect(split?.order).toStrictEqual(["./a.ts", "./b.ts"]);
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

describe("haveSameCode", () => {
  test.each([
    {
      after: 'import { type A, b } from "./a.ts";\n\nrun(b);\n',
      before:
        'import type { A } from "./a.ts";\nimport { b } from "./a.ts";\nrun(b);\n',
      description:
        "an import type merged into a value import, and a blank line",
      want: true,
    },
    {
      after: 'import { a } from "./a.ts";\nfunction run() {\n  return a;\n}\n',
      before:
        'import { a } from "./a.ts";\nfunction run() {\n    return a;\n}\n',
      description: "a reindented body",
      want: true,
    },
    {
      after: 'import { a } from "./a.ts";\nrun(b);\n',
      before: 'import { a } from "./a.ts";\nrun(a);\n',
      description: "changed code",
      want: false,
    },
    {
      after: 'import { a } from "./a.ts";\n/a  b/u.test(a);\n',
      before: 'import { a } from "./a.ts";\n/a b/u.test(a);\n',
      description: "a regex after the imports, changed",
      want: false,
    },
    {
      after: 'import { a } from "./a.ts";\n\n/a b/u.test( a );\n',
      before: 'import { a } from "./a.ts";\n/a b/u.test(a);\n',
      description: "a regex after the imports, reformatted",
      want: true,
    },
    {
      after: 'import { a } from "./a.ts";\n\n// Run it,\n// once.\nrun(a);\n',
      before: 'import { a } from "./a.ts";\n\n// Run it, once.\nrun(a);\n',
      description: "a comment after the imports, wrapped",
      want: true,
    },
    {
      after: 'import { a as b } from "./a.ts";\nrun(b);\n',
      before: 'import { b } from "./a.ts";\nrun(b);\n',
      description: "a name bound to another import",
      want: false,
    },
  ])("says $want for $description", ({ after, before, want }) => {
    // Given - two versions of a module, split
    const was = splitImports(before);
    const is = splitImports(after);

    // When - comparing their code
    const isSame =
      was !== undefined &&
      is !== undefined &&
      haveSameCode({ after: is, before: was });

    // Then - only layout and where imports come from may differ
    expect(isSame).toBe(want);
  });
});
