import { describe, expect, test } from "vitest";
import { Pair, Scalar, YAMLMap } from "yaml";

import {
  findBuildProblem,
  findUnreadableTag,
  isSameKey,
  readKeyIdentity,
} from "./core-schema.ts";
import { parseFrontmatter } from "./shared.ts";

/** Parse a two-key mapping and return its keys, as parsed. */
function readKeys(text: string): [unknown, unknown] {
  const { items } = parseFrontmatter(text).contents as YAMLMap;

  return [items[0]?.key, items[1]?.key];
}

describe("isSameKey", () => {
  test.each([
    { description: "null and ~", text: "null: a\n~: b" },
    { description: "an empty key and ~", text: ": a\n~: b" },
    { description: "true and True", text: "true: a\nTrue: b" },
    { description: "FALSE and false", text: "FALSE: a\nfalse: b" },
    { description: "1 and 0x1", text: "1: a\n0x1: b" },
    { description: "15 and 0o17", text: "15: a\n0o17: b" },
    { description: "+12 and 12", text: "+12: a\n12: b" },
    { description: "1.0 and 1e0", text: "1.0: a\n1e0: b" },
    { description: ".nan and .NaN", text: ".nan: a\n.NaN: b" },
    { description: ".inf and +.Inf", text: ".inf: a\n+.Inf: b" },
    { description: "1e999 and .inf", text: "1e999: a\n.inf: b" },
    { description: "-.inf and -1e999", text: "-.inf: a\n-1e999: b" },
    { description: "a and 'a'", text: "a: 1\n'a': 2" },
    { description: '"1" and !!str 1', text: '"1": a\n!!str 1: b' },
    { description: "1 and !!int 1", text: "1: a\n!!int 1: b" },
    { description: "! a and a", text: "! a: 1\na: 2" },
    { description: "[a] and [a]", text: "? [a]\n: 1\n? [a]\n: 2" },
    { description: "[~] and [null]", text: "? [~]\n: 1\n? [null]\n: 2" },
    {
      description: "{a: 1, b: 2} and {b: 2, a: 1}",
      text: "? {a: 1, b: 2}\n: 1\n? {b: 2, a: 1}\n: 2",
    },
    { description: "[a] and !!seq [a]", text: "? [a]\n: 1\n? !!seq [a]\n: 2" },
    { description: "{a} and {a: ~}", text: "? {a}\n: 1\n? {a: ~}\n: 2" },
    {
      description: "[&x a, *x] and [a, *x]",
      text: "? [&x a, *x]\n: 1\n? [a, *x]\n: 2",
    },
  ])("reads $description as one key", ({ text }) => {
    // Given - two spellings of one key under the core schema
    const [key, other] = readKeys(text);

    // When/Then - they're the same key
    expect(isSameKey({ key, other })).toBe(true);
  });

  test.each([
    { description: "1 and '1'", text: "1: a\n'1': b" },
    { description: "1 and 1.0", text: "1: a\n1.0: b" },
    { description: "true and 'true'", text: "true: a\n'true': b" },
    { description: "yes and Yes", text: "yes: a\nYes: b" },
    { description: "null and 'null'", text: "null: a\n'null': b" },
    { description: ".inf and -.inf", text: ".inf: a\n-.inf: b" },
    { description: "!!int abc and abc", text: "!!int abc: a\nabc: b" },
    { description: "a and !foo a", text: "a: 1\n!foo a: 2" },
    { description: "[1] and ['1']", text: "? [1]\n: 1\n? ['1']\n: 2" },
    { description: "[a, b] and [b, a]", text: "? [a, b]\n: 1\n? [b, a]\n: 2" },
    { description: "[a] and {a: ~}", text: "? [a]\n: 1\n? {a: ~}\n: 2" },
    { description: "[a] and !foo [a]", text: "? [a]\n: 1\n? !foo [a]\n: 2" },
  ])("reads $description as two keys", ({ text }) => {
    // Given - two keys that differ in tag or value
    const [key, other] = readKeys(text);

    // When/Then - they're different keys
    expect(isSameKey({ key, other })).toBe(false);
  });

  test("reads one collection key as itself", () => {
    // Given - a flow-sequence key
    const [key] = readKeys("? [a]\n: 1");

    // When/Then - it's the same key as itself
    expect(isSameKey({ key, other: key })).toBe(true);
  });

  test("reads a pair with no value as null", () => {
    // Given - a mapping key built with no value, beside one parsed with ~
    const key = new YAMLMap();
    const [, other] = readKeys("x: 1\n? {a: ~}\n: 2");

    key.items.push(new Pair(new Scalar("a")));

    // When/Then - they're the same key
    expect(isSameKey({ key, other })).toBe(true);
  });
});

