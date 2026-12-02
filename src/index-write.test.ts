import { describe, expect, test } from "vitest";

import { A, B, C, INDEX_PATH, makeRecord, sync } from "#test/index-sync";

import { syncIndex } from "./index-sync.ts";
import { TAG_INDEX_END, TAG_INDEX_START } from "./index-write.ts";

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
        expected: "- [Mine](<my record.md>)\n",
        path: "docs/decisions/my record.md",
      },
      {
        description: "a parenthesis",
        expected: "- [Mine](<a(1).md>)\n",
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
  });

  describe("tag index", () => {
    test("lists each tag with its meaning and records, sorted", () => {
      // Given - a tag index with meanings, a tag no record carries, and one with none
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
      const synced = sync(text, { records: [B, scoped], scoped: [scoped] });

      // Then - only the scoped one, its title escaped, its target bracketed
      expect(synced).toBe(
        `${TAG_INDEX_START}\n\n- \`cli\`\n  - [\\[Draft\\] X](<sub dir/x.md>)\n\n${TAG_INDEX_END}\n\n- [\\[Draft\\] X](<sub dir/x.md>)\n`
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
        doesExist: () => false,
        indexPath: INDEX_PATH,
        records: [A],
        scoped: [A],
        text,
      });

      // Then - refused, saying why
      expect(result).toStrictEqual({ isOk: false, problem });
    });
  });
});
