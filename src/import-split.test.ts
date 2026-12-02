import { describe, expect, test } from "vitest";

import { splitImports } from "./import-split.ts";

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
    expect({ bindings: split?.bindings, rest: split?.rest }).toStrictEqual(
      want
    );
  });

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

    // Then - each name has its module, and each module its first place
    expect(split?.modules).toStrictEqual(
      new Map([
        ["b=b", "./b.ts"],
        ["c=c", "./b.ts"],
        ["type A=A", "./a.ts"],
      ])
    );
    expect(split?.order).toStrictEqual(["./b.ts", "./setup.ts", "./a.ts"]);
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