describe("parseFrontmatter", () => {
  test.each([
    { description: "~ beside null", text: "null: a\n~: b\n" },
    { description: "True beside true", text: "true: a\nTrue: b\n" },
    { description: "0x1 beside 1", text: "1: a\n0x1: b\n" },
  ])("reports $description as a repeated key", ({ text }) => {
    // Given/When - frontmatter with one key spelled twice
    const doc = parseFrontmatter(text);

    // Then - the parser reports the second as a duplicate
    expect(doc.errors.map(({ code }) => code)).toEqual(["DUPLICATE_KEY"]);
  });

  test.each([
    { description: '"1" beside 1', text: '1: a\n"1": b\n' },
    { description: "1.0 beside 1", text: "1: a\n1.0: b\n" },
  ])("reads $description as two keys", ({ text }) => {
    // Given/When - frontmatter whose keys differ under the core schema
    const doc = parseFrontmatter(text);

    // Then - nothing is reported
    expect(doc.errors).toEqual([]);
  });

  test.each(["!!binary aGk=", "!!timestamp 2026-01-01", "!!int 12"])(
    "reads %j as its text",
    (text) => {
      // Given/When - a tagged value
      const value = parseFrontmatter(`x: ${text}\n`).get("x");

      // Then - it stays the text after the tag
      expect(value).toBe(text.replace(/^\S+ /u, ""));
    }
  );
});

describe("readKeyIdentity", () => {
  test("reads a tag outside the core schema with the text as written", () => {
    // Given - a scalar with a local tag
    const key = new Scalar("a");

    key.tag = "!foo";

    // When/Then - its identity keeps the tag and the text
    expect(readKeyIdentity(key)).toBe("!foo\u0000a");
  });

  test("reads a quoted value as text", () => {
    // Given - a double-quoted scalar
    const key = new Scalar("0x1");

    key.type = Scalar.QUOTE_DOUBLE;

    // When/Then - it's a string, not an integer
    expect(readKeyIdentity(key)).toBe("tag:yaml.org,2002:str\u00000x1");
  });

  test("reads !!float text no float reads as written", () => {
    // Given - a float tag on text that isn't a number
    const key = new Scalar("abc");

    key.tag = "tag:yaml.org,2002:float";

    // When/Then - the text stays as written
    expect(readKeyIdentity(key)).toBe("tag:yaml.org,2002:float\u0000abc");
  });
});

