import { describe, expect, test } from "vitest";

import { concept } from "#test/repo";
import { findHits, findLines } from "#test/spec-rules";

describe("W106 source-resource", () => {
  test.each([
    {
      description: "an entry with a resource",
      expected: [],
      lines: ["sources:", "  - resource: https://a.example"],
    },
    {
      description: "an entry with no resource",
      expected: ["kb/a.md:4"],
      lines: ["sources:", "  - id: x", "    title: X"],
    },
    {
      description: "an entry with an empty resource",
      expected: ["kb/a.md:4"],
      lines: ["sources:", "  - resource: ''", "    id: x"],
    },
    {
      description: "a bare mapping with a resource",
      expected: [],
      lines: ["sources: { id: x, resource: https://a.example }"],
    },
    {
      description: "sources as text, one entry",
      expected: ["kb/a.md:3"],
      lines: ["sources: just text"],
    },
    {
      description: "a list of text, an entry each",
      expected: ["kb/a.md:3", "kb/a.md:3"],
      lines: ["sources: [one, two]"],
    },
    {
      description: "an empty list",
      expected: [],
      lines: ["sources: []"],
    },
    {
      description: "an entry followed to its anchor",
      expected: [],
      lines: ["x-source: &s { resource: https://a.example }", "sources: [*s]"],
    },
  ])("checks $description", ({ expected, lines }) => {
    // Given - a concept with those sources
    const files = { "kb/a.md": concept(lines) };

    // When/Then - the lines reported
    expect(findLines({ code: "W106", files })).toStrictEqual(expected);
  });

  test("checks nothing in a file that isn't a concept", () => {
    // Given - frontmatter with no type
    const files = { "kb/a.md": "---\nsources: [one]\n---\n# A\n" };

    // When/Then - nothing reported
    expect(findLines({ code: "W106", files })).toStrictEqual([]);
  });

  test("names the entry and why it matters", () => {
    // Given - the second entry has no resource
    const files = {
      "kb/a.md": concept([
        "sources:",
        "  - resource: https://a.example",
        "  - id: x",
      ]),
    };

    // When/Then - the message
    expect(findHits({ code: "W106", files })).toStrictEqual([
      {
        line: 5,
        message: "sources[1] needs a resource; consumers ignore it (§5.1)",
        path: "kb/a.md",
      },
    ]);
  });
});

describe("W107 source-id-unique", () => {
  test.each([
    {
      description: "two different ids",
      expected: [],
      lines: [
        "sources:",
        "  - { id: x, resource: https://a.example }",
        "  - { id: y, resource: https://b.example }",
      ],
    },
    {
      description: "an id given twice",
      expected: ["kb/a.md:5"],
      lines: [
        "sources:",
        "  - { id: x, resource: https://a.example }",
        "  - { id: x, resource: https://b.example }",
      ],
    },
    {
      description: "an id given three times",
      expected: ["kb/a.md:5", "kb/a.md:6"],
      lines: [
        "sources:",
        "  - { id: x, resource: https://a.example }",
        "  - { id: x, resource: https://b.example }",
        "  - { id: x, resource: https://c.example }",
      ],
    },
    {
      description: "a repeat on an entry consumers ignore",
      expected: [],
      lines: [
        "sources:",
        "  - { id: x }",
        "  - { id: x, resource: https://b.example }",
      ],
    },
    {
      description: "entries without ids",
      expected: [],
      lines: [
        "sources:",
        "  - resource: https://a.example",
        "  - resource: https://b.example",
      ],
    },
  ])("checks $description", ({ expected, lines }) => {
    // Given - a concept with those sources
    const files = { "kb/a.md": concept(lines) };

    // When/Then - the lines reported
    expect(findLines({ code: "W107", files })).toStrictEqual(expected);
  });

  test("names the entry and its id", () => {
    // Given - the second entry repeats the first's id
    const files = {
      "kb/a.md": concept([
        "sources:",
        "  - { id: x, resource: https://a.example }",
        "  - { id: x, resource: https://b.example }",
      ]),
    };

    // When/Then - the message
    expect(findHits({ code: "W107", files })).toStrictEqual([
      {
        line: 5,
        message: 'sources[1].id "x" is not unique (§5.1)',
        path: "kb/a.md",
      },
    ]);
  });
});

describe("W109 usage-window", () => {
  test.each([
    {
      description: "a usage_count with no usage_window",
      expected: ["kb/a.md:5"],
      lines: [
        "sources:",
        "  - resource: https://a.example",
        "    usage_count: 5",
      ],
    },
    {
      description: "a usage_count with the shared usage_window",
      expected: [],
      lines: [
        "usage_window: { from: 2026-06-01, to: 2026-06-30 }",
        "sources:",
        "  - resource: https://a.example",
        "    usage_count: 5",
      ],
    },
    {
      description: "a usage_count with its own usage_window",
      expected: [],
      lines: [
        "sources:",
        "  - resource: https://a.example",
        "    usage_count: 5",
        "    usage_window: { from: 2026-06-01, to: 2026-06-30 }",
      ],
    },
    {
      description: "a usage_count on an entry consumers ignore",
      expected: [],
      lines: ["sources:", "  - usage_count: 5"],
    },
    {
      description: "an empty usage_count",
      expected: [],
      lines: [
        "sources:",
        "  - resource: https://a.example",
        "    usage_count:",
      ],
    },
  ])("checks $description", ({ expected, lines }) => {
    // Given - a concept with those sources
    const files = { "kb/a.md": concept(lines) };

    // When/Then - the lines reported
    expect(findLines({ code: "W109", files })).toStrictEqual(expected);
  });

  test("names the entry", () => {
    // Given - a usage_count with no period
    const files = {
      "kb/a.md": concept([
        "sources:",
        "  - resource: https://a.example",
        "    usage_count: 5",
      ]),
    };

    // When/Then - the message
    expect(findHits({ code: "W109", files })).toStrictEqual([
      {
        line: 5,
        message:
          "sources[0].usage_count needs a usage_window that gives its period (§5.1)",
        path: "kb/a.md",
      },
    ]);
  });
});

