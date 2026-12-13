import { describe, expect, test } from "vitest";

import { findBuildProblem, findUnreadableTag } from "./build-problems.ts";
import { parseFrontmatter } from "./shared.ts";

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
