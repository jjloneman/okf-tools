import { describe, expect, test } from "vitest";

import { concept, record } from "#test/repo";
import { findHits, findLines, ROOT_INDEX } from "#test/spec-rules";

import { SPEC_RULES } from "./spec-rules.ts";

describe("SPEC_RULES", () => {
  test("lists each rule once, in code order", () => {
    // Given - the codes
    const codes = SPEC_RULES.map((rule) => rule.code);

    // Then - unique and sorted
    expect(codes).toStrictEqual([...new Set(codes)].sort());
  });
});

describe("E002 frontmatter-parses", () => {
  test.each([
    {
      description: "a concept that parses",
      expected: [],
      files: { "kb/a.md": concept([]) },
    },
    {
      description: "a concept that doesn't",
      expected: ["kb/a.md:4"],
      files: { "kb/a.md": "---\ntype: Decision\ntags: [a\n---\n" },
    },
    {
      description: "a fence that never closes",
      expected: ["kb/a.md:1"],
      files: { "kb/a.md": "---\ntype: Decision\n" },
    },
    {
      description: "Markdown that opens with a thematic break",
      expected: [],
      files: { "kb/a.md": "----\n\nNotes.\n" },
    },
    {
      description: "a rule after blank lines, with no closing fence",
      expected: [],
      files: { "kb/a.md": "\n\n---\n\nNotes.\n" },
    },
    {
      description: "a root index.md that doesn't parse",
      expected: ["kb/index.md:3"],
      files: { "kb/index.md": "---\nokf_version: [\n---\n" },
    },
    {
      description: "a subfolder index.md that doesn't parse",
      expected: [],
      files: { "kb/sub/index.md": "---\ntitle: [\n---\n" },
    },
    {
      description: "a log.md that doesn't parse",
      expected: [],
      files: { "kb/log.md": "---\ntitle: [\n---\n" },
    },
    {
      description: "a key given twice, which E007 reports",
      expected: [],
      files: { "kb/a.md": "---\ntype: A\ntype: B\n---\n" },
    },
    {
      description: "an alias before its anchor",
      expected: ["kb/a.md:3"],
      files: {
        "kb/a.md": "---\ntype: Decision\ntitle: *t\ndescription: &t A\n---\n",
      },
    },
    {
      description: "an alias that names no anchor",
      expected: ["kb/a.md:3"],
      files: { "kb/a.md": "---\ntype: Decision\ntitle: *t\n---\n" },
    },
    {
      description: "an alias after its anchor",
      expected: [],
      files: {
        "kb/a.md": "---\ntype: Decision\ndescription: &t A\ntitle: *t\n---\n",
      },
    },
    {
      description: "an alias inside the node its anchor names",
      expected: [],
      files: { "kb/a.md": "---\ntype: Decision\ntags: &t [a, *t]\n---\n" },
    },
    {
      description: "an anchor set a second time",
      expected: ["kb/a.md:4"],
      files: {
        "kb/a.md": "---\ntype: Decision\ntitle: &t A\ndescription: &t B\n---\n",
      },
    },
    {
      description: "an anchor set again inside the node it names",
      expected: ["kb/a.md:2"],
      files: { "kb/a.md": "---\ntags: &t [&t a]\n---\n" },
    },
    {
      description: "an anchor set once, with aliases after it",
      expected: [],
      files: {
        "kb/a.md": "---\ntitle: &t A\ndescription: *t\ntags: [*t]\n---\n",
      },
    },
    {
      description: "a key given twice before an alias with no anchor",
      expected: ["kb/a.md:4"],
      files: { "kb/a.md": "---\ntype: A\ntype: B\ntitle: *t\n---\n" },
    },
    {
      description: "a root index.md with an alias before its anchor",
      expected: ["kb/index.md:2"],
      files: { "kb/index.md": '---\ntitle: *v\nokf_version: &v "0.3"\n---\n' },
    },
  ])("checks $description", ({ expected, files }) => {
    // When/Then - the lines it reports
    expect(findLines({ code: "E002", files })).toStrictEqual(expected);
  });

  test("names the alias that comes before its anchor", () => {
    // When - checking an alias above the anchor it names
    const hits = findHits({
      code: "E002",
      files: { "kb/a.md": "---\ntitle: *t\ndescription: &t A\n---\n" },
    });

    // Then - the reason
    expect(hits).toStrictEqual([
      {
        line: 2,
        message:
          "frontmatter doesn't parse as a YAML mapping: the alias `*t` names no anchor set before it (§4)",
        path: "kb/a.md",
      },
    ]);
  });

  test("says why, naming the section", () => {
    // When - checking a list for frontmatter
    const hits = findHits({
      code: "E002",
      files: { "kb/a.md": "---\n- a\n---\n" },
    });

    // Then - the reason
    expect(hits).toStrictEqual([
      {
        line: 2,
        message:
          "frontmatter doesn't parse as a YAML mapping: it isn't a mapping of keys to values (§4)",
        path: "kb/a.md",
      },
    ]);
  });
});