describe("W101 timestamp-format on sources", () => {
  test.each([
    {
      description: "a last_modified date",
      expected: [],
      lines: [
        "sources:",
        "  - resource: https://a.example",
        "    last_modified: 2026-05-30",
      ],
    },
    {
      description: "a last_modified in words",
      expected: ["kb/a.md:5"],
      lines: [
        "sources:",
        "  - resource: https://a.example",
        "    last_modified: yesterday",
      ],
    },
    {
      description: "a last_modified on an entry consumers ignore",
      expected: [],
      lines: ["sources:", "  - last_modified: yesterday"],
    },
    {
      description: "a shared usage_window of dates",
      expected: [],
      lines: ["usage_window: { from: 2026-06-01, to: 2026-06-30 }"],
    },
    {
      description: "a shared usage_window as text",
      expected: ["kb/a.md:3"],
      lines: ["usage_window: june"],
    },
    {
      description: "a shared usage_window with no to",
      expected: ["kb/a.md:3"],
      lines: ["usage_window: { from: 2026-06-01 }"],
    },
    {
      description: "a shared usage_window with a from in words",
      expected: ["kb/a.md:4"],
      lines: ["usage_window:", "  from: soon", "  to: 2026-06-30"],
    },
    {
      description: "an entry's usage_window with a to in words",
      expected: ["kb/a.md:6"],
      lines: [
        "sources:",
        "  - resource: https://a.example",
        "    usage_window:",
        "      { from: 2026-06-01, to: later }",
      ],
    },
    {
      description: "a usage_window on an entry consumers ignore",
      expected: [],
      lines: ["sources:", "  - usage_window: june"],
    },
  ])("checks $description", ({ expected, lines }) => {
    // Given - a concept with those fields
    const files = { "kb/a.md": concept(lines) };

    // When/Then - the lines reported
    expect(findLines({ code: "W101", files })).toStrictEqual(expected);
  });

  test("names each field", () => {
    // Given - a bad last_modified, a bad window, and a bad window time
    const files = {
      "kb/a.md": concept([
        "usage_window: june",
        "sources:",
        "  - resource: https://a.example",
        "    last_modified: yesterday",
        "    usage_window: { from: soon, to: 2026-06-30 }",
      ]),
    };

    // When/Then - the messages
    expect(findHits({ code: "W101", files })).toStrictEqual([
      {
        line: 3,
        message: "usage_window is a { from, to } mapping of timestamps (§5.1)",
        path: "kb/a.md",
      },
      {
        line: 6,
        message:
          'sources[0].last_modified is an RFC 3339 date-time with an offset, such as 2026-06-30T14:00:00Z, or a date such as 2026-06-30 (§5); found "yesterday"',
        path: "kb/a.md",
      },
      {
        line: 7,
        message:
          'sources[0].usage_window.from is an RFC 3339 date-time with an offset, such as 2026-06-30T14:00:00Z, or a date such as 2026-06-30 (§5); found "soon"',
        path: "kb/a.md",
      },
    ]);
  });
});

describe("W103 actor-format on sources", () => {
  test.each([
    {
      description: "an author in an actor form",
      expected: [],
      lines: [
        "sources:",
        "  - resource: https://a.example",
        '    author: "team:docs"',
      ],
    },
    {
      description: "an author in neither form",
      expected: ["kb/a.md:5"],
      lines: ["sources:", "  - resource: https://a.example", "    author: bob"],
    },
    {
      description: "an author on an entry consumers ignore",
      expected: [],
      lines: ["sources:", "  - author: bob"],
    },
  ])("checks $description", ({ expected, lines }) => {
    // Given - a concept with that source
    const files = { "kb/a.md": concept(lines) };

    // When/Then - the lines reported
    expect(findLines({ code: "W103", files })).toStrictEqual(expected);
  });

  test("names the entry's author", () => {
    // Given - an author in neither form
    const files = {
      "kb/a.md": concept([
        "sources:",
        "  - resource: https://a.example",
        "    author: bob",
      ]),
    };

    // When/Then - the message
    expect(findHits({ code: "W103", files })).toStrictEqual([
      {
        line: 5,
        message:
          'sources[0].author is an actor: <producer>/<version> or <scheme>:<id>, such as human:<id> (§7); found "bob"',
        path: "kb/a.md",
      },
    ]);
  });
});

describe("W108 footnote-source on an entry consumers ignore", () => {
  test.each([
    {
      description: "an id on an entry with a resource",
      expected: [],
      source: "  - { id: x, resource: https://a.example }",
    },
    {
      description: "an id on an entry with no resource",
      expected: ["kb/a.md:11"],
      source: "  - { id: x, title: X }",
    },
  ])("checks $description", ({ expected, source }) => {
    // Given - a body citing the source
    const files = {
      "kb/a.md": `${concept(["sources:", source])}\nClaim.[^x]\n`,
    };

    // When/Then - the lines reported
    expect(findLines({ code: "W108", files })).toStrictEqual(expected);
  });
});
