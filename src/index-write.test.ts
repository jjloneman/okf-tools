import { describe, expect, test } from "vitest";

import {
  A,
  B,
  BUNDLE_DIRS,
  C,
  INDEX_PATH,
  listOnly,
  makeRecord,
  sync,
} from "#test/index-sync";

import { syncIndex } from "./index-sync.ts";
import {
  compareRecords,
  TAG_INDEX_END,
  TAG_INDEX_START,
} from "./index-write.ts";

describe("syncIndex", () => {
  describe("missing records", () => {
    test("adds a record to the first run, in its style, sorted", () => {
      // Given - two runs in another style, neither listing b
      const text =
        "* [x](c.md): Old.\n* [x](a.md): Old.\n\nText.\n\n- [x](z.md)\n";
      const z = makeRecord({ path: "docs/decisions/z.md", title: "Z" });

      // When - syncing it
      const synced = sync(text, { records: [A, B, C, z] });

      // Then - b joins the first run, as its first item is written
      expect(synced).toBe(
        "* [A](a.md): The first.\n* [B](b.md): The second.\n* [C](c.md): The third.\n\nText.\n\n- [Z](z.md)\n"
      );
    });

    test.each([
      {
        description: "a blank line after it",
        expected: "# Decisions\n\n- [A](a.md) - The first.\n\nIntro.\n",
        text: "# Decisions\n\nIntro.\n",
      },
      {
        description: "a line right after it",
        expected: "# Decisions\n\n- [A](a.md) - The first.\n\nIntro.\n",
        text: "# Decisions\nIntro.\n",
      },
      {
        description: "it as the last line",
        expected: "# Decisions\n\n- [A](a.md) - The first.\n",
        text: "# Decisions\n",
      },
      {
        description: "it as the last line, with no line break",
        expected: "# Decisions\n\n- [A](a.md) - The first.\n",
        text: "# Decisions",
      },
      {
        description: "prose before it and an empty heading",
        expected: "Intro.\n\n##\n\n- [A](a.md) - The first.\n",
        text: "Intro.\n\n##\n",
      },
    ])(
      "adds a first list under the first heading, with $description",
      (row) => {
        // When - syncing an index with no record lines
        const synced = sync(row.text, { records: [A] });

        // Then - a new list under the heading, set off by blank lines
        expect(synced).toBe(row.expected);
      }
    );

    test.each([
      {
        description: "a line break",
        expected: "Intro.\n\n- [A](a.md) - The first.\n",
        text: "Intro.\n",
      },
      {
        description: "no line break",
        expected: "Intro.\n\n- [A](a.md) - The first.\n",
        text: "Intro.",
      },
      {
        description: "a blank line",
        expected: "Intro.\n\n- [A](a.md) - The first.\n",
        text: "Intro.\n\n",
      },
      {
        description: "nothing",
        expected: "- [A](a.md) - The first.\n",
        text: "",
      },
      {
        description: "a heading in fenced code only",
        expected: "```\n# Not a heading\n```\n\n- [A](a.md) - The first.\n",
        text: "```\n# Not a heading\n```\n",
      },
    ])(
      "adds a first list at the end, with no heading, after $description",
      (row) => {
        // When - syncing an index with no heading and no record lines
        const synced = sync(row.text, { records: [A] });

        // Then - a new list at the end
        expect(synced).toBe(row.expected);
      }
    );

    test.each([
      {
        description: "a space",
        expected: "- [Mine](my%20record.md)\n",
        path: "docs/decisions/my record.md",
      },
      {
        description: "a parenthesis",
        expected: "- [Mine](a%281%29.md)\n",
        path: "docs/decisions/a(1).md",
      },
      {
        description: "a subfolder",
        expected: "- [Mine](sub/a.md)\n",
        path: "docs/decisions/sub/a.md",
      },
    ])("links a new record with $description in its path", (row) => {
      // Given - a record no line lists
      const record = makeRecord({ path: row.path, title: "Mine" });

      // When - syncing an empty index
      const synced = sync("", { records: [record] });

      // Then - a target the link can hold
      expect(synced).toBe(row.expected);
    });

    test("rewrites a line in <…> with a space as percent-encoded", () => {
      // Given - a current line, its target in angle brackets
      const record = makeRecord({
        path: "docs/decisions/my record.md",
        title: "Mine",
      });

      // When - syncing it
      const synced = sync("- [Mine](<my record.md>)\n", { records: [record] });

      // Then - stale, so written as §6 says
      expect(synced).toBe("- [Mine](my%20record.md)\n");
    });
  });

  describe("tag index", () => {
    test("lists each tag with its meaning and records, sorted", () => {
      // Given - a tag index with meanings, a tag no record carries, and one
      // with none
      const text = [
        "# Decisions",
        "",
        "- [A](a.md) - The first.",
        "- [B](b.md) - The second.",
        "",
        TAG_INDEX_START,
        "",
        "- `old` – No longer used.  ",
        "  - [Gone](gone.md)",
        "- `cli` — Commands.",
        "* `bare`",
        "Some prose.",
        "",
        TAG_INDEX_END,
        "",
        "After.",
        "",
      ].join("\n");

      // When - syncing it
      const synced = sync(text, { records: [A, B] });

      // Then - every tag, meanings kept, records sorted, the empty ones held
      expect(synced).toBe(
        [
          "# Decisions",
          "",
          "- [A](a.md) - The first.",
          "- [B](b.md) - The second.",
          "",
          TAG_INDEX_START,
          "",
          "- `api`",
          "  - [A](a.md)",
          "- `bare`",
          "  - _No records yet._",
          "- `cli` — Commands.",
          "  - [A](a.md)",
          "  - [B](b.md)",
          "- `old` — No longer used.",
          "  - _No records yet._",
          "",
          TAG_INDEX_END,
          "",
          "After.",
          "",
        ].join("\n")
      );
    });

    test("lists only the scoped records, by title, escaped", () => {
      // Given - a record in scope with a bracketed title, one out of scope
      const scoped = makeRecord({
        path: "docs/decisions/sub dir/x.md",
        tags: ["cli"],
        title: "[Draft] X",
      });
      const text = `${TAG_INDEX_START}\n${TAG_INDEX_END}\n`;

      // When - syncing it with b out of scope
      const synced = sync(text, {
        findIndex: listOnly([scoped]),
        records: [B, scoped],
      });

      // Then - only the scoped one, its title escaped, its target bracketed
      expect(synced).toBe(
        `${TAG_INDEX_START}\n\n- \`cli\`\n  - [\\[Draft\\] X](sub%20dir/x.md)\n\n${TAG_INDEX_END}\n\n- [\\[Draft\\] X](sub%20dir/x.md)\n`
      );
    });

    test("leaves an empty tag index empty when no record has a tag", () => {
      // Given - an empty tag index, ending the file with no line break
      const text = `# Decisions\n\n- [C](c.md) - The third.\n\n${TAG_INDEX_START}\n\n${TAG_INDEX_END}`;

      // When - syncing it with a record that has no tags
      const synced = sync(text, { records: [C] });

      // Then - the markers alone, still with no final line break
      expect(synced).toBe(
        `# Decisions\n\n- [C](c.md) - The third.\n\n${TAG_INDEX_START}\n${TAG_INDEX_END}`
      );
    });

    test("keeps a record line after the tag index a record line", () => {
      // Given - a tag index before the list
      const text = `${TAG_INDEX_START}\n${TAG_INDEX_END}\n\n- [x](c.md)\n`;

      // When - syncing it
      const synced = sync(text, { records: [C] });

      // Then - the line after it rewritten
      expect(synced).toBe(
        `${TAG_INDEX_START}\n${TAG_INDEX_END}\n\n- [C](c.md) - The third.\n`
      );
    });

    test.each([
      {
        description: "in the middle of its meaning",
        lines: ["- `cli` — Commands that run", "  in a terminal."],
      },
      {
        description: "right after its separator",
        lines: ["- `cli` —", "  Commands that run in a terminal."],
      },
      {
        description: "right before its separator",
        lines: ["- `cli`", "  — Commands that run in a terminal."],
      },
      {
        description: "over three lines, with CRLF",
        lineBreak: "\r\n",
        lines: ["- `cli` — Commands", "  that run in a", "  terminal."],
      },
    ])("keeps a tag line wrapped $description as written", (row) => {
      // Given - a current index whose tag line a formatter wrapped
      const lineBreak = row.lineBreak ?? "\n";
      const text = [
        "- [B](b.md) - The second.",
        "",
        TAG_INDEX_START,
        "",
        ...row.lines,
        "  - [B](b.md)",
        "",
        TAG_INDEX_END,
        "",
      ].join(lineBreak);

      // When - syncing it
      const synced = sync(text, { records: [B] });

      // Then - nothing changed, the whole meaning kept
      expect(synced).toBe(text);
    });

    test.each([
      {
        description: "in another style",
        expected: "- `cli` — Commands that run in a terminal.",
        lines: ["* `cli` - Commands that run", "  in a terminal.  "],
      },
      {
        description: "with a tag no record carries",
        expected: "- `old` — No longer used by any record.",
        lines: ["- `old` – No longer used", "  by any record."],
      },
    ])("writes a wrapped tag line $description on one line", (row) => {
      // Given - a tag line wrapped, not as okf index would write it
      const text = [
        TAG_INDEX_START,
        ...row.lines,
        "  - [B](b.md)",
        TAG_INDEX_END,
        "",
      ].join("\n");

      // When - syncing it
      const synced = sync(text, { records: [B] });

      // Then - the whole meaning, on one line
      expect(synced).toContain(`\n${row.expected}\n  - `);
      expect(synced).not.toContain("by any record.\n  by");
    });

    test("keeps a tag with no meaning above a note indented under it", () => {
      // Given - a tag no record carries, with a note under it
      const text = `${TAG_INDEX_START}\n- \`gone\`\n  A note.\n${TAG_INDEX_END}\n`;

      // When - syncing it with no records
      const synced = sync(text, { records: [] });

      // Then - the tag kept, with its placeholder
      expect(synced).toBe(
        `${TAG_INDEX_START}\n\n- \`gone\`\n  - _No records yet._\n\n${TAG_INDEX_END}\n`
      );
    });

    test("ends a tag's meaning at fenced code indented under it", () => {
      // Given - fenced code under a tag line
      const text = [
        TAG_INDEX_START,
        "- `cli` — Commands.",
        "  ```",
        "  code",
        "  ```",
        TAG_INDEX_END,
        "",
      ].join("\n");

      // When - syncing it
      const synced = sync(text, { records: [B] });

      // Then - the meaning without the code
      expect(synced).toBe(
        `${TAG_INDEX_START}\n\n- \`cli\` — Commands.\n  - [B](b.md)\n\n${TAG_INDEX_END}\n\n- [B](b.md) - The second.\n`
      );
    });

    test("takes the later of two lines for the same tag, wraps included", () => {
      // Given - a tag listed twice, the later one wrapped
      const text = [
        TAG_INDEX_START,
        "- `cli` — One.",
        "- `cli` — Two that",
        "  wraps.",
        TAG_INDEX_END,
        "",
      ].join("\n");

      // When - syncing it
      const synced = sync(text, { records: [B] });

      // Then - the later one, kept as written
      expect(synced).toContain("\n- `cli` — Two that\n  wraps.\n  - [B]");
      expect(synced).not.toContain("One.");
    });

    test.each([
      {
        description: "a start marker alone",
        problem: "has a tag-index:start marker but no tag-index:end",
        text: `# D\n\n${TAG_INDEX_START}\n`,
      },
      {
        description: "an end marker alone",
        problem: "has a tag-index:end marker but no tag-index:start",
        text: `${TAG_INDEX_END}\n`,
      },
      {
        description: "two start markers",
        problem: "has 2 tag-index:start markers",
        text: `${TAG_INDEX_START}\n${TAG_INDEX_START}\n${TAG_INDEX_END}\n`,
      },
      {
        description: "the end before the start",
        problem: "has its tag-index:end marker before tag-index:start",
        text: `${TAG_INDEX_END}\n${TAG_INDEX_START}\n`,
      },
    ])("refuses $description", ({ problem, text }) => {
      // When - syncing an index with malformed markers
      const result = syncIndex({
        bundleDirs: BUNDLE_DIRS,
        doesExist: () => false,
        findIndex: listOnly([A]),
        indexPath: INDEX_PATH,
        records: [A],
        text,
      });

      // Then - refused, saying why
      expect(result).toStrictEqual({ isOk: false, problem });
    });
  });
});

