import { describe, expect, test } from "vitest";

import { isLayoutOnlyChange, readLayoutTokens } from "./code-layout.ts";

describe("isLayoutOnlyChange", () => {
  test.each([
    {
      after: "run(a);\n",
      before: "run(a);\n",
      description: "the same text",
    },
    {
      after: "function run() {\n  return a;\n}\n",
      before: "function run() {\n    return a;\n}\n",
      description: "a reindented body",
    },
    {
      after: "const a = 1;\n\nconst b = 2;\n",
      before: "const a = 1;\nconst b = 2;\n",
      description: "a blank line added",
    },
    {
      after: "const a = 1;\nconst b = 2;\n",
      before: "const a = 1;   \nconst b = 2;\t\n",
      description: "trailing whitespace removed",
    },
    {
      after: "run( a,b );",
      before: "run(a, b);\n\n",
      description: "spaces between tokens, and line breaks at the end",
    },
    {
      after: "/**\n * Run it.\n */\nrun();\n",
      before: "  /**\n   * Run it.\n   */\nrun();\n",
      description: "a reindented doc comment",
    },
    {
      after: "run(); // run it\n",
      before: "run();  //  run it  \n",
      description: "spaces in a line comment",
    },
  ])("says yes for $description", ({ after, before }) => {
    // Given - two versions that differ only in layout

    // When - comparing them
    const isLayoutOnly = isLayoutOnlyChange({ after, before });

    // Then - the change is layout only
    expect(isLayoutOnly).toBe(true);
  });

  test.each([
    {
      after: "run(\n  a,\n  b\n);\n",
      before: "run(a, b);\n",
      description: "a call rewrapped",
    },
    {
      after: "function f() {\n  return\n  a;\n}\n",
      before: "function f() {\n  return a;\n}\n",
      description: "a line break after return",
    },
    {
      after: "function f() {\n  return\n  {};\n}\n",
      before: "function f() {\n  return {};\n}\n",
      description: "a line break before a brace after return",
    },
    {
      after: "a\n(b)\n",
      before: "a(b)\n",
      description: "a line break before a call's parenthesis",
    },
    {
      after: "function f() {\n  return /* a\n b */ x;\n}\n",
      before: "function f() {\n  return /* a b */ x;\n}\n",
      description: "a block comment that now holds a line break",
    },
    {
      after: 'const a = "a  b";\n',
      before: 'const a = "a b";\n',
      description: "spaces in a string",
    },
    {
      after: "const a = `a\n\nb`;\n",
      before: "const a = `a\nb`;\n",
      description: "a blank line in a template literal",
    },
    {
      after: "const a = `${b}\n\n${c}`;\n",
      before: "const a = `${b}\n${c}`;\n",
      description: "a blank line between a template's substitutions",
    },
    {
      after: "const a = /a  b/u;\n",
      before: "const a = /a b/u;\n",
      description: "spaces in a regex",
    },
    {
      after: "run(); // run them\n",
      before: "run(); // run it\n",
      description: "a reworded comment",
    },
    {
      after: "run(a);\n",
      before: "run(b);\n",
      description: "changed code",
    },
  ])("says no for $description", ({ after, before }) => {
    // Given - two versions that differ in more than layout

    // When - comparing them
    const isLayoutOnly = isLayoutOnlyChange({ after, before });

    // Then - the change counts
    expect(isLayoutOnly).toBe(false);
  });

  test.each([
    {
      after: 'const a = "a  b;\n',
      before: 'const a = "a b;\n',
      description: "an unclosed string",
    },
    {
      after: 'r = total! / n + "/  x  y"; // "\n',
      before: 'r = total! / n + "/ x y"; // "\n',
      description: "a division after a non-null assertion",
    },
    {
      after: 'r = run()! / n + "/  x  y"; // "\n',
      before: 'r = run()! / n + "/ x y"; // "\n',
      description: "a division after a call's non-null assertion",
    },
    {
      after: 'r = total!! / n + "/  x  y"; // "\n',
      before: 'r = total!! / n + "/ x y"; // "\n',
      description: "a division after two non-null assertions",
    },
    {
      after: 'r = t as N<1> / n + "/  x  y"; // "\n',
      before: 'r = t as N<1> / n + "/ x y"; // "\n',
      description: "a division after a generic type",
    },
    {
      after: 'r = t satisfies {} / n + "/  x  y"; // "\n',
      before: 'r = t satisfies {} / n + "/ x y"; // "\n',
      description: "a division after a type literal",
    },
    {
      after: 'r = t as A<B<1>> / n + "/  x  y"; // "\n',
      before: 'r = t as A<B<1>> / n + "/ x y"; // "\n',
      description: "a division after a nested generic type",
    },
    {
      after: 'r = o.in! / n + "/  x  y"; // "\n',
      before: 'r = o.in! / n + "/ x y"; // "\n',
      description: "a division after a keyword property's non-null assertion",
    },
  ])("says no for $description it can't read", ({ after, before }) => {
    // Given - two versions whose tokens can't be trusted

    // When - comparing them
    const isLayoutOnly = isLayoutOnlyChange({ after, before });

    // Then - they're compared exactly, so the change counts
    expect(isLayoutOnly).toBe(false);
  });
});

describe("readLayoutTokens", () => {
  test("reads each token, with one line break between lines", () => {
    // Given - two statements, a blank line between them
    const text = "a;\n\n  b;\n";

    // When - reading its tokens
    const tokens = readLayoutTokens(text);

    // Then - whitespace is gone and the line break stays, once
    expect(tokens).toStrictEqual([
      "IdentifierName a",
      "Punctuator ;",
      "\n",
      "IdentifierName b",
      "Punctuator ;",
    ]);
  });

  test.each([
    {
      description: "a not after a parenthesis",
      text: "if (!/a  b/u.test(s)) run();\n",
    },
    {
      description: "a not after return",
      text: "function f(s) {\n  return !/a  b/u.test(s);\n}\n",
    },
    {
      description: "a not after typeof",
      text: "const t = typeof !/a  b/u.test(s);\n",
    },
    {
      description: "two nots",
      text: "const t = !!/a  b/u.test(s);\n",
    },
    {
      description: "nothing, at the start",
      text: "/a  b/u.test(s);\n",
    },
    {
      description: "a keyword",
      text: "function f() {\n  return /a  b/u;\n}\n",
    },
  ])("reads a regex after $description", ({ text }) => {
    // Given - a regex where no TypeScript division can be

    // When - reading its tokens
    const tokens = readLayoutTokens(text);

    // Then - the regex is read, not compared exactly
    expect(tokens).toContain("RegularExpressionLiteral /a  b/u");
  });
});
