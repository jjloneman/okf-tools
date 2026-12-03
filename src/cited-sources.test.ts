import { describe, expect, test } from "vitest";

import { record } from "#test/repo";

import { readCheckedFile } from "./check-engine.ts";
import {
  nameSources,
  readCitedSources,
  writeSourceResource,
} from "./cited-sources.ts";
import { readParsed } from "./spec-readers.ts";

/** Read the cited sources of `kb/notes/a.md`, as `resource -> path`. */
function readPaths(lines: readonly string[]): string[] {
  const parsed = readParsed(
    readCheckedFile({
      bundleDir: "kb",
      doesExist: () => true,
      filePath: "kb/notes/a.md",
      text: record(["type: Decision", ...lines]),
    })
  );

  return (parsed === undefined ? [] : readCitedSources(parsed)).map(
    ({ path, resource }) => `${resource} -> ${path}`
  );
}

describe("nameSources", () => {
  test.each([
    { description: "one", expected: "its source a", names: ["a"] },
    { description: "two", expected: "its sources a and b", names: ["a", "b"] },
    {
      description: "three",
      expected: "its sources a, b, and c",
      names: ["a", "b", "c"],
    },
  ])("names $description", ({ expected, names }) => {
    // When/Then - the phrase
    expect(nameSources(names)).toBe(expected);
  });
});

describe("readCitedSources", () => {
  test("resolves each path from the record's folder or the bundle root", () => {
    // Given/When - a relative path, a root-relative one, and a folder
    const paths = readPaths([
      "sources:",
      "  - { id: a, resource: ../../src/a.ts }",
      "  - { id: b, resource: /b.md }",
      "  - { id: c, resource: ../../src/ }",
    ]);

    // Then - each from the repo root
    expect(paths).toStrictEqual([
      "../../src/a.ts -> src/a.ts",
      "/b.md -> kb/b.md",
      "../../src/ -> src",
    ]);
  });

  test("reads a bare mapping as one entry", () => {
    // When/Then - the one entry
    expect(readPaths(["sources: { resource: ../c.md }"])).toStrictEqual([
      "../c.md -> kb/c.md",
    ]);
  });

  test.each([
    { description: "a URL", resource: "https://example.com/a" },
    { description: "a network path", resource: "//example.com/a" },
    { description: "a fragment alone", resource: "'#intro'" },
    { description: "a scope descriptor", resource: "'the whole repo'" },
    { description: "a path that leaves the repo", resource: "../../../a.ts" },
    { description: "the repo root", resource: "../.." },
  ])("skips $description", ({ resource }) => {
    // When/Then - nothing
    expect(readPaths([`sources: [{ resource: ${resource} }]`])).toStrictEqual(
      []
    );
  });

  test("skips an entry with no resource", () => {
    // When/Then - nothing
    expect(readPaths(["sources: [{ id: a }, plain]"])).toStrictEqual([]);
  });
});

describe("writeSourceResource", () => {
  test.each([
    {
      description: "relative to the record's folder",
      expected: "../../src/lib/b.ts",
      resource: "../../src/a.ts",
      target: "src/lib/b.ts",
    },
    {
      description: "with the old one's fragment",
      expected: "../../src/b.ts#run",
      resource: "../../src/a.ts#run",
      target: "src/b.ts",
    },
    {
      description: "with the old one's query",
      expected: "b.md?plain",
      resource: "a.md?plain",
      target: "kb/notes/b.md",
    },
    {
      description: "from the bundle root, as the old one was",
      expected: "/refs/b.md",
      resource: "/a.md",
      target: "kb/refs/b.md",
    },
    {
      description: "relative, when a root-relative one left the bundle",
      expected: "../../src/b.ts",
      resource: "/a.md",
      target: "src/b.ts",
    },
  ])("writes a path $description", ({ expected, resource, target }) => {
    // Given - a record in kb/notes citing a path that moved
    const file = readCheckedFile({
      bundleDir: "kb",
      doesExist: () => true,
      filePath: "kb/notes/a.md",
      text: record(["type: Decision"]),
    });

    // When - writing the new path in its place
    const written = writeSourceResource({ file, path: target, resource });

    // Then - a resource that resolves to it
    expect(written).toBe(expected);
  });

  test.each([
    { description: "a space", target: "src/new file.ts" },
    { description: "a percent sign", target: "src/100%.ts" },
    { description: "a letter outside ASCII", target: "src/café.ts" },
    { description: "a segment that resolves away", target: "src/./b.ts" },
  ])("writes no path with $description", ({ target }) => {
    // Given - a record in kb/notes
    const file = readCheckedFile({
      bundleDir: "kb",
      doesExist: () => true,
      filePath: "kb/notes/a.md",
      text: record(["type: Decision"]),
    });

    // When - writing a path no plain resource can name as it is
    const written = writeSourceResource({
      file,
      path: target,
      resource: "../../src/a.ts",
    });

    // Then - none
    expect(written).toBeUndefined();
  });
});
