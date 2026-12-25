import { describe, expect, test } from "vitest";

import { checkFiles, findLines } from "#test/house-rules";
import { concept } from "#test/repo";

describe("H015 text-quoted", () => {
  test.each([
    {
      description: "a quoted title and description",
      expected: [],
      text: concept(['title: "A"', "description: 'B'"]),
    },
    {
      description: "a plain title and description",
      expected: ["kb/a.md:3 H015", "kb/a.md:4 H015"],
      text: concept(["title: A", "description: B"]),
    },
    {
      description: "a plain generated, which isn't text",
      expected: [],
      text: concept(["generated: { by: a/1 }"]),
    },
    {
      description: "frontmatter that isn't valid YAML",
      expected: [],
      text: concept(["title: [A"]),
    },
    {
      description: "a source's title only when a hash cuts it short",
      expected: ["kb/a.md:5 H015"],
      text: concept(["sources:", "  - title: A", "  - title: B #12"]),
    },
    { description: "a file that isn't a concept", expected: [], text: "# A\n" },
  ])("checks $description", ({ expected, text }) => {
    // When/Then - what it reports
    expect(
      findLines({
        files: { "kb/a.md": text },
        rules: { "text-quoted": "warn" },
      })
    ).toStrictEqual(expected);
  });

  test("says how to quote the value", () => {
    // Given - a plain title
    const text = concept(["title: A"]);

    // When - checking it
    const report = checkFiles({
      files: { "kb/a.md": text },
      rules: { "text-quoted": "error" },
    });

    // Then - the key, and how to write it
    expect(
      report.findings.map(({ message, severity }) => ({ message, severity }))
    ).toStrictEqual([
      {
        message:
          '`title` is written unquoted; quote it, such as `title: "…"`, so it always reads as the text written (§4)',
        severity: "error",
      },
    ]);
  });

  test("says how to quote text a hash cuts short", () => {
    // Given - a title holding an issue number, and nothing after it
    const text = concept(["title: Fix issue #12 in the parser"]);

    // When - checking it
    const report = checkFiles({
      files: { "kb/a.md": text },
      rules: { "text-quoted": "error" },
    });

    // Then - why part of it is lost, and both ways to quote it
    expect(
      report.findings.map(({ message, severity }) => ({ message, severity }))
    ).toStrictEqual([
      {
        message:
          'a ` #` cuts `title` short, since YAML reads what follows as a comment; quote the whole text by hand, such as `title: "…"`, or only the value if the rest is a comment (§4)',
        severity: "error",
      },
    ]);
  });
});

describe("H016 trust-quoted", () => {
  test.each([
    {
      description: "quoted stamps",
      expected: [],
      text: concept([
        'generated: { by: "a/1", at: "2026-10-01T15:00:00Z" }',
        "verified:",
        "  - { by: 'human:a', at: '2026-10-02T00:00:00Z' }",
      ]),
    },
    {
      description: "plain stamps",
      expected: ["kb/a.md:3 H016", "kb/a.md:3 H016", "kb/a.md:5 H016"],
      text: concept([
        "generated: { by: a/1, at: 2026-10-01T15:00:00Z }",
        "verified:",
        '  - { by: human:a, at: "2026-10-02T00:00:00Z" }',
      ]),
    },
    {
      description: "a plain title, which isn't a stamp",
      expected: [],
      text: concept(["title: A"]),
    },
  ])("checks $description", ({ expected, text }) => {
    // When/Then - what it reports
    expect(
      findLines({
        files: { "kb/a.md": text },
        rules: { "trust-quoted": "warn" },
      })
    ).toStrictEqual(expected);
  });
});

describe("H017 link-definitions-sorted", () => {
  test.each([
    {
      description: "a sorted run",
      expected: [],
      text: `${concept([])}\n[#9]: https://x.test/9\n[#10]: https://x.test/10\n`,
    },
    {
      description: "a run out of order",
      expected: ["kb/a.md:10 H017"],
      text: `${concept([])}\n[#10]: https://x.test/10\n[#9]: https://x.test/9\n`,
    },
    {
      description: "a file that isn't a concept",
      expected: [],
      text: "# A\n\n[b]: https://x.test/b\n[a]: https://x.test/a\n",
    },
  ])("checks $description", ({ expected, text }) => {
    // When/Then - what it reports
    expect(
      findLines({
        files: { "kb/a.md": text },
        rules: { "link-definitions-sorted": "warn" },
      })
    ).toStrictEqual(expected);
  });

  test("names the label out of place and the one above it", () => {
    // Given - a run out of order
    const text = `${concept([])}\n[b]: https://x.test/b\n[a]: https://x.test/a\n`;

    // When - checking it
    const report = checkFiles({
      files: { "kb/a.md": text },
      rules: { "link-definitions-sorted": "error" },
    });

    // Then - both labels
    expect(
      report.findings.map(({ message, severity }) => ({ message, severity }))
    ).toStrictEqual([
      {
        message:
          "the link definitions ending the body aren't sorted by label: [a] comes after [b]",
        severity: "error",
      },
    ]);
  });
});