describe("E004 subfolder-index-frontmatter", () => {
  test.each([
    {
      description: "a subfolder index.md with frontmatter",
      expected: ["kb/sub/index.md:1"],
      files: { "kb/sub/index.md": "---\ntitle: Sub\n---\n# Sub\n" },
    },
    {
      description: "a subfolder index.md without",
      expected: [],
      files: { "kb/sub/index.md": "# Sub\n" },
    },
    {
      description: "the root index.md with frontmatter",
      expected: [],
      files: { "kb/index.md": ROOT_INDEX },
    },
    {
      description: "a concept",
      expected: [],
      files: { "kb/sub/a.md": concept([]) },
    },
  ])("checks $description", ({ expected, files }) => {
    // When/Then - the lines it reports
    expect(findLines({ code: "E004", files })).toStrictEqual(expected);
  });
});

describe("E005 log-date-heading", () => {
  test("reports each heading that isn't a real date, outside code", () => {
    // Given - a log with good, bad, and fenced headings
    const log = [
      "# Log",
      "",
      "## 2026-01-02",
      "",
      "## May 1",
      "",
      "```",
      "## not a heading",
      "```",
      "",
      "## 2026-02-30",
      "### 2026 notes",
      "",
    ].join("\n");

    // When - checking it
    const hits = findHits({ code: "E005", files: { "kb/log.md": log } });

    // Then - the two bad headings
    expect(hits).toStrictEqual([
      {
        line: 5,
        message: 'a log.md date heading must be YYYY-MM-DD (§9); found "May 1"',
        path: "kb/log.md",
      },
      {
        line: 11,
        message:
          'a log.md date heading must be YYYY-MM-DD (§9); found "2026-02-30"',
        path: "kb/log.md",
      },
    ]);
  });

  test("ignores headings outside a log.md", () => {
    // When/Then - nothing in a concept
    expect(
      findLines({ code: "E005", files: { "kb/a.md": "# A\n\n## May 1\n" } })
    ).toStrictEqual([]);
  });
});

describe("E006 log-frontmatter", () => {
  test.each([
    {
      description: "a log.md with frontmatter",
      expected: ["kb/log.md:1"],
      files: { "kb/log.md": "---\ntitle: Log\n---\n## 2026-01-01\n" },
    },
    {
      description: "a log.md without",
      expected: [],
      files: { "kb/log.md": "# Log\n\n## 2026-01-01\n" },
    },
  ])("checks $description", ({ expected, files }) => {
    // When/Then - the lines it reports
    expect(findLines({ code: "E006", files })).toStrictEqual(expected);
  });
});

describe("E007 frontmatter-unique-keys", () => {
  test.each([
    {
      description: "a concept repeating a key",
      expected: ["kb/a.md:3"],
      files: { "kb/a.md": "---\ntype: A\ntype: B\n---\n" },
    },
    {
      description: "a root index.md repeating a key",
      expected: ["kb/index.md:3"],
      files: { "kb/index.md": "---\ntitle: A\ntitle: B\n---\n" },
    },
    {
      description: "a log.md repeating a key",
      expected: [],
      files: { "kb/log.md": "---\ntitle: A\ntitle: B\n---\n" },
    },
    {
      description: "unique keys",
      expected: [],
      files: { "kb/a.md": concept(["title: A"]) },
    },
    {
      description: "YAML that doesn't parse, which E002 reports",
      expected: [],
      files: { "kb/a.md": "---\ntags: [\n---\n" },
    },
    {
      description: "a key repeated before an alias with no anchor",
      expected: [],
      files: { "kb/a.md": "---\ntype: A\ntype: B\ntitle: *t\n---\n" },
    },
  ])("checks $description", ({ expected, files }) => {
    // When/Then - the lines it reports
    expect(findLines({ code: "E007", files })).toStrictEqual(expected);
  });
});

