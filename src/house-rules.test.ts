import { describe, expect, test } from "vitest";

import { findLines, ISSUES, tagged } from "#test/house-rules";
import { concept, record } from "#test/repo";

import type { HouseRules } from "./house-rules-config.ts";

import { buildCheckReport } from "./check-engine.ts";
import { readCheckedFile } from "./check-file.ts";
import { buildHouseRules } from "./house-rules.ts";

/** A lister for a bundle that holds no index. */
const NO_INDEX = (): undefined => undefined;

describe("buildHouseRules", () => {
  test("runs nothing when no rule is turned on", () => {
    // When/Then - no rules
    expect(
      buildHouseRules({ findIndex: NO_INDEX, rules: {}, signers: [] })
    ).toStrictEqual([]);
  });

  test("names each rule turned on, at its level, in code order", () => {
    // When - turning two on
    const rules = buildHouseRules({
      findIndex: NO_INDEX,
      rules: {
        "tags-count": { level: "error", max: 10, min: 5 },
        "tags-required": "warn",
      },
      signers: [],
    });

    // Then - their codes, names and severities
    expect(
      rules.map(({ code, name, severity }) => ({ code, name, severity }))
    ).toStrictEqual([
      { code: "H001", name: "tags-required", severity: "warning" },
      { code: "H006", name: "tags-count", severity: "error" },
    ]);
  });
});

describe("H001 tags-required", () => {
  test.each([
    { description: "a record with tags", expected: [], text: tagged(["a"]) },
    {
      description: "a record with one bare tag",
      expected: [],
      text: concept(["tags: a"]),
    },
    {
      description: "a record with no tags",
      expected: ["kb/a.md:1 H001"],
      text: concept([]),
    },
    {
      description: "a record with an empty list",
      expected: ["kb/a.md:3 H001"],
      text: concept(["tags: []"]),
    },
    {
      description: "a record whose only tags are null",
      expected: ["kb/a.md:3 H001"],
      text: concept(["tags: [~, null]"]),
    },
    { description: "a file that isn't a concept", expected: [], text: "# A\n" },
  ])("checks $description", ({ expected, text }) => {
    // When/Then - what it reports
    expect(
      findLines({
        files: { "kb/a.md": text },
        rules: { "tags-required": "warn" },
      })
    ).toStrictEqual(expected);
  });
});

describe("H002 tags-sorted", () => {
  test.each([
    { description: "sorted tags", expected: [], text: tagged(["a", "b", "c"]) },
    {
      description: "tags out of order, at the first",
      expected: ["kb/a.md:6 H002"],
      text: tagged(["a", "c", "b", "a"]),
    },
    {
      description: "a nested value between sorted tags",
      expected: [],
      text: tagged(["a", "[x]", "b"]),
    },
    { description: "no tags", expected: [], text: concept([]) },
  ])("checks $description", ({ expected, text }) => {
    // When/Then - what it reports
    expect(
      findLines({
        files: { "kb/a.md": text },
        rules: { "tags-sorted": "warn" },
      })
    ).toStrictEqual(expected);
  });
});

describe("H003 tags-kebab-case", () => {
  test("reports each tag that isn't kebab-case", () => {
    // Given - one of each
    const text = tagged([
      "open-knowledge",
      "OKF",
      "two words",
      "trailing-",
      "v2",
      "[x]",
    ]);

    // When/Then - the three bad ones
    expect(
      findLines({
        files: { "kb/a.md": text },
        rules: { "tags-kebab-case": "error" },
      })
    ).toStrictEqual(["kb/a.md:5 H003", "kb/a.md:6 H003", "kb/a.md:7 H003"]);
  });
});

describe("H004 tags-vocabulary", () => {
  test("reports each tag outside the vocabulary", () => {
    // Given - a vocabulary and a record with one tag outside it
    const rules: HouseRules = {
      "tags-vocabulary": { level: "warn", tags: ["a", "b"] },
    };

    // When/Then - that tag
    expect(
      findLines({ files: { "kb/a.md": tagged(["a", "c", "b"]) }, rules })
    ).toStrictEqual(["kb/a.md:5 H004"]);
  });
});

