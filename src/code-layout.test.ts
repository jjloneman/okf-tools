import { describe, expect, test } from "vitest";

import {
  GROWTH_FACTOR,
  LINEAR_TIME_OPTIONS,
  MAX_GROWTH_RATIO,
  measureGrowth,
  RUN_LENGTH,
} from "#test/timing";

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

describe("isLayoutOnlyChange on a wrapped comment", () => {
  test.each([
    {
      after: "/**\n * Run the job,\n * then stop.\n */\nrun();\n",
      before: "/** Run the job, then stop. */\nrun();\n",
      description: "a doc comment wrapped from one line",
    },
    {
      after: "/**\n * Run the job, then\n * stop.\n */\nrun();\n",
      before: "/**\n * Run the job,\n * then stop.\n */\nrun();\n",
      description: "a doc comment wrapped at another word",
    },
    {
      after:
        "/*\r\n * Run the job,\r\n *\r\n * then stop.\r\n */\r\nrun();\r\n",
      before: "/* Run the job, then stop. */\nrun();\n",
      description: "a block comment with a blank line and CRLF breaks",
    },
    {
      after: "/* Run the job,\n   then stop. */\nrun();\n",
      before: "/* Run the job, then stop. */\nrun();\n",
      description: "a block comment wrapped with no `*`",
    },
    {
      after: "/**\n * Run:\n * - a\n * - b\n */\nrun();\n",
      before: "/** Run: - a - b */\nrun();\n",
      description: "a list's lines joined",
    },
    {
      after: "// Run the job,\n// then\n//\n// stop.\nrun();\n",
      before: "// Run the job, then stop.\nrun();\n",
      description: "a line comment wrapped",
    },
    {
      after: "run();\n\n// Run the job,\n\n// then stop.\n",
      before: "run();\n\n// Run the job, then stop.\n",
      description: "a line comment wrapped at the end, around a blank line",
    },
    {
      after: "/* Jobs. */\n// Run the job,\n// then stop.\nrun();\n",
      before: "/* Jobs. */\n// Run the job, then stop.\nrun();\n",
      description: "a line comment wrapped after a block comment",
    },
    {
      after:
        "/**\n * A job.\n *\n * @example\n * ```ts\n * run(a)\n * ```\n */\nrun();\n",
      before: "/** A job. @example `run(a)` */\nrun();\n",
      description: "an example moved into a code block",
    },
    {
      after: "/**\n * @example\n * ```ts\n * run(a)\n * ```\n */\nrun();\n",
      before: "/** @example `run(a)` */\nrun();\n",
      description: "an example alone moved into a code block",
    },
    {
      after: "/**\n * ```a``` b\n * c d\n */\nrun();\n",
      before: "/**\n * ```a``` b c\n * d\n */\nrun();\n",
      description: "a comment with a code span in three backticks wrapped",
    },
    {
      after: "/**\n * ````md\n * ```\n * ````\n * a b\n * c\n */\nrun();\n",
      before: "/**\n * ````md\n * ```\n * ````\n * a\n * b c\n */\nrun();\n",
      description: "a comment wrapped after a longer fence's code block",
    },
    {
      after: "  /*\n   * eslint-disable a\n   */\nrun();\n",
      before: "/*\n * eslint-disable  a\n */\nrun();\n",
      description: "a directive's comment reindented",
    },
  ])("says yes for $description", ({ after, before }) => {
    // Given - two versions, one with a comment wrapped onto more lines

    // When - comparing them, either one first
    const isLayoutOnly = isLayoutOnlyChange({ after, before });
    const isLayoutOnlyBack = isLayoutOnlyChange({
      after: before,
      before: after,
    });

    // Then - the change is layout only
    expect(isLayoutOnly).toBe(true);
    expect(isLayoutOnlyBack).toBe(true);
  });

  test.each([
    {
      after: "/**\n * Run a job,\n * then stop.\n */\nrun();\n",
      before: "/** Run the job, then stop. */\nrun();\n",
      description: "a word changed as a doc comment wraps",
    },
    {
      after: "// Run a job,\n// then stop.\nrun();\n",
      before: "// Run the job, then stop.\nrun();\n",
      description: "a word changed as a line comment wraps",
    },
    {
      after: "/*\n * Run it.\n */\nrun();\n",
      before: "/** Run it. */\nrun();\n",
      description: "a doc comment made a plain one",
    },
    {
      after: "/* Run it. */\nrun();\n",
      before: "// Run it.\nrun();\n",
      description: "a line comment made a block one",
    },
    {
      after: "/*\n Flags:\n a\n b\n*/\nrun();\n",
      before: "/*\n Flags:\n * a\n * b\n*/\nrun();\n",
      description: "a star that opens some lines alone taken out",
    },
    {
      after: "run();\n// Run the job.\n",
      before: "run(); // Run the job.\n",
      description: "a comment moved off its code's line",
    },
    {
      after: "run(); // Run the job,\n// then stop.\nstop();\n",
      before: "run(); // Run the job, then stop.\nstop();\n",
      description: "a comment after code continued on the next line",
    },
    {
      after: "run(); /* Now. */ // Run the job,\n// then stop.\nstop();\n",
      before: "run(); /* Now. */ // Run the job, then stop.\nstop();\n",
      description: "one after code and a block comment continued below",
    },
    {
      after: "// ```ts\n// // off\n// run();\n// ```\nrun();\n",
      before: "// ```ts\n// // off run();\n// ```\nrun();\n",
      description: "a line break in a code block in line comments",
    },
    {
      after:
        "/**\n * - ```ts\n *   // off\n *   run();\n *   ```\n */\nrun();\n",
      before: "/**\n * - ```ts\n *   // off run();\n *   ```\n */\nrun();\n",
      description: "a line break in a list item's code block",
    },
    {
      after: "function f() {\n  return /*\n * a b\n */ x;\n}\n",
      before: "function f() {\n  return /* a b */ x;\n}\n",
      description: "a comment wrapped between return and its value",
    },
    {
      after: "/**\n * ```ts\n * // off\n * run();\n * ```\n */\nrun();\n",
      before: "/**\n * ```ts\n * // off run();\n * ```\n */\nrun();\n",
      description: "a line break in a comment's code block",
    },
    {
      after:
        "/**\n * ````md\n * ```ts\n * // off\n * run();\n * ```\n * ````\n */\nrun();\n",
      before:
        "/**\n * ````md\n * ```ts\n * // off run();\n * ```\n * ````\n */\nrun();\n",
      description: "a line break in a code block inside a longer fence's",
    },
    {
      after:
        "/**\n * ```\n * ````md\n * // off\n * run();\n * ```\n */\nrun();\n",
      before: "/**\n * ```\n * ````md\n * // off run();\n * ```\n */\nrun();\n",
      description: "a line break after a fence a language keeps from closing",
    },
    {
      after:
        "/**\n * @example\n * ```ts\n * // off\n * run()\n * ```\n */\nrun();\n",
      before: "/** @example `// off run()` */\nrun();\n",
      description: "an example moved into a code block of two lines",
    },
    {
      after: "/**\n * @example\n * ```sh\n * run a\n * ```\n */\nrun();\n",
      before: "/** @example `run a` */\nrun();\n",
      description: "an example moved into a code block of another language",
    },
  ])("says no for $description", ({ after, before }) => {
    // Given - two versions that differ in more than how a comment wraps

    // When - comparing them, either one first
    const isLayoutOnly = isLayoutOnlyChange({ after, before });
    const isLayoutOnlyBack = isLayoutOnlyChange({
      after: before,
      before: after,
    });

    // Then - the change counts
    expect(isLayoutOnly).toBe(false);
    expect(isLayoutOnlyBack).toBe(false);
  });

  test.each([
    {
      after: "/*\n * eslint-disable no-var\n */\n",
      before: "/* eslint-disable no-var */\n",
      description: "an ESLint directive, which ESLint misses after a `*`",
    },
    {
      after: "/*\n * global a\n */\n",
      before: "/* global a */\n",
      description: "an ESLint global",
    },
    {
      after: "/* why\n   @ts-ignore */\n",
      before: "/* why @ts-ignore */\n",
      description: "a TypeScript directive that now starts its line",
    },
    {
      after: "/* why\u2028@ts-ignore */\n",
      before: "/* why @ts-ignore */\n",
      description: "a TypeScript directive after a line separator",
    },
    {
      after: "// why\n// @ts-ignore\n",
      before: "// why @ts-ignore\n",
      description: "a TypeScript directive on a line comment of its own",
    },
    {
      after: "// eslint-disable-next-line a -- it\n// must\n",
      before: "// eslint-disable-next-line a -- it must\n",
      description: "a directive moved up a line by its reason",
    },
    {
      after: "/// <reference\n/// types='a' />\n",
      before: "/// <reference types='a' />\n",
      description: "a triple-slash reference",
    },
    {
      after: "/**\n * @jsx\n * h\n */\n",
      before: "/** @jsx h */\n",
      description: "a JSX pragma in a doc comment",
    },
    {
      after: "/**\n * @vitest-environment\n * jsdom\n */\n",
      before: "/** @vitest-environment jsdom */\n",
      description: "a test runner's environment",
    },
    {
      after: "// v8\n// ignore next\n",
      before: "// v8 ignore next\n",
      description: "a directive split across line comments",
    },
    {
      after: "// why\n// $FlowFixMe\n",
      before: "// why $FlowFixMe\n",
      description: "a Flow suppression",
    },
    {
      after: "// noinspection A\n// b\n",
      before: "// noinspection A b\n",
      description: "an editor's suppression",
    },
    {
      after: "// #region a\n// b\n",
      before: "// #region a b\n",
      description: "a region",
    },
    {
      after: "// v8 ignore next\n// 3\n",
      before: "// v8 ignore next 3\n",
      description: "a coverage directive",
    },
    {
      after: "// cSpell:words a\n// b\n",
      before: "// cSpell:words a b\n",
      description: "a spelling directive",
    },
    {
      after: '/*\n * webpackChunkName: "a"\n */\n',
      before: '/* webpackChunkName: "a" */\n',
      description: "a bundler's directive",
    },
  ])("says no for a wrap of $description", ({ after, before }) => {
    // Given - a comment a tool may read as a directive, wrapped

    // When - comparing the two, before the same code
    const isLayoutOnly = isLayoutOnlyChange({
      after: `${after}run();\n`,
      before: `${before}run();\n`,
    });

    // Then - the wrap counts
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

  test.each([
    {
      description: "line comments",
      textWith: (length: number) => "// a\n".repeat(length / 5),
    },
    {
      description: "a block comment's lines",
      textWith: (length: number) =>
        `/*\n${" * a\n".repeat(length / 5)} */\nrun();\n`,
    },
    {
      description: "examples whose code block never closes",
      textWith: (length: number) =>
        `/**\n${" * @example\n * ```ts\n".repeat(length / 20)} */\n`,
    },
    {
      description: "a directive's dashes",
      textWith: (length: number) => `// ${"a-".repeat(length / 2)}\n`,
    },
  ])(
    "reads a long run of $description in linear time",
    LINEAR_TIME_OPTIONS,
    ({ textWith }) => {
      // Given - a module that holds a long run

      // When - reading its tokens, timed at two sizes
      const growth = measureGrowth({
        call: (length) => readLayoutTokens(textWith(length)),
        size: RUN_LENGTH / GROWTH_FACTOR,
      });

      // Then - the time grew with the input
      expect(growth).toBeLessThan(MAX_GROWTH_RATIO);
    }
  );
});
