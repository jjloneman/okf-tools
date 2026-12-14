import { describe, expect, test } from "vitest";

import { NO_FIXES, ORDER } from "#test/format";
import { record } from "#test/records";

import { checkFormatted, formatRecord } from "./format.ts";
import { parseFrontmatter } from "./shared.ts";

describe("formatRecord", () => {
  test.each([
    {
      after: ["tags: [a, b, 'b']"],
      before: ["tags: [b, a, 'b']"],
      description: "a tag given twice, keeping both in their order",
      fixes: { shouldSortTags: true },
    },
    {
      after: ["type: Decision", "tags: [a, b, c]"],
      before: ["type: Decision", "tags: [c, a, b]"],
      description: "a flow list, sorting it in place",
      fixes: { shouldSortTags: true },
    },
    {
      after: ["tags:", "  - a", '  - "b"', "  - 'c'", "type: Decision"],
      before: ["tags:", "  - 'c'", "  - a", '  - "b"', "type: Decision"],
      description: "a block list of quoted tags, keeping their quotes",
      fixes: { shouldSortTags: true },
    },
    {
      after: ["tags:", "  [", "    a,", "    b,", "  ]"],
      before: ["tags:", "  [", "    b,", "    a,", "  ]"],
      description: "a flow list Prettier wrapped, sorting it in place",
      fixes: { shouldSortTags: true },
    },
    {
      after: ["type: Decision", "tags:", "  - c", "  - a", "status: draft"],
      before: ["type: Decision", "tags: [c, a]", "status: draft"],
      description: "a flow list to write as a block list, in its order",
      fixes: { shouldBlockTags: true },
    },
    {
      after: ["tags: # why", "  - a", "  - b", "title: A"],
      before: ["tags: [b, a] # why", "title: A"],
      description: "a flow list with a comment, moving it to the tags line",
      fixes: { shouldBlockTags: true, shouldSortTags: true },
    },
    {
      after: ["tags:", "  - a", "  - b"],
      before: ["tags:", "  [", "    b,", "    a", "  ]"],
      description: "a flow list Prettier wrapped, written as a block list",
      fixes: { shouldBlockTags: true, shouldSortTags: true },
    },
    {
      after: ["tags:", "  - b", "  - a"],
      before: ["tags:", "  - b", "  - a"],
      description: "a block list, which needs no rewriting",
      fixes: { shouldBlockTags: true },
    },
    {
      after: ['"tags": [a, b]'],
      before: ['"tags": [b, a]'],
      description: "a quoted key, when only sorting",
      fixes: { shouldSortTags: true },
    },
    {
      after: ["tags: a", "type: Decision"],
      before: ["tags: a", "type: Decision"],
      description: "a single tag, which has no order",
      fixes: { shouldBlockTags: true, shouldSortTags: true },
    },
    {
      after: ["tags: []"],
      before: ["tags: []"],
      description: "an empty list",
      fixes: { shouldBlockTags: true, shouldSortTags: true },
    },
    {
      after: ["type: Decision"],
      before: ["type: Decision"],
      description: "no tags",
      fixes: { shouldBlockTags: true, shouldSortTags: true },
    },
    {
      after: [
        "type: Decision",
        "title: A",
        "tags: [a]",
        "status: draft",
        "x-acme-owner: data-team",
        "generated: { by: a/1, at: 2026-01-01T00:00:00Z }",
        "verified:",
        "  - by: human:a",
        "    at: 2026-01-02T00:00:00Z",
      ],
      before: [
        "status: draft",
        "tags: [a]",
        "x-acme-owner: data-team",
        "title: A",
        "generated: { by: a/1, at: 2026-01-01T00:00:00Z }",
        "verified:",
        "  - by: human:a",
        "    at: 2026-01-02T00:00:00Z",
        "type: Decision",
      ],
      description: "keys out of order, the unlisted keys after, as they were",
      fixes: { keyOrder: ORDER },
    },
    {
      after: ["type: Decision", "title: A", "2024: notes"],
      before: ["title: A", "2024: notes", "type: Decision"],
      description: "a key that looks like a number, in its place",
      fixes: { keyOrder: ORDER },
    },
    {
      after: [
        "# A comment before every key",
        "type: Decision",
        "description: >-",
        "  Folded",
        "  # not a comment, but text",
        "",
        "title: A # why",
      ],
      before: [
        "# A comment before every key",
        "description: >-",
        "  Folded",
        "  # not a comment, but text",
        "",
        "title: A # why",
        "type: Decision",
      ],
      description: "a block scalar, a blank line and comments, moved whole",
      fixes: { keyOrder: ["type"] },
    },
    {
      after: ["type: Decision", "title: A", "tags:", "  - a", "  - b"],
      before: ["title: A", "tags: [b, a]", "type: Decision"],
      description: "every fix at once",
      fixes: {
        keyOrder: ["type"],
        shouldBlockTags: true,
        shouldSortTags: true,
      },
    },
    {
      after: [
        "sources:",
        "  - id: a",
        "    # the main one",
        "    resource: ../a.md",
        "  - id: b",
        "    title: B",
        "type: Decision",
      ],
      before: [
        "sources:",
        "  - id: b",
        "    title: B",
        "  - id: a",
        "    # the main one",
        "    resource: ../a.md",
        "type: Decision",
      ],
      description: "sources by id, each entry moved whole, comments included",
      fixes: { shouldSortSources: true },
    },
    {
      after: [
        "sources:",
        "  - { id: a }",
        "  - id: b",
        "    n: 1",
        "  - id: b",
      ],
      before: [
        "sources:",
        "  - id: b",
        "    n: 1",
        "  - { id: a }",
        "  - id: b",
      ],
      description: "sources with an id given twice, keeping both in order",
      fixes: { shouldSortSources: true },
    },
    {
      after: ["sources: # why", "  - id: a", "  - id: b", "# next", "title: A"],
      before: [
        "sources: # why",
        "  - id: b",
        "  - id: a",
        "# next",
        "title: A",
      ],
      description: "sources with comments on their key line and after them",
      fixes: { shouldSortSources: true },
    },
    {
      after: ["sources: []", "title: A"],
      before: ["sources: []", "title: A"],
      description: "an empty sources list, leaving it",
      fixes: { shouldSortSources: true },
    },
    {
      after: ["sources: ../a.md"],
      before: ["sources: ../a.md"],
      description: "a single-value sources, leaving it",
      fixes: { shouldSortSources: true },
    },
    {
      after: ["title: A"],
      before: ["title: A"],
      description: "no sources, leaving the record",
      fixes: { shouldSortSources: true },
    },
  ])("formats $description", ({ after, before, fixes }) => {
    // When - formatting the record
    const formatted = formatRecord({
      ...NO_FIXES,
      ...fixes,
      text: record(before),
    });

    // Then - the frontmatter as expected, the body untouched
    expect(formatted).toStrictEqual({ isOk: true, text: record(after) });
  });

  test("keeps CRLF line breaks and a byte order mark", () => {
    // Given - a Windows record, with a flow list out of order
    const text = "﻿---\r\ntitle: A\r\ntags: [b, a]\r\ntype: x\r\n---\r\n";

    // When - every fix
    const formatted = formatRecord({
      keyOrder: ORDER,
      shouldBlockTags: true,
      shouldSortSources: true,
      shouldSortTags: true,
      text,
    });

    // Then - CRLF on every new line, the mark kept
    expect(formatted).toStrictEqual({
      isOk: true,
      text: "﻿---\r\ntype: x\r\ntitle: A\r\ntags:\r\n  - a\r\n  - b\r\n---\r\n",
    });
  });
});

describe("checkFormatted", () => {
  test.each([
    {
      description: "a value that changed",
      edited: "title: B\ntype: x\n",
      expected: "the formatted frontmatter would be read as something else",
      keyOrder: undefined,
    },
    {
      description: "keys left out of order",
      edited: "title: A\ntype: x\n",
      expected: "the keys couldn't be put in order",
      keyOrder: ["type"],
    },
    {
      description: "an alias used too many times to expand",
      edited: `a: &a [x]\nb: [${Array.from({ length: 101 }, () => "*a").join(", ")}]\n`,
      expected: "the frontmatter uses an alias too many times to compare",
      keyOrder: undefined,
    },
    {
      description: "the same meaning, in order",
      edited: "type: x\ntitle: A\n",
      expected: undefined,
      keyOrder: ["type"],
    },
  ])(
    "says when the result means $description",
    ({ edited, expected, keyOrder }) => {
      // Given - the original frontmatter
      const doc = parseFrontmatter("title: A\ntype: x\n");

      // When - checking an edit of it
      const problem = checkFormatted({
        doc,
        edited,
        keyOrder,
        shouldSortSources: false,
        shouldSortTags: false,
      });

      // Then - the problem, if any
      expect(problem).toBe(expected);
    }
  );
});
