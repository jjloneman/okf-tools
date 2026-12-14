import { describe, expect, test } from "vitest";

import { A, B, INDEX_PATH, listOnly, makeRecord, sync } from "#test/index-sync";

import { buildIndexLister } from "./index-nearest.ts";
import { findLinkedTarget } from "./index-read.ts";

describe("syncIndex", () => {
  describe("record lines", () => {
    test("rewrites each record line from its title and description", () => {
      // Given - record lines with stale titles and descriptions
      const text =
        "# Decisions\n\n- [Old A](a.md) - Old.\n- [Old B](b.md)\n- [C](c.md) - The third.\n";

      // When - syncing it
      const synced = sync(text);

      // Then - each line from its record's frontmatter
      expect(synced).toBe(
        "# Decisions\n\n- [A](a.md) - The first.\n- [B](b.md) - The second.\n- [C](c.md) - The third.\n"
      );
    });

    test("escapes the brackets and backslashes of a title", () => {
      // Given - a title that would end the link text
      const record = makeRecord({
        path: "docs/decisions/a.md",
        title: String.raw`Use [x] or \ y`,
      });

      // When - syncing its line
      const synced = sync("- [A](a.md)\n", { records: [record] });

      // Then - each escaped
      expect(synced).toBe(String.raw`- [Use \[x\] or \\ y](a.md)` + "\n");
    });

    test.each([
      {
        description: "no title, listed by its file name",
        expected: "- [a](a.md) - The first.\n",
        record: makeRecord({
          description: "The first.",
          path: "docs/decisions/a.md",
        }),
      },
      {
        description: "no description, with no separator",
        expected: "- [A](a.md)\n",
        record: makeRecord({ path: "docs/decisions/a.md", title: "A" }),
      },
      {
        description: "a blank description, with no separator",
        expected: "- [A](a.md)\n",
        record: makeRecord({
          description: " \n ",
          path: "docs/decisions/a.md",
          title: "A",
        }),
      },
      {
        description: "a description over lines, on one line",
        expected: "- [A](a.md) - The first, then more.\n",
        record: makeRecord({
          description: "  The first,\n\nthen more.\n",
          path: "docs/decisions/a.md",
          title: "A",
        }),
      },
    ])("writes a record with $description", ({ expected, record }) => {
      // Given - a line for the record
      const text = "- [Old](a.md) - Old.\n";

      // When - syncing it
      const synced = sync(text, { records: [record] });

      // Then - the line from what the record has
      expect(synced).toBe(expected);
    });

    test.each([
      { description: "a hyphen", separator: " - " },
      { description: "an em dash", separator: " — " },
      { description: "an en dash", separator: " – " },
      { description: "a spaced colon", separator: " : " },
      { description: "a colon", separator: ": " },
      { description: "tabs around a hyphen", separator: "\t-\t" },
    ])("keeps a line's separator: $description", ({ separator }) => {
      // Given - a line with that separator
      const text = `- [Old](a.md)${separator}Old.\n`;

      // When - syncing it
      const synced = sync(text, { records: [A] });

      // Then - the separator kept
      expect(synced).toBe(`- [A](a.md)${separator}The first.\n`);
    });

    test("keeps a line's bullet, indent, and target as written", () => {
      // Given - a starred, indented line whose target has a fragment
      const text = "  * [Old](./a.md#why) - Old.\n";

      // When - syncing it
      const synced = sync(text, { records: [A] });

      // Then - all three kept
      expect(synced).toBe("  * [A](./a.md#why) - The first.\n");
    });

    test.each([
      {
        description: "the later path first",
        text: "- [x](z.md)\n- [x](b.md)\n- [x](a.md)\n",
      },
      {
        description: "the earlier path first",
        text: "- [x](a.md)\n- [x](b.md)\n- [x](z.md)\n",
      },
    ])(
      "sorts a run by title ignoring case, then by path, with $description",
      ({ text }) => {
        // Given - titles that differ only in case, and one after them
        const records = [
          makeRecord({ path: "docs/decisions/z.md", title: "alpha" }),
          makeRecord({ path: "docs/decisions/b.md", title: "beta" }),
          makeRecord({ path: "docs/decisions/a.md", title: "Alpha" }),
        ];

        // When - syncing it
        const synced = sync(text, { records });

        // Then - by title, the tie by path
        expect(synced).toBe(
          "- [Alpha](a.md)\n- [alpha](z.md)\n- [beta](b.md)\n"
        );
      }
    );

    test("keeps each record under its own heading in a grouped index", () => {
      // Given - two runs under two headings, each out of order
      const text =
        "# Decisions\n\n## One\n\n- [x](c.md)\n- [x](a.md)\n\n## Two\n\n- [x](b.md)\n";

      // When - syncing it
      const synced = sync(text);

      // Then - each run sorted in place
      expect(synced).toBe(
        "# Decisions\n\n## One\n\n- [A](a.md) - The first.\n- [C](c.md) - The third.\n\n## Two\n\n- [B](b.md) - The second.\n"
      );
    });

    test("rewrites a line for a record outside its scope, but adds none", () => {
      // Given - an index that lists a record another index scopes
      const text = "# Decisions\n\n- [Old](b.md)\n";

      // When - syncing it with only b in scope
      const synced = sync(text, { findIndex: listOnly([B]), records: [A, B] });

      // Then - b's line rewritten, a not added
      expect(synced).toBe("# Decisions\n\n- [B](b.md) - The second.\n");
    });

    test("moves the lines indented under an item with it", () => {
      // Given - an item with lines under it, sorted after one without
      const text =
        "- [x](b.md)\n  - A note on b.\n    more on b\n- [x](a.md)\n\nAfter.\n";

      // When - syncing it
      const synced = sync(text, { records: [A, B] });

      // Then - the notes follow b
      expect(synced).toBe(
        "- [A](a.md) - The first.\n- [B](b.md) - The second.\n  - A note on b.\n    more on b\n\nAfter.\n"
      );
    });

    test("ends a run as its last line did", () => {
      // Given - a run that ends the file with no line break, after a note
      const text = "- [x](b.md)\n  - A note.";

      // When - syncing it
      const synced = sync(text, { records: [B] });

      // Then - still no final line break
      expect(synced).toBe("- [B](b.md) - The second.\n  - A note.");
    });
  });

  describe("links", () => {
    test.each([
      { description: "a URL", line: "- [Site](https://example.com/a.md)" },
      { description: "a mailto link", line: "- [Mail](mailto:a@example.com)" },
      {
        description: "a path from the bundle root that climbs out of it",
        line: "- [Abs](/../x.md)",
      },
      {
        description: "a protocol-relative URL",
        line: "- [Abs](//example.com/x.md)",
      },
      { description: "a bare fragment", line: "- [Here](#section)" },
      { description: "a bare query", line: "- [Query](?q=1)" },
      {
        description: "a path that climbs out of the repo",
        line: "- [Up](../../../x.md)",
      },
      {
        description: "a path that climbs to the repo's parent",
        line: "- [Up](../../..)",
      },
      { description: "a file that isn't Markdown", line: "- [Text](x.txt)" },
      {
        description: "a missing Markdown file outside the index's folder",
        line: "- [Other](../other/x.md)",
      },
      { description: "a link that isn't first", line: "- See [A](a.md)." },
      {
        description: "a missing file ending in an upper-case .MD",
        line: "- [Old](old.MD)",
      },
      {
        description: "a missing index.md below, which is never a record",
        line: "- [Archive](archive/index.md)",
      },
      {
        description: "a missing log.md, which is never a record",
        line: "- [Log](log.md)",
      },
      { description: "a nested item", line: "    - [A](x.md)" },
      { description: "an unclosed link", line: "- [A](a.md" },
    ])("keeps a line linking to $description", ({ line }) => {
      // Given - that line, and a record line after it
      const text = `${line}\n\n- [Old](a.md)\n`;

      // When - syncing it
      const synced = sync(text, { records: [A] });

      // Then - the line kept as written
      expect(synced).toBe(`${line}\n\n- [A](a.md) - The first.\n`);
    });

    test("reads a path with a leading / from the bundle root", () => {
      // Given - a record line linking from the bundle root (§6)
      const text = "- [Old](/a.md)\n";

      // When - syncing it
      const synced = sync(text, { records: [A] });

      // Then - the record's line rewritten, its link kept from the root
      expect(synced).toBe("- [A](/a.md) - The first.\n");
    });

    test("drops a line whose leading / names a gone record", () => {
      // Given - a line linking a gone record from the bundle root
      const text = "- [Old](/x.md)\n\n- [A](a.md)\n";

      // When - syncing it
      const synced = sync(text, { records: [A] });

      // Then - the gone line dropped
      expect(synced).toBe("\n- [A](a.md) - The first.\n");
    });

    test("keeps a line linking to a Markdown file that exists", () => {
      // Given - a link to a file on disk that isn't a record
      const text = "- [Notes](notes.md) - Kept.\n";

      // When - syncing it, with the file on disk
      const synced = sync(text, {
        doesExist: (filePath) => filePath === "docs/decisions/notes.md",
        records: [],
      });

      // Then - kept
      expect(synced).toBe(text);
    });

    test("drops a line whose record is gone", () => {
      // Given - a line for a record no longer on disk, between two others
      const text = "- [A](a.md)\n- [Gone](gone.md) - x\n- [B](b.md)\n";

      // When - syncing it
      const synced = sync(text, { records: [A, B] });

      // Then - only the gone one dropped
      expect(synced).toBe(
        "- [A](a.md) - The first.\n- [B](b.md) - The second.\n"
      );
    });

    test("keeps a gone record's line when lines are written under it", () => {
      // Given - a gone record's line with a note under it
      const text =
        "- [A](a.md)\n- [Gone](gone.md) - x\n  - A note.\n- [B](b.md)\n";

      // When - syncing it
      const synced = sync(text, { records: [A, B] });

      // Then - the gone line and its note as written, the others synced
      expect(synced).toBe(
        "- [A](a.md) - The first.\n- [Gone](gone.md) - x\n  - A note.\n- [B](b.md) - The second.\n"
      );
    });

    test("drops a run whose every record is gone", () => {
      // Given - a run of gone records under a heading
      const text =
        "# Decisions\n\n- [Gone](gone.md)\n- [Old](sub/old.md)\n\nText.\n";

      // When - syncing it with no records
      const synced = sync(text, { records: [] });

      // Then - the run gone, the lines around it kept
      expect(synced).toBe("# Decisions\n\n\nText.\n");
    });

    test.each([
      {
        description: "a subfolder with its own index.md",
        line: "- [Old](archive/old.md) - x",
      },
      {
        description: "a folder under one with its own index.md",
        line: "- [Old](archive/2025/old.md) - x",
      },
    ])(
      "keeps a gone link in $description, which that index lists",
      ({ line }) => {
        // Given - the gone line, a record line after it, and both indexes
        const text = `${line}\n\n- [Old](a.md)\n`;
        const findIndex = buildIndexLister({
          bundleDirs: ["docs/decisions"],
          excludeGlobs: [],
          indexPaths: [INDEX_PATH, "docs/decisions/archive/index.md"],
        });

        // When - syncing it
        const synced = sync(text, { findIndex, records: [A] });

        // Then - the gone line kept as written
        expect(synced).toBe(`${line}\n\n- [A](a.md) - The first.\n`);
      }
    );

    test("drops a gone link in a subfolder with no index.md of its own", () => {
      // Given - a gone record two folders down, no index.md between
      const text = "- [Old](archive/2025/old.md) - x\n- [A](a.md)\n";

      // When - syncing it
      const synced = sync(text, { records: [A] });

      // Then - the gone one dropped, since this index would list it
      expect(synced).toBe("- [A](a.md) - The first.\n");
    });

    test("probes each gone path once", () => {
      // Given - two lines linking the same gone file, and a counting probe
      const text = "- [X](archive/x.md)\n- [X](archive/x.md)\n- [A](a.md)\n";
      const probed: string[] = [];

      // When - syncing it
      const synced = sync(text, {
        doesExist: (filePath) => {
          probed.push(filePath);

          return false;
        },
        records: [A],
      });

      // Then - both dropped, and the gone file probed once
      expect({
        probed: probed.filter((p) => p.endsWith("archive/x.md")),
        synced,
      }).toStrictEqual({
        probed: ["docs/decisions/archive/x.md"],
        synced: "- [A](a.md) - The first.\n",
      });
    });

    test("drops a gone record anywhere in a root index", () => {
      // Given - a root index linking to a gone record in a folder
      const text =
        "# Root\n\n- [Gone](docs/gone.md)\n- [Other](https://x.test)\n";

      // When - syncing it
      const synced = sync(text, { indexPath: "index.md", records: [] });

      // Then - the gone one dropped
      expect(synced).toBe("# Root\n\n- [Other](https://x.test)\n");
    });

    test.each([
      {
        description: "an angle-bracket target, written bare and encoded",
        expected: "my%20record.md",
        path: "docs/decisions/my record.md",
        target: "<my record.md>",
      },
      {
        description: "a percent-encoded target",
        path: "docs/decisions/my record.md",
        target: "my%20record.md",
      },
      {
        description: "a malformed percent-encoding, read as written",
        path: "docs/decisions/100%.md",
        target: "100%.md",
      },
    ])("finds the record behind $description", (row) => {
      const { expected = row.target, path, target } = row;

      // Given - a record linked that way
      const record = makeRecord({ path, title: "Mine" });

      // When - syncing its line
      const synced = sync(`- [Old](${target})\n`, { records: [record] });

      // Then - rewritten, the target as written, or as §6 writes it
      expect(synced).toBe(`- [Mine](${expected})\n`);
    });

    test("reads a tag index that a byte order mark opens", () => {
      // Given - a byte order mark after the frontmatter, before the tag index
      const frontmatter = '---\nokf_version: "0.3"\n---\n';
      const tagIndex = "<!-- tag-index:start -->\n<!-- tag-index:end -->\n";
      const body = `${tagIndex}- [A](a.md) - The first.\n`;
      const text = `${frontmatter}\uFEFF${body}`;

      // When - syncing it, then syncing the result again
      const synced = sync(text, { records: [A] });
      const resynced = sync(synced, { records: [A] });

      // Then - as without the mark, which is kept, and the record listed once
      const plain = sync(`${frontmatter}${body}`, { records: [A] });

      expect(synced).toBe(plain.replace(frontmatter, `${frontmatter}\uFEFF`));
      expect(resynced).toBe(synced);
      expect(synced.match(/\[A\]\(a\.md\) - The first\./gu)).toHaveLength(1);
    });
  });
});

describe("findLinkedTarget", () => {
  test.each([
    { description: "a bullet", expected: 6, line: "- [A](a.md) - About A." },
    { description: "a nested bullet", expected: 8, line: "  * [A](a.md)" },
    { description: "a numbered item", expected: 7, line: "1. [A](a.md)" },
    {
      description: "link text with an escaped bracket",
      expected: 8,
      line: String.raw`- [A\]](a.md)`,
    },
    { description: "an angled target", expected: 6, line: "- [A](<a b.md>)" },
  ])("finds where the target starts in $description", ({ expected, line }) => {
    // When/Then - the offset of the target, as written
    expect(findLinkedTarget(line)).toBe(expected);
  });

  test.each([
    { description: "a prose line", line: "See [A](a.md)." },
    { description: "a list item opening with text", line: "- See [A](a.md)" },
    { description: "a heading", line: "# [A](a.md)" },
  ])("finds no target on $description", ({ line }) => {
    // When/Then - no record line
    expect(findLinkedTarget(line)).toBeUndefined();
  });
});
