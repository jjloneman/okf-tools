import { describe, expect, test } from "vitest";

import {
  INDEX_PATH,
  planIndex,
  planRecord,
  planRecords,
  recordNote,
  recordText,
} from "#test/migrate-plan";

describe("planBundle, on review fixes", () => {
  test("never reads a footnote as a link reference", () => {
    // Given/When - a footnote whose text opens with a root file's path
    const text = recordText({
      body: "\nSee it.[^a]\n\n[^a]: a.md explains it.\n",
      frontmatter: ["type: Decision"],
    });
    const { after, notes } = planRecord({ text });

    // Then - left as written, with nothing to report
    expect(after).toBeUndefined();
    expect(notes).toStrictEqual([]);
  });

  test("rewrites a path field with a fragment, keeping it", () => {
    // Given/When - a path field naming a root file's section
    const { after } = planRecord({
      text: recordText({ frontmatter: ["superseded_by: notes/d.md#v2"] }),
    });

    // Then - rewritten from the record's folder, fragment kept, and quoted
    expect(after).toBe(
      recordText({ frontmatter: ['superseded_by: "../notes/d.md#v2"'] })
    );
  });

  test("keeps inline code in a filled-in title and description", () => {
    // Given/When - a heading and paragraph holding inline code
    const plan = planIndex(
      '---\nokf_version: "0.2"\n---\n# The `okf` notes\n\n[Records](https://example.com/r) `okf` keeps.\n'
    );

    // Then - both filled in as written
    expect(plan.notes).toStrictEqual([
      {
        filePath: INDEX_PATH,
        level: "filled",
        message: 'title filled in as "The `okf` notes"',
      },
      {
        filePath: INDEX_PATH,
        level: "filled",
        message:
          'description filled in as "[Records](https://example.com/r) `okf` keeps."',
      },
    ]);
  });
});

describe("planBundle, on pass C fixes", () => {
  test("takes no description from past a fenced block", () => {
    // Given/When - a heading followed by fenced code, then a paragraph
    const plan = planIndex(
      '---\nokf_version: "0.2"\ntitle: K\n---\n# K\n\n```sh\nokf index\n```\n\nLater text.\n'
    );

    // Then - asked for, not taken from the later paragraph
    expect(plan.notes).toStrictEqual([
      {
        filePath: INDEX_PATH,
        level: "check",
        message:
          "has no paragraph after its first heading to take a description from; add description to its frontmatter by hand",
      },
    ]);
  });

  test("keeps a line of only inline code in a description", () => {
    // Given/When - a paragraph whose first line is only inline code
    const plan = planIndex(
      '---\nokf_version: "0.2"\ntitle: K\n---\n# K\n`okf`\nkeeps the records.\n'
    );

    // Then - the whole paragraph
    expect(plan.notes).toStrictEqual([
      {
        filePath: INDEX_PATH,
        level: "filled",
        message: 'description filled in as "`okf` keeps the records."',
      },
    ]);
  });

  test("reads a bare . as its own folder, under both rules", () => {
    // Given/When - a path field naming its own folder
    const { after, notes } = planRecord({
      text: recordText({ frontmatter: ["resource: ."] }),
    });

    // Then - kept, with nothing to report
    expect(after).toBeUndefined();
    expect(notes).toStrictEqual([]);
  });
});

describe("planBundle, on v0.1 keys a 0.3 bundle gets no fallback for", () => {
  test.each([
    {
      description: "a v0.1 timestamp without generated",
      frontmatter: ["timestamp: 2026-01-01T00:00:00Z"],
      notes: [
        "has a v0.1 `timestamp`, which readers stop falling back to once the bundle declares 0.3 (§12.1); move it into `generated` by hand",
      ],
    },
    {
      body: "\n# Citations\n\n- A book.\n",
      description: "a v0.1 citations list without sources",
      frontmatter: ["type: Decision"],
      notes: [
        "has a v0.1 `# Citations` list, which readers stop falling back to once the bundle declares 0.3 (§12.1); move it into `sources` by hand",
      ],
    },
    {
      description: "a timestamp beside generated",
      frontmatter: [
        "timestamp: 2026-01-01T00:00:00Z",
        "generated: { by: x/1, at: 2026-01-01T00:00:00Z }",
      ],
      notes: [],
    },
    {
      body: "\n# Citations\n",
      description: "a citations heading beside sources",
      frontmatter: ["sources: [{ title: A book }]"],
      notes: [],
    },
    {
      body: "\n```\n# Citations\n```\n",
      description: "a citations heading in code",
      frontmatter: ["type: Decision"],
      notes: [],
    },
  ])("reports $description", ({ body, frontmatter, notes }) => {
    // Given/When - a record in a folder
    const { notes: planned } = planRecord({
      text: recordText({ body, frontmatter }),
    });

    // Then - the notes, if any
    expect(planned).toStrictEqual(notes.map(recordNote("check")));
  });

  test("reports a v0.1 record at the bundle root, but never rewrites it", () => {
    // Given - a record at the bundle root with a path and a link
    const text = recordText({
      body: "\n[C](guides/c.md)\n",
      frontmatter: ["resource: guides/c.md", "timestamp: 2026-01-01T00:00:00Z"],
    });

    // When - planning it
    const plan = planRecords({
      records: [{ filePath: "docs/kb/a.md", text }],
    });

    // Then - only the index changes, with a note on the record
    expect(plan.changes.map((change) => change.filePath)).toStrictEqual([
      INDEX_PATH,
    ]);

    expect(plan.notes).toStrictEqual([
      {
        filePath: "docs/kb/a.md",
        level: "check",
        message:
          "has a v0.1 `timestamp`, which readers stop falling back to once the bundle declares 0.3 (§12.1); move it into `generated` by hand",
      },
    ]);
  });

  test("rewrites the links of a file with no frontmatter", () => {
    // Given/When - a folder's file, such as its log.md, with no frontmatter
    const { after } = planRecord({ text: "# B\n\n[A](a.md)\n" });

    // Then - its link rewritten
    expect(after).toBe("# B\n\n[A](../a.md)\n");
  });
});
