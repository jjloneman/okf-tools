import { describe, expect, test } from "vitest";
import { Pair, Scalar, YAMLMap } from "yaml";

import { isSameKey, readKeyIdentity } from "./core-schema.ts";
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