describe("findBuildProblem", () => {
  test.each([
    {
      description: "a local tag",
      expected: {
        index: 3,
        reason: "the tag `!foo` isn't in YAML 1.2's core schema",
      },
      text: "x: !foo bar",
    },
    {
      description: "an integer tag on text",
      expected: { index: 3, reason: "the tag `!!int` can't read `abc`" },
      text: "x: !!int abc",
    },
    {
      description: "a YAML 1.1 tag",
      expected: {
        index: 3,
        reason: "the tag `!!binary` isn't in YAML 1.2's core schema",
      },
      text: "x: !!binary aGk=",
    },
    {
      description: "a bool tag on yes",
      expected: { index: 13, reason: "the tag `!!bool` can't read `yes`" },
      text: "x: [!!int 1, !!bool yes]",
    },
    {
      description: "a null tag on text",
      expected: { index: 3, reason: "the tag `!!null` can't read `a`" },
      text: "x: !!null a",
    },
    {
      description: "a float tag on text",
      expected: { index: 3, reason: "the tag `!!float` can't read `abc`" },
      text: "x: !!float abc",
    },
    {
      description: "a string tag on a mapping",
      expected: { index: 3, reason: "the tag `!!str` can't be on a mapping" },
      text: "x: !!str\n  a: 1",
    },
    {
      description: "a mapping tag on a list",
      expected: { index: 3, reason: "the tag `!!map` can't be on a list" },
      text: "x: !!map [a]",
    },
    {
      description: "a list tag on a single value",
      expected: { index: 3, reason: "the tag `!!seq` can't read `a`" },
      text: "x: !!seq a",
    },
    {
      description: "a local tag on a block mapping whose key is tagged",
      expected: {
        index: 3,
        reason: "the tag `!foo` isn't in YAML 1.2's core schema",
      },
      text: "x: !foo\n  !!str a: 1",
    },
    {
      description: "a bad tag after a good one inside a key",
      expected: { index: 9, reason: "the tag `!!int` can't read `a`" },
      text: "? !!seq [!!int a]\n: b",
    },
    {
      description: "a tag on the whole document",
      expected: {
        index: 4,
        reason: "the tag `!foo` isn't in YAML 1.2's core schema",
      },
      text: "--- !foo\na: 1",
    },
    {
      description: "!! renamed by a directive",
      expected: {
        index: 32,
        reason: "the tag `tag:example.com:str` isn't in YAML 1.2's core schema",
      },
      text: "%TAG !! tag:example.com:\n---\nx: !!str a",
    },
  ])("reports $description", ({ expected, text }) => {
    // Given/When - frontmatter with a tag the core schema can't read
    const problem = findBuildProblem({ doc: parseFrontmatter(text), text });

    // Then - it's placed at the tag's `!`
    expect(problem).toEqual({ ...expected, isDuplicateKey: false });

    // And - the edits refuse it with the same reason
    expect(findUnreadableTag(parseFrontmatter(text))).toBe(expected.reason);
  });

  test.each([
    "x: !!int 12",
    "x: !!int 0x1F",
    "x: !!float 1",
    "x: !!float .NaN",
    "x: !!bool True",
    "x: !!null",
    "x: !!null ~",
    "x: !!str 1",
    "x: ! a",
    "x: ! [a]",
    "x: !!seq [a]",
    "x: !!map {a: 1}",
    "x: 1",
    "x: !<tag:yaml.org,2002:int> 12",
    "%TAG !y! tag:yaml.org,2002:\n---\nx: !y!str a",
    "--- !!map\na: 1",
    "a: &k x\n*k : 2\nb: [1, 2]",
  ])("passes %j", (text) => {
    // Given/When - frontmatter whose tags the core schema reads
    const problem = findBuildProblem({ doc: parseFrontmatter(text), text });

    // Then - nothing is reported
    expect(problem).toBeUndefined();
    expect(findUnreadableTag(parseFrontmatter(text))).toBeUndefined();
  });

  test.each([
    {
      description: "a bad tag below a tag on the whole document",
      expected: { index: 18, isDuplicateKey: false },
      text: "--- !!map\na: 1\nb: !foo 1",
    },
    {
      description: "an alias key repeating another",
      expected: { index: 8, isDuplicateKey: true },
      text: "&a x: 1\n*a : 2",
    },
    {
      description: "a key given twice before a list tag on a value",
      expected: { index: 26, isDuplicateKey: true },
      text: "a: {x: !!seq y}\nb: {d: 1, d: 2}",
    },
    {
      description: "a list tag on a key before a key given twice",
      expected: { index: 0, isDuplicateKey: false },
      text: "!!seq a: 1\nb: 2\nb: 3",
    },
    {
      description: "a text tag on a list before a key given twice",
      expected: { index: 7, isDuplicateKey: false },
      text: "a: {x: !!str [y]}\nb: {d: 1, d: 2}",
    },
    {
      description: "a key given twice before a value's bad tag above it",
      expected: { index: 15, isDuplicateKey: true },
      text: "a: !foo x\nb: 1\nb: 2",
    },
    {
      description: "a top-level value's bad tag before a nested key twice",
      expected: { index: 20, isDuplicateKey: false },
      text: "a:\n  k: 1\n  k: 2\nb: !foo x",
    },
    {
      description: "a key's bad tag before an earlier value's",
      expected: { index: 10, isDuplicateKey: false },
      text: "k: !foo x\n!bar j: 2",
    },
    {
      description: "a shallow key twice before a deep bad tag",
      expected: { index: 24, isDuplicateKey: true },
      text: "a: [[!foo x]]\nb: {k: 1, k: 2}",
    },
    {
      description: "a bad tag in a list",
      expected: { index: 7, isDuplicateKey: false },
      text: "a: [1, !foo x]",
    },
  ])("reports $description first, as PyYAML builds", ({ expected, text }) => {
    // Given/When - frontmatter whose problems PyYAML meets in build order
    const problem = findBuildProblem({ doc: parseFrontmatter(text), text });

    // Then - the first one it would meet
    expect(problem).toMatchObject(expected);
  });
});