describe("I201 stale", () => {
  test.each([
    {
      description: "a stale_after that has passed",
      expected: [
        "kb/a.md:3: the concept is stale: stale_after 2026-01-01 has passed (§5.5)",
      ],
      lines: ["stale_after: 2026-01-01"],
    },
    {
      description: "a stale_after still to come",
      expected: [],
      lines: ["stale_after: 2999-01-01T00:00:00Z"],
    },
    {
      description: "a stale_after that W101 reports",
      expected: [],
      lines: ["stale_after: 2026-01-01 10:00:00"],
    },
    {
      description: "no stale_after",
      expected: [],
      lines: [],
    },
  ])("checks $description", ({ expected, lines }) => {
    // When/Then - where and what it reports
    expect(
      findHits({ code: "I201", files: { "kb/a.md": concept(lines) } }).map(
        ({ line, message, path }) => `${path}:${String(line)}: ${message}`
      )
    ).toStrictEqual(expected);
  });
});

describe("I204 no-current-verification", () => {
  const generated =
    "generated: { by: claude-code/1.0, at: 2026-10-02T15:00:00Z }";

  test.each([
    {
      description: "sign-offs all older than generated.at",
      expected: ["kb/a.md:5"],
      lines: [
        generated,
        "verified:",
        "  - { by: human:a, at: 2026-10-01T15:00:00Z }",
        "  - { by: human:b, at: 2026-10-02T14:59:59Z }",
      ],
    },
    {
      description: "one sign-off at generated.at, to the second",
      expected: [],
      lines: [
        generated,
        "verified:",
        "  - { by: human:a, at: 2026-10-01T15:00:00Z }",
        "  - { by: human:b, at: 2026-10-02T15:00:00.5Z }",
      ],
    },
    {
      description: "no sign-off",
      expected: [],
      lines: [generated],
    },
    {
      description: "sign-offs whose at can't be read",
      expected: [],
      lines: [
        generated,
        "verified: [{ by: human:a, at: { day: 1 } }, { by: human:b, at: soon }]",
      ],
    },
    {
      description: "a generated.at that can't be read",
      expected: [],
      lines: [
        "generated: { by: claude-code/1.0, at: soon }",
        "verified: [{ by: human:a, at: 2026-10-01T15:00:00Z }]",
      ],
    },
    {
      description: "no generated",
      expected: [],
      lines: ["verified: [{ by: human:a, at: 2026-10-01T15:00:00Z }]"],
    },
    {
      description: "a draft, which T001 reports instead",
      expected: [],
      lines: [
        "status: draft",
        generated,
        "verified: [{ by: human:a, at: 2026-10-01T15:00:00Z }]",
      ],
    },
  ])("checks $description", ({ expected, lines }) => {
    // When/Then - the lines it reports
    expect(
      findLines({ code: "I204", files: { "kb/a.md": concept(lines) } })
    ).toStrictEqual(expected);
  });
});

describe("W118 log-date-order", () => {
  test.each([
    {
      description: "dates newest first",
      expected: [],
      log: "# Log\n\n## 2026-01-03\n\n## 2026-01-02\n",
    },
    {
      description: "a date newer than one above it",
      expected: [
        {
          line: 7,
          message:
            "log.md puts the newest date first (§9); 2026-01-04 follows 2026-01-02",
        },
      ],
      log: "## 2026-01-03\n\n## 2026-01-02\n\n## Undated\n\n## 2026-01-04\n",
    },
    {
      description: "a heading that isn't a date first",
      expected: [],
      log: "## Undated\n\n## 2026-01-02\n\n## 2026-01-01\n",
    },
  ])("checks $description", ({ expected, log }) => {
    // When/Then - the findings
    expect(
      findHits({ code: "W118", files: { "kb/log.md": log } }).map(
        ({ line, message }) => ({ line, message })
      )
    ).toStrictEqual(expected);
  });
});

