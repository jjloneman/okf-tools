import { describe, expect, test } from "vitest";

import { NO_FIXES, ORDER } from "#test/format";
import { record } from "#test/records";

import { formatRecord } from "./format.ts";
import { REFUSAL_KINDS } from "./types.ts";

/** How a refusal's reason ends when it asks for a hand fix. */
const HAND_EDIT_HINT = "fix the record by hand";

describe("formatRecord refusals", () => {
  test.each([
    {
      description: "a record with no frontmatter",
      kind: REFUSAL_KINDS.noFrontmatter,
      reason: "no frontmatter block",
      text: "# Title\n",
    },
    {
      description: "frontmatter that never closes",
      kind: REFUSAL_KINDS.noFrontmatter,
      reason: "the frontmatter has no closing `---` line",
      text: "---\ntype: Decision\n",
    },
    {
      description: "frontmatter that isn't valid YAML",
      kind: REFUSAL_KINDS.invalidYaml,
      reason: expect.stringMatching(
        /^frontmatter isn't valid YAML: Flow sequence/u
      ) as string,
      text: record(["tags: [a", "type: x"]),
    },
  ])("refuses $description", ({ kind, reason, text }) => {
    // When - formatting it
    const formatted = formatRecord({ ...NO_FIXES, shouldSortTags: true, text });

    // Then - refused, with the reason
    expect(formatted).toStrictEqual({ isOk: false, kind, reason });
  });

  test.each([
    {
      description: "a lone carriage return",
      fixes: { shouldSortTags: true },
      frontmatter: ["title: a\rb", "tags: [b, a]"],
      reason: "the frontmatter holds a carriage return that doesn't end a line",
    },
    {
      description: "two keys that mean the same",
      fixes: { shouldSortTags: true },
      frontmatter: ["&k a: 1", "*k : 2", "tags: [b, a]"],
      reason: "the frontmatter has two keys that mean the same",
    },
    {
      description: "an anchor set twice",
      fixes: { shouldSortTags: true },
      frontmatter: ["title: &t A", "description: &t B", "tags: [b, a]"],
      reason: "the anchor `&t` is set a second time",
    },
    {
      description: "a flow mapping",
      fixes: { shouldSortTags: true },
      frontmatter: ["{ tags: [b, a] }"],
      reason: "the frontmatter isn't a block mapping",
    },
    {
      description: "a single value",
      fixes: { keyOrder: ORDER },
      frontmatter: ["just text"],
      reason: "the frontmatter isn't a block mapping",
    },
    {
      description: "tags that are an alias",
      fixes: { shouldSortTags: true },
      frontmatter: ["x: &t [b, a]", "tags: *t"],
      reason: "`tags` is an alias",
    },
    {
      description: "tags with an anchor",
      fixes: { shouldSortTags: true },
      frontmatter: ["tags: &t [b, a]"],
      reason: "`tags` has an anchor or a tag",
    },
    {
      description: "tags with a YAML tag",
      fixes: { shouldSortTags: true },
      frontmatter: ["tags: !!seq [b, a]"],
      reason: "`tags` has an anchor or a tag",
    },
    {
      description: "a tag with an anchor",
      fixes: { shouldSortTags: true },
      frontmatter: ["tags: [b, &x a]"],
      reason:
        "`tags` holds something other than single values on one line each",
    },
    {
      description: "a tag with a YAML tag",
      fixes: { shouldSortTags: true },
      frontmatter: ["tags: [b, !!str a]"],
      reason:
        "`tags` holds something other than single values on one line each",
    },
    {
      description: "an alias in the list",
      fixes: { shouldSortTags: true },
      frontmatter: ["x: &x a", "tags: [b, *x]"],
      reason:
        "`tags` holds something other than single values on one line each",
    },
    {
      description: "a nested list",
      fixes: { shouldSortTags: true },
      frontmatter: ["tags: [b, [a]]"],
      reason:
        "`tags` holds something other than single values on one line each",
    },
    {
      description: "a block scalar tag",
      fixes: { shouldSortTags: true },
      frontmatter: ["tags:", "  - b", "  - |", "    a"],
      reason:
        "`tags` holds something other than single values on one line each",
    },
    {
      description: "a quoted tag over two lines",
      fixes: { shouldSortTags: true },
      frontmatter: ["tags:", '  - "b', '    c"', "  - a"],
      reason:
        "`tags` holds something other than single values on one line each",
    },
    {
      description: "a comment after a tag",
      fixes: { shouldSortTags: true },
      frontmatter: ["tags:", "  - b # why", "  - a"],
      reason:
        "`tags` holds something other than single values on one line each",
    },
    {
      description: "a comment line between tags",
      fixes: { shouldSortTags: true },
      frontmatter: ["tags:", "  - b", "  # why", "  - a"],
      reason:
        "`tags` holds something other than single values on one line each",
    },
    {
      description: "a comment inside a wrapped flow list",
      fixes: { shouldSortTags: true },
      frontmatter: ["tags: [b, a, # why", "  ]"],
      reason: "a comment sits inside `tags`",
    },
    {
      description: "a comment before a wrapped flow list, to write as a block",
      fixes: { shouldBlockTags: true },
      frontmatter: ["tags: # why", "  [b, a]"],
      reason: "something other than `:` sits between `tags` and its list",
    },
    {
      description: "a quoted tags key, to write as a block",
      fixes: { shouldBlockTags: true },
      frontmatter: ['"tags": [b, a]'],
      reason: "the `tags` key is quoted",
    },
    {
      description: "a comment line between two keys, to order",
      fixes: { keyOrder: ORDER },
      frontmatter: ["title: A", "# why", "type: Decision"],
      reason: "a comment line sits between two top-level keys",
    },
    {
      description: "an anchored key, to order",
      fixes: { keyOrder: ORDER },
      frontmatter: ["title: A", "&k type: Decision"],
      reason:
        "a top-level key is indented, or isn't a plain key at the start of its line",
    },
    {
      description: "a key that isn't a single value, to order",
      fixes: { keyOrder: ORDER },
      frontmatter: ["title: A", "? [a]", ": b"],
      reason:
        "a top-level key is indented, or isn't a plain key at the start of its line",
    },
    {
      description: "a document end marker, which would end it early",
      fixes: { keyOrder: ORDER },
      frontmatter: ["title: A", "type: Decision", "..."],
      reason: "the formatted frontmatter wouldn't be valid YAML",
    },
    {
      description: "sources that are an alias",
      fixes: { shouldSortSources: true },
      frontmatter: ["x-base: &s", "  - id: b", "  - id: a", "sources: *s"],
      reason: "`sources` is an alias",
    },
    {
      description: "sources as a flow list",
      fixes: { shouldSortSources: true },
      frontmatter: ["sources: [{ id: b }, { id: a }]"],
      reason: "`sources` is a flow list",
    },
    {
      description: "sources with an anchor",
      fixes: { shouldSortSources: true },
      frontmatter: ["sources: &s", "  - id: b", "  - id: a"],
      reason: "`sources` has an anchor or a tag",
    },
    {
      description: "a source with no id",
      fixes: { shouldSortSources: true },
      frontmatter: ["sources:", "  - id: b", "  - resource: ../a.md"],
      reason: "a `sources` entry isn't a mapping, or has no `id`",
    },
    {
      description: "a source that isn't a mapping",
      fixes: { shouldSortSources: true },
      frontmatter: ["sources:", "  - id: b", "  - ../a.md"],
      reason: "a `sources` entry isn't a mapping, or has no `id`",
    },
    {
      description: "a source with a tag",
      fixes: { shouldSortSources: true },
      frontmatter: ["sources:", "  - id: b", "  - !!map", "    id: a"],
      reason: "a `sources` entry has a tag",
    },
    {
      description: "a source holding an anchor",
      fixes: { shouldSortSources: true },
      frontmatter: ["sources:", "  - id: b", "    title: &t B", "  - id: a"],
      reason: "a `sources` entry holds an anchor or an alias",
    },
    {
      description: "a source ending in a block scalar",
      fixes: { shouldSortSources: true },
      frontmatter: [
        "sources:",
        "  - id: b",
        "    title: |",
        "      B",
        "  - id: a",
      ],
      reason: "a `sources` entry ends in a line break",
    },
    {
      description: "a comment between two sources",
      fixes: { shouldSortSources: true },
      frontmatter: ["sources:", "  - id: b", "  # why", "  - id: a"],
      reason: "a comment sits among the `sources` entries",
    },
    {
      description: "a comment after a source's last value",
      fixes: { shouldSortSources: true },
      frontmatter: ["sources:", "  - id: b # why", "  - id: a"],
      reason: "a comment sits among the `sources` entries",
    },
    {
      description: "a comment after the last source's value",
      fixes: { shouldSortSources: true },
      frontmatter: ["sources:", "  - id: b", "  - id: a # why"],
      reason: "a comment sits among the `sources` entries",
    },
    {
      description: "an indented comment below the last source",
      fixes: { shouldSortSources: true },
      frontmatter: [
        "sources:",
        "  - id: b",
        "  - id: a",
        "",
        "    # why",
        "x: 1",
      ],
      reason: "a comment sits among the `sources` entries",
    },
    {
      description: "a comment above the first source",
      fixes: { shouldSortSources: true },
      frontmatter: ["sources:", "  # why", "  - id: b", "  - id: a"],
      reason: "a comment sits among the `sources` entries",
    },
    {
      description: "sources that start at different columns",
      fixes: { shouldSortSources: true },
      frontmatter: [
        "sources:",
        "  - id: b",
        "    n: 1",
        "  -   id: a",
        "      n: 2",
      ],
      reason: "the `sources` entries don't all start at the same column",
    },
  ])("refuses $description", ({ fixes, frontmatter, reason }) => {
    // When - formatting it
    const formatted = formatRecord({
      ...NO_FIXES,
      ...fixes,
      text: record(frontmatter),
    });

    // Then - refused as a layout to fix by hand
    expect(formatted).toStrictEqual({
      isOk: false,
      kind: REFUSAL_KINDS.unsupportedLayout,
      reason: `${reason}; ${HAND_EDIT_HINT}`,
    });
  });
});
