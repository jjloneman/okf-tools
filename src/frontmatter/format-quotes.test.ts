import { describe, expect, test } from "vitest";

import { findUnquoted, quoteRecord } from "./format-quotes.ts";
import { parseFrontmatter } from "./shared.ts";

/** Both rules turned on. */
const BOTH = { shouldQuoteText: true, shouldQuoteTrust: true };

/** Why a record whose frontmatter can't be read safely isn't quoted. */
const UNREADABLE =
  "the frontmatter isn't valid, unambiguous YAML, so no value was quoted";

/** A fabricated record with these frontmatter lines and a short body. */
function head(lines: readonly string[]): string {
  return `---\n${lines.join("\n")}\n---\n\nBody.\n`;
}

/** List the keys `findUnquoted` reports in frontmatter lines, in order. */
function listUnquoted(
  params: {
    /** The frontmatter's lines. @example `["title: A"]` */
    lines: readonly string[];
  } & typeof BOTH
): string[] {
  const { lines, ...targets } = params;
  const text = lines.join("\n");

  return findUnquoted({
    ...targets,
    map: parseFrontmatter(text).contents,
    text,
  }).map(({ key, node }) => `${key}: ${String(node.value)}`);
}

describe("findUnquoted", () => {
  test.each([
    {
      description: "a plain title and description",
      expected: ["title: A", "description: B"],
      lines: ["type: Decision", "title: A", "description: B"],
    },
    {
      description: "a block scalar, either quote style, a null and an empty",
      expected: [],
      lines: ["title: |", "  A", "description: 'B'", 'x-a: "C"', "x-b: ~"],
    },
    {
      description: "a double-quoted title",
      expected: [],
      lines: ['title: "A"'],
    },
    {
      description: "a null title",
      expected: [],
      lines: ["title: ~"],
    },
    {
      description: "an empty title",
      expected: [],
      lines: ["title:"],
    },
    {
      description: "a title that isn't a scalar",
      expected: [],
      lines: ["title: [A]"],
    },
    {
      description: "a title only by an alias",
      expected: [],
      lines: ["x-a: &t 'A'", "title: *t"],
    },
    {
      description: "a key that isn't text",
      expected: [],
      lines: ["? [title]", ": A"],
    },
    {
      description: "the stamps of a bare generated and a flow verified",
      expected: [
        "by: claude-code/1.0",
        "at: 2026-10-01T15:00:00Z",
        "by: human:a",
      ],
      lines: [
        "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
        'verified: [{ by: human:a, at: "2026-10-02T00:00:00Z" }]',
      ],
    },
    {
      description: "the stamps of a block verified list",
      expected: ["at: 2026-10-02T00:00:00Z", "by: human:b"],
      lines: [
        "verified:",
        '  - by: "human:a"',
        "    at: 2026-10-02T00:00:00Z",
        "    x-note: kept",
        "  - by: human:b",
        "  - not a stamp",
        "  - ? [by]",
        "    : human:c",
      ],
    },
    {
      description: "a generated that isn't a mapping",
      expected: [],
      lines: ["generated: claude-code/1.0"],
    },
    {
      description: "no source's title or description that nothing cuts short",
      expected: [],
      lines: [
        "sources:",
        "  - title: A",
        "    # a comment on the next key",
        "    description: B#1",
        "  - { title: C, # a comment after the comma",
        "      id: c }",
        '  - title: "D" # a comment after a quoted value',
        "  - not a source",
      ],
    },
  ])("finds $description", ({ expected, lines }) => {
    // When/Then - the keys and values written unquoted, in file order
    expect(listUnquoted({ ...BOTH, lines })).toStrictEqual(expected);
  });

  test.each([
    {
      description: "only the text, for text-quoted",
      expected: ["title: A"],
      targets: { shouldQuoteText: true, shouldQuoteTrust: false },
    },
    {
      description: "only the stamps, for trust-quoted",
      expected: ["by: a/1"],
      targets: { shouldQuoteText: false, shouldQuoteTrust: true },
    },
  ])("finds $description", ({ expected, targets }) => {
    // Given - a plain title and a plain generated.by
    const lines = ["title: A", "generated: { by: a/1 }"];

    // When/Then - only what the rule asked for
    expect(listUnquoted({ ...targets, lines })).toStrictEqual(expected);
  });

  test("finds nothing in frontmatter that isn't a mapping", () => {
    // Given/When/Then - a list at the top, then no frontmatter
    expect(listUnquoted({ ...BOTH, lines: ["- title: A"] })).toStrictEqual([]);

    expect(findUnquoted({ ...BOTH, map: undefined, text: "" })).toStrictEqual(
      []
    );
  });
});