describe("W120 not-a-concept", () => {
  test.each([
    {
      description: "a concept",
      expected: [],
      text: concept([]),
    },
    {
      description: "no frontmatter",
      expected: ["not a concept: the file has no frontmatter (§3.2)"],
      text: "# A\n",
    },
    {
      description: "no type",
      expected: ["not a concept: the frontmatter has no non-empty type (§3.2)"],
      text: record(["title: A"]),
    },
    {
      description: "an empty block",
      expected: ["not a concept: the frontmatter has no non-empty type (§3.2)"],
      text: "---\n---\n# A\n",
    },
    {
      description: "a blank type",
      expected: ["not a concept: the frontmatter has no non-empty type (§3.2)"],
      text: record(['type: "  "']),
    },
    {
      description: "a type that's a mapping",
      expected: ["not a concept: the frontmatter has no non-empty type (§3.2)"],
      text: record(["type: { name: Decision }"]),
    },
    {
      description: "frontmatter that doesn't parse, which E002 reports",
      expected: [],
      text: "---\ntype: [\n---\n",
    },
  ])("checks $description", ({ expected, text }) => {
    // When/Then - the messages it reports
    expect(
      findHits({ code: "W120", files: { "kb/a.md": text } }).map(
        ({ message }) => message
      )
    ).toStrictEqual(expected);
  });

  test("checks only concepts, not index.md or log.md", () => {
    // When/Then - nothing for either without frontmatter
    expect(
      findLines({
        code: "W120",
        files: { "kb/index.md": "# KB\n", "kb/log.md": "# Log\n" },
      })
    ).toStrictEqual([]);
  });
});

describe("W125 bundle-version", () => {
  test.each([
    {
      bundleDir: "kb",
      description: "a bundle with no root index.md",
      expected: [
        {
          line: null,
          message: 'add a bundle-root index.md with okf_version: "0.3" (§8.1)',
          path: "kb/index.md",
        },
      ],
      files: { "kb/a.md": concept([]), "kb/sub/index.md": "# Sub\n" },
    },
    {
      bundleDir: ".",
      description: "the bundle `.` with no root index.md",
      expected: [
        {
          line: null,
          message: 'add a bundle-root index.md with okf_version: "0.3" (§8.1)',
          path: "index.md",
        },
      ],
      files: { "a.md": concept([]) },
    },
    {
      bundleDir: "kb",
      description: "a root index.md with no frontmatter",
      expected: [
        {
          line: 1,
          message:
            'give the root index.md frontmatter with okf_version: "0.3" (§8.1)',
          path: "kb/index.md",
        },
      ],
      files: { "kb/index.md": "# KB\n" },
    },
    {
      bundleDir: "kb",
      description: "a root index.md with an empty okf_version",
      expected: [
        {
          line: 1,
          message: 'add okf_version: "0.3" to the root index.md (§8.1)',
          path: "kb/index.md",
        },
      ],
      files: { "kb/index.md": '---\nokf_version: ""\n---\n' },
    },
    {
      bundleDir: "kb",
      description: "a root index.md with empty frontmatter",
      expected: [
        {
          line: 1,
          message: 'add okf_version: "0.3" to the root index.md (§8.1)',
          path: "kb/index.md",
        },
      ],
      files: { "kb/index.md": "---\n---\n# KB\n" },
    },
    {
      bundleDir: "kb",
      description: "a root index.md that doesn't parse, which E002 reports",
      expected: [],
      files: { "kb/index.md": "---\nokf_version: [\n---\n" },
    },
    {
      bundleDir: "kb",
      description: "a root index.md with okf_version",
      expected: [],
      files: { "kb/index.md": ROOT_INDEX },
    },
  ])("checks $description", ({ bundleDir, expected, files }) => {
    // When/Then - the findings
    expect(findHits({ bundleDir, code: "W125", files })).toStrictEqual(
      expected
    );
  });
});