describe("compareRecords", () => {
  test("ranks a record level with itself", () => {
    // Given/When/Then - the same record both ways, so a stable sort keeps it
    expect(compareRecords(B, B)).toBe(0);
  });

  test.each([
    { description: "a lower title", expected: -1, left: A, right: B },
    { description: "a higher title", expected: 1, left: B, right: A },
    {
      description: "the same title and a lower path",
      expected: -1,
      left: makeRecord({ path: "docs/decisions/a.md", title: "X" }),
      right: makeRecord({ path: "docs/decisions/b.md", title: "X" }),
    },
    {
      description: "the same title and a higher path",
      expected: 1,
      left: makeRecord({ path: "docs/decisions/b.md", title: "X" }),
      right: makeRecord({ path: "docs/decisions/a.md", title: "X" }),
    },
  ])("orders $description", ({ expected, left, right }) => {
    // Given/When/Then - the order by title, then by path
    expect(compareRecords(left, right)).toBe(expected);
  });

  test("keeps two lines for one record, each with a child, in order", () => {
    // Given - B listed twice, each line with its own note, around A and C
    const text =
      "- [C](c.md) - The third.\n- [B](b.md) - The second.\n  - First note.\n- [A](a.md) - The first.\n- [B](b.md) - The second.\n  - Second note.\n";

    // When - syncing it
    const synced = sync(text);

    // Then - the run sorted, the two B lines in the order written
    expect(synced).toBe(
      "- [A](a.md) - The first.\n- [B](b.md) - The second.\n  - First note.\n- [B](b.md) - The second.\n  - Second note.\n- [C](c.md) - The third.\n"
    );
  });
});