describe("H005 tags-layout", () => {
  test.each([
    {
      description: "a block list under block",
      expected: [],
      layout: "block",
      text: tagged(["a"]),
    },
    {
      description: "a flow list under block",
      expected: ["kb/a.md:3 H005"],
      layout: "block",
      text: concept(["tags: [a]"]),
    },
    {
      description: "a flow list under flow",
      expected: [],
      layout: "flow",
      text: concept(["tags: [a]"]),
    },
    {
      description: "a block list under flow",
      expected: ["kb/a.md:4 H005"],
      layout: "flow",
      text: tagged(["a"]),
    },
    {
      description: "a flow list under any",
      expected: [],
      layout: "any",
      text: concept(["tags: [a]"]),
    },
    {
      description: "a single tag under block",
      expected: [],
      layout: "block",
      text: concept(["tags: a"]),
    },
    {
      description: "an empty list under block",
      expected: [],
      layout: "block",
      text: concept(["tags: []"]),
    },
  ] as const)("checks $description", ({ expected, layout, text }) => {
    // When/Then - what it reports
    expect(
      findLines({
        files: { "kb/a.md": text },
        rules: { "tags-layout": { layout, level: "warn" } },
      })
    ).toStrictEqual(expected);
  });
});

describe("H006 tags-count", () => {
  test.each([
    { description: "too few", expected: ["kb/a.md:4 H006"], tags: ["a"] },
    { description: "the minimum", expected: [], tags: ["a", "b"] },
    { description: "the maximum", expected: [], tags: ["a", "b", "c"] },
    {
      description: "too many",
      expected: ["kb/a.md:4 H006"],
      tags: ["a", "b", "c", "d"],
    },
    {
      description: "too few once a nested value is left out",
      expected: ["kb/a.md:4 H006"],
      tags: ["a", "[b, c]"],
    },
  ])("checks $description", ({ expected, tags }) => {
    // When/Then - what it reports, between 2 and 3
    expect(
      findLines({
        files: { "kb/a.md": tagged(tags) },
        rules: { "tags-count": { level: "warn", max: 3, min: 2 } },
      })
    ).toStrictEqual(expected);
  });
});

describe("H010 source-uncited", () => {
  test.each([
    {
      description: "a source a footnote cites",
      expected: [],
      text: concept(["sources:", "  - id: spec"]) + "\nA claim.[^spec]\n",
    },
    {
      description: "a source nothing cites",
      expected: ["kb/a.md:4 H010"],
      text: concept(["sources:", "  - id: spec"]),
    },
    {
      description: "a source only a footnote definition names",
      expected: ["kb/a.md:4 H010"],
      text: concept(["sources:", "  - id: spec"]) + "\n[^spec]: The spec.\n",
    },
    {
      description: "a source with no id",
      expected: [],
      text: concept(["sources:", "  - resource: https://example.com"]),
    },
  ])("checks $description", ({ expected, text }) => {
    // When/Then - what it reports
    expect(
      findLines({
        files: { "kb/a.md": text },
        rules: { "source-uncited": "warn" },
      })
    ).toStrictEqual(expected);
  });
});

describe("H012 key-order", () => {
  test.each([
    {
      description: "keys in order, unlisted keys after them",
      expected: [],
      text: concept(["title: A", "status: draft", "x-acme: a"]),
    },
    {
      description: "an unlisted key between listed ones",
      expected: ["kb/a.md:4 H012"],
      text: concept(["x-acme: a", "title: A"]),
    },
    {
      description:
        "a key ahead of one listed before it, at the key that belongs there",
      expected: ["kb/a.md:4 H012"],
      text: concept(["status: draft", "title: A"]),
    },
    {
      description: "an unlisted key ahead of every listed one",
      expected: ["kb/a.md:3 H012"],
      text: concept(["x-acme: a", "title: A"]).replace(
        "type: Decision\nx-acme: a",
        "x-acme: a\ntype: Decision"
      ),
    },
    {
      description: "a key that isn't a single value",
      expected: [],
      text: concept(["status: draft", "? [a]", ": b", "title: A"]),
    },
    {
      description: "a file that isn't a concept",
      expected: [],
      text: record(["status: draft", "title: A"]),
    },
  ])("checks $description", ({ expected, text }) => {
    // When/Then - what it reports
    expect(
      findLines({
        files: { "kb/a.md": text },
        rules: {
          "key-order": { level: "warn", order: ["type", "title", "status"] },
        },
      })
    ).toStrictEqual(expected);
  });
});