describe("quoteRecord", () => {
  test("quotes each plain value, keeping everything else", () => {
    // Given - plain text and stamps, a comment, and the body
    const text = head([
      "type: Decision",
      "title: A plain title",
      "# kept",
      "description: Why it's so.",
      "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z } # kept",
      "verified:",
      "  - by: human:a",
      "    at: 2026-10-02T00:00:00Z",
    ]);

    // When - quoting it
    const quoted = quoteRecord({ ...BOTH, text });

    // Then - each value double-quoted, the rest byte for byte
    expect(quoted).toStrictEqual({
      refusals: [],
      text: head([
        "type: Decision",
        'title: "A plain title"',
        "# kept",
        `description: "Why it's so."`,
        'generated: { by: "claude-code/1.0", at: "2026-10-01T15:00:00Z" } # kept',
        "verified:",
        '  - by: "human:a"',
        '    at: "2026-10-02T00:00:00Z"',
      ]),
    });
  });

  test.each([
    {
      cut: "title: Fix issue",
      description: "on its line",
      lines: ["title: Fix issue #12 in the parser"],
    },
    {
      cut: "description: a long wrapped",
      description: "on a wrapped line",
      lines: ["description: a long", "  wrapped #12 tail"],
    },
    {
      cut: "title: a long",
      description: "starting a wrapped line",
      lines: ["title: a long", "  #12 tail"],
    },
    {
      cut: "title: a long",
      description: "after a blank line",
      lines: ["title: a long", "", "  #12 tail"],
    },
    {
      cut: "title: a long",
      description: "on a line indented with a tab",
      lines: ["title: a long", "\t#12 tail"],
    },
    {
      cut: "title: the parser",
      description: "before the wrapped text",
      lines: ["title: #12 fix", "  the parser"],
    },
    {
      cut: "title: A",
      description: "on a line ending in CRLF",
      lines: ["title: A #12\r", "type: Decision\r"],
    },
    {
      cut: "title: A",
      description: "after an anchored value",
      lines: ["title: &t A #12"],
    },
    {
      cut: "title: A",
      description: "in a block source",
      lines: ["sources:", "  - title: A #12", "    id: b"],
    },
    {
      cut: "description: A",
      description: "in a flow source",
      lines: ["sources:", "  - { description: A #12, id: b", "    }"],
    },
    {
      cut: "title: A",
      description: "in a bare source, indented with a tab",
      lines: ["sources:", "  title: A", "    \t#12"],
    },
  ])("leaves text a hash cuts short $description", ({ cut, lines }) => {
    // Given - the text, and a plain stamp
    const text = head([...lines, "generated: { by: a/1 }"]);

    // When - quoting it
    const quoted = quoteRecord({ ...BOTH, text });

    // Then - the text refused and left byte for byte, the stamp quoted
    expect(quoted).toStrictEqual({
      refusals: [
        `a \` #\` cuts \`${cut}\` short, since YAML reads what follows as a comment; quote the whole text by hand, or only the value if the rest is a comment`,
      ],
      text: head([...lines, 'generated: { by: "a/1" }']),
    });
  });

  test("keeps a comment after a stamp, which isn't text", () => {
    // Given - a plain stamp with a comment
    const text = head(["generated:", "  by: a/1 # kept"]);

    // When/Then - quoted, the comment kept
    expect(quoteRecord({ ...BOTH, text })).toStrictEqual({
      refusals: [],
      text: head(["generated:", '  by: "a/1" # kept']),
    });
  });

  test.each([
    {
      description: "single quotes for a value holding a double quote",
      expected: `title: 'Say "hi"'`,
      line: 'title: Say "hi"',
    },
    {
      description: "doubled single quotes beside a double quote",
      expected: `title: 'It''s "it"'`,
      line: `title: It's "it"`,
    },
    {
      description: "double quotes for a backslash beside a double quote",
      expected: String.raw`title: "a\\b \"c\""`,
      line: String.raw`title: a\b "c"`,
    },
    {
      description: "double quotes for a tab beside a double quote",
      expected: String.raw`title: "a\t\"b\""`,
      line: 'title: a\t"b"',
    },
    {
      description: "one line for a description spanning a blank line",
      expected: String.raw`description: "a first paragraph long enough to fold here\nand a second"`,
      line: "description: a first paragraph long enough to fold here\n\n  and a second",
    },
  ])("writes $description", ({ expected, line }) => {
    // When - quoting the value
    const quoted = quoteRecord({ ...BOTH, text: head([line]) });

    // Then - in the quotes Prettier keeps
    expect(quoted).toStrictEqual({ refusals: [], text: head([expected]) });
  });

  test("keeps CRLF line breaks", () => {
    // Given - a record written with CRLF
    const text = "---\r\ntitle: A\r\ndescription: B\r\n---\r\n\r\nBody.\r\n";

    // When - quoting it
    const quoted = quoteRecord({ ...BOTH, text });

    // Then - quoted, each line break as it was
    expect(quoted).toStrictEqual({
      refusals: [],
      text: '---\r\ntitle: "A"\r\ndescription: "B"\r\n---\r\n\r\nBody.\r\n',
    });
  });

  test("refuses each value whose meaning would change, quoting the rest", () => {
    // Given - a title the core schema reads as a number, a description it
    // reads as a boolean, and a plain stamp
    const text = head([
      "title: 1.0",
      "description: true",
      "generated: { by: a/1 }",
    ]);

    // When - quoting it
    const quoted = quoteRecord({ ...BOTH, text });

    // Then - both refused, each named, and the stamp quoted
    expect(quoted).toStrictEqual({
      refusals: [
        "`title: 1.0` reads as something other than text unquoted, such as a number, a boolean or a null, so quoting it would change it; quote it by hand if text was meant (§4)",
        "`description: true` reads as something other than text unquoted, such as a number, a boolean or a null, so quoting it would change it; quote it by hand if text was meant (§4)",
      ],
      text: head([
        "title: 1.0",
        "description: true",
        'generated: { by: "a/1" }',
      ]),
    });
  });

  test.each([
    { description: "an anchor", line: "title: &t A" },
    { description: "a tag", line: "title: !!str A" },
  ])("refuses a value with $description", ({ line }) => {
    // Given - the value, beside a plain description
    const text = head([line, "description: B"]);

    // When - quoting it
    const quoted = quoteRecord({ ...BOTH, text });

    // Then - the value refused, the description quoted
    expect(quoted).toStrictEqual({
      refusals: ["`title` carries an anchor or a tag; quote it by hand"],
      text: head([line, 'description: "B"']),
    });
  });

  test.each([
    { description: "no frontmatter", text: "# A\n\ntitle: A\n" },
    { description: "invalid YAML", text: head(["title: A", "x-a: [b"]) },
    {
      description: "an anchor set twice",
      text: head(["title: A", "x-a: &a b", "x-b: &a c"]),
    },
  ])("refuses a record with $description, once", ({ text }) => {
    // When/Then - one refusal, the text as it was
    expect(quoteRecord({ ...BOTH, text })).toStrictEqual({
      refusals: [UNREADABLE],
      text,
    });
  });
});