describe("H011 wikilink", () => {
  test.each([
    {
      description: "a Markdown link",
      expected: [],
      text: `${concept([])}\n[B](b.md)\n`,
    },
    {
      description: "two wikilinks on a line",
      expected: ["kb/a.md:9 H011", "kb/a.md:9 H011"],
      text: `${concept([])}\n[[B]] and [[C]]\n`,
    },
    {
      description: "a wikilink in code",
      expected: [],
      text: `${concept([])}\n\`[[B]]\`\n`,
    },
    {
      description: "a file that isn't a concept",
      expected: [],
      text: "# A\n\n[[B]]\n",
    },
  ])("checks $description", ({ expected, text }) => {
    // When/Then - what it reports
    expect(
      findLines({ files: { "kb/a.md": text }, rules: { wikilink: "warn" } })
    ).toStrictEqual(expected);
  });
});

describe("H013 sources-sorted", () => {
  test.each([
    {
      description: "sources sorted by id",
      expected: [],
      text: concept(["sources:", "  - id: a", "  - id: b"]),
    },
    {
      description: "sources out of order, at the first",
      expected: ["kb/a.md:7 H013"],
      text: concept([
        "sources:",
        "  - id: a",
        "    resource: https://example.com",
        "  - id: c",
        "  - id: b",
        "  - id: a",
      ]),
    },
    {
      description: "a source with no id between sorted ones",
      expected: [],
      text: concept([
        "sources:",
        "  - id: a",
        "  - resource: https://example.com",
        "  - id: b",
      ]),
    },
    { description: "no sources", expected: [], text: concept([]) },
  ])("checks $description", ({ expected, text }) => {
    // When/Then - what it reports
    expect(
      findLines({
        files: { "kb/a.md": text },
        rules: { "sources-sorted": "warn" },
      })
    ).toStrictEqual(expected);
  });

  test("names the source out of place and the one above it", () => {
    // Given - two sources out of order
    const text = concept(["sources:", "  - id: b", "  - id: a"]);

    // When - checking it
    const report = buildCheckReport({
      bundles: [
        {
          bundleDir: "kb",
          files: [
            readCheckedFile({
              bundleDir: "kb",
              doesExist: () => true,
              filePath: "kb/a.md",
              text,
            }),
          ],
        },
      ],
      rules: buildHouseRules({
        findIndex: NO_INDEX,
        rules: { "sources-sorted": "error" },
        signers: [],
      }),
      skipped: [],
    });

    // Then - the message, at error
    expect(
      report.findings.map(({ message, severity }) => ({ message, severity }))
    ).toStrictEqual([
      {
        message: 'sources aren\'t sorted by `id`: "a" comes after "b"',
        severity: "error",
      },
    ]);
  });
});

describe("H014 issue-links", () => {
  test("checks only concepts", () => {
    // Given - an unlinked issue in a file that isn't a concept
    const text = "# A\n\n#12\n";

    // When/Then - nothing to report
    expect(
      findLines({
        files: { "kb/a.md": text },
        rules: { "issue-links": { level: "warn", url: ISSUES } },
      })
    ).toStrictEqual([]);
  });

  test("reports an unlinked issue under its code, at its level", () => {
    // Given - an unlinked issue
    const text = `${concept([])}\nSee #12.\n`;

    // When - checking it
    const report = buildCheckReport({
      bundles: [
        {
          bundleDir: "kb",
          files: [
            readCheckedFile({
              bundleDir: "kb",
              doesExist: () => true,
              filePath: "kb/a.md",
              text,
            }),
          ],
        },
      ],
      rules: buildHouseRules({
        findIndex: NO_INDEX,
        rules: { "issue-links": { level: "error", url: ISSUES } },
        signers: [],
      }),
      skipped: [],
    });

    // Then - the message, at error
    expect(
      report.findings.map(({ code, message, severity }) => ({
        code,
        message,
        severity,
      }))
    ).toStrictEqual([
      {
        code: "H014",
        message: `#12 isn't linked; link it as [#12], with [#12]: ${ISSUES}12 at the end of the record, which okf format does where it's safe`,
        severity: "error",
      },
    ]);
  });
});
