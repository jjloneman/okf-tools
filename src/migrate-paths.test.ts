import { describe, expect, test } from "vitest";

import {
  ANCHORS_MESSAGE,
  planRecord,
  RECORD_PATH,
  recordNote,
  recordText,
} from "#test/migrate-plan";

describe("planBundle, on a record's path fields", () => {
  test("refuses a record whose rewritten path is anchored", () => {
    // Given - a path an alias repeats, so rewriting it would reach the alias
    const text = recordText({
      frontmatter: ["resource: &r a.md", "computation: *r"],
    });

    // When - planning it
    const { notes, plan } = planRecord({ text });

    // Then - refused, leaving it for a person
    expect(plan.state).toBe("refused");
    expect(notes).toStrictEqual([
      { filePath: RECORD_PATH, level: "blocked", message: ANCHORS_MESSAGE },
    ]);
  });

  test("quotes a rewritten path YAML would read as something else", () => {
    // Given - a path to a file named `null` beside the record
    const text = recordText({ frontmatter: ["resource: guides/null"] });

    // When - planning it
    const { after } = planRecord({
      extraFiles: ["docs/kb/guides/null"],
      text,
    });

    // Then - quoted, so no reader takes it for a null
    expect(after).toBe(recordText({ frontmatter: ['resource: "null"'] }));
  });

  test("rewrites every path field that names a file only from the root", () => {
    // Given - a record in a folder with each path field written from the root
    const text = recordText({
      frontmatter: [
        "type: Decision",
        "resource: a.md",
        'computation: "guides/c.md"',
        "superseded_by: 'notes/d.md'",
        "sources:",
        "  - resource: notes/d.md",
        "    title: D",
        "  - a plain citation",
        "executor: { resource: a.md }",
        "attester:",
        "  resource: guides/c.md",
        "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
        "verified: { by: human:jjloneman, at: 2026-10-02T13:30:00Z }",
      ],
    });

    // When - planning it
    const { after, notes, plan } = planRecord({ text });

    // Then - each rewritten from the record's folder, in its own quoting
    expect(plan.state).toBe("migrate");
    expect(notes).toStrictEqual([]);
    expect(after).toBe(
      recordText({
        frontmatter: [
          "type: Decision",
          "resource: ../a.md",
          'computation: "c.md"',
          "superseded_by: '../notes/d.md'",
          "sources:",
          "  - resource: ../notes/d.md",
          "    title: D",
          "  - a plain citation",
          "executor: { resource: ../a.md }",
          "attester:",
          "  resource: c.md",
          "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
          "verified: { by: human:jjloneman, at: 2026-10-02T13:30:00Z }",
        ],
      })
    );
  });

  test.each([
    {
      description: "a sources mapping",
      expected: ["sources:", "  resource: ../a.md"],
      frontmatter: ["sources:", "  resource: a.md"],
    },
    {
      description: "a single-quoted path with an apostrophe",
      expected: ["resource: '../notes/it''s.md'"],
      frontmatter: ["resource: 'notes/it''s.md'"],
    },
    {
      description: "a plain path that needs quoting once rewritten",
      expected: ['resource: "../notes/my c.md"'],
      frontmatter: ["resource: notes/my c.md"],
    },
    {
      description: "a folder",
      expected: ["resource: ."],
      frontmatter: ["resource: guides"],
    },
    {
      description: "a folder with a trailing slash",
      expected: ["resource: ./"],
      frontmatter: ["resource: guides/"],
    },
    {
      description: "a percent-encoded path",
      expected: ["resource: ../notes/my%20c.md"],
      frontmatter: ["resource: notes/my%20c.md"],
    },
  ])("rewrites $description", ({ expected, frontmatter }) => {
    // Given/When - a record with that path field
    const { after, notes } = planRecord({ text: recordText({ frontmatter }) });

    // Then - rewritten from the record's folder
    expect(notes).toStrictEqual([]);
    expect(after).toBe(recordText({ frontmatter: expected }));
  });

  test.each([
    { description: "a path from its own folder", value: "c.md" },
    { description: "a ./ path", value: "./c.md" },
    { description: "a ../ path", value: "../a.md" },
    { description: "a path from the repo root", value: "/docs/kb/a.md" },
    { description: "a URL", value: "https://example.com/a.md" },
    { description: "an empty path", value: '""' },
    { description: "a scope descriptor", value: "the whole bundle" },
    { description: "the bundle's parent", value: ".." },
    { description: "executor as text", key: "executor", value: "a.md" },
    {
      description: "a list of sources as text",
      key: "sources",
      value: "[a.md]",
    },
    { description: "a field that isn't text", value: "[a.md]" },
  ])("leaves $description alone", ({ key = "resource", value }) => {
    // Given/When - a path field that needs no rewrite
    const { after, notes } = planRecord({
      text: recordText({ frontmatter: [`${key}: ${value}`] }),
    });

    // Then - no change, and nothing to look at
    expect(after).toBeUndefined();
    expect(notes).toStrictEqual([]);
  });

  test.each([
    { description: "a path that names no file", value: "gone.md" },
    { description: "a path out of the bundle", value: "x/../../out.md" },
  ])("asks a person to look at $description", ({ value }) => {
    // Given/When - a path that resolves to no file in the bundle
    const { after, notes, plan } = planRecord({
      extraFiles: ["docs/out.md"],
      text: recordText({ frontmatter: [`resource: ${value}`] }),
    });

    // Then - a note, and the bundle still migrates
    expect(plan.state).toBe("migrate");
    expect(after).toBeUndefined();
    expect(notes).toStrictEqual([
      recordNote("check")(
        `resource ${JSON.stringify(value)} names no file under either rule`
      ),
    ]);
  });

  test("reads a malformed percent-encoding as written", () => {
    // Given/When - a path that can't be decoded, naming a file as written
    const { after } = planRecord({
      extraFiles: ["docs/kb/notes/100%.md"],
      text: recordText({ frontmatter: ["resource: notes/100%.md"] }),
    });

    // Then - rewritten all the same
    expect(after).toBe(
      recordText({ frontmatter: ["resource: ../notes/100%.md"] })
    );
  });

  test("refuses the bundle over a path that names two files", () => {
    // Given/When - a path naming one file from the root, another from its folder
    const { notes, plan } = planRecord({
      extraFiles: ["docs/kb/c.md"],
      text: recordText({ frontmatter: ["resource: c.md"] }),
    });

    // Then - the whole bundle refused, saying which files
    expect(plan.state).toBe("refused");
    expect(plan.changes).toStrictEqual([]);
    expect(notes).toStrictEqual([
      recordNote("blocked")(
        'resource "c.md" names docs/kb/c.md from the bundle root but docs/kb/guides/c.md from its own folder; point it at one by hand'
      ),
    ]);
  });

  test("refuses the bundle over a block scalar that needs a rewrite", () => {
    // Given/When - a path field written as a block scalar
    const { notes, plan } = planRecord({
      text: recordText({ frontmatter: ["resource: |-", "  a.md"] }),
    });

    // Then - refused, saying what to write by hand
    expect(plan.state).toBe("refused");
    expect(notes).toStrictEqual([
      recordNote("blocked")(
        'resource "a.md" names a file only from the bundle root, in a block scalar okf migrate doesn\'t rewrite; change it to "../a.md" by hand'
      ),
    ]);
  });

  test("refuses a rewrite that would leave the frontmatter invalid", () => {
    // Given/When - a record whose frontmatter is already invalid YAML
    const { notes, plan } = planRecord({
      text: recordText({ frontmatter: ["resource: a.md", "resource: b.md"] }),
    });

    // Then - refused, with its other notes dropped
    expect(plan.state).toBe("refused");
    expect(notes).toStrictEqual([
      recordNote("blocked")(
        "can't be migrated: the edit wouldn't leave the frontmatter as valid YAML meaning only what's intended"
      ),
    ]);
  });
});

describe("planBundle, on a record's links", () => {
  test("rewrites each kind of link that names a file only from the root", () => {
    // Given - inline links, an image, an angle target, and a definition
    const body = [
      "",
      'See [A](a.md), [C](guides/c.md#usage "C"), and ![D](notes/d.md?raw).',
      "Also [mine](<notes/my c.md>) and [ref][r].",
      "",
      "[r]: notes/d.md",
      "",
    ].join("\n");
    const text = recordText({ body, frontmatter: ["type: Decision"] });

    // When - planning it
    const { after, notes } = planRecord({ text });

    // Then - each target rewritten, its fragment and query kept
    expect(notes).toStrictEqual([]);
    expect(after).toBe(
      recordText({
        body: [
          "",
          'See [A](../a.md), [C](c.md#usage "C"), and ![D](../notes/d.md?raw).',
          "Also [mine](<../notes/my c.md>) and [ref][r].",
          "",
          "[r]: ../notes/d.md",
          "",
        ].join("\n"),
        frontmatter: ["type: Decision"],
      })
    );
  });

  test("leaves links in code, escaped, or already relative alone", () => {
    // Given - links that aren't the body's own, or need no rewrite
    const body = [
      "",
      "`[A](a.md)` and ``[B](a.md)``",
      "```md",
      "[C](a.md)",
      "```",
      "\\[D\\](a.md), [E](../a.md), [F](c.md), [G](#top), [H](https://x.org)",
      "",
    ].join("\n");

    // When - planning it
    const { after, notes } = planRecord({
      text: recordText({ body, frontmatter: ["type: Decision"] }),
    });

    // Then - nothing changed
    expect(after).toBeUndefined();
    expect(notes).toStrictEqual([]);
  });

  test("asks a person to look at a link that names no file", () => {
    // Given/When - a link that resolves under neither rule
    const { notes, plan } = planRecord({
      text: recordText({
        body: "\n[Gone](gone.md#x)\n",
        frontmatter: ["type: Decision"],
      }),
    });

    // Then - a note, and the bundle still migrates
    expect(plan.state).toBe("migrate");
    expect(notes).toStrictEqual([
      recordNote("check")(
        "links to gone.md#x, which names no file under either rule"
      ),
    ]);
  });

  test("keeps a link that names a file from its own folder", () => {
    // Given/When - a link naming one file from the root, another from its
    // folder, which v0.2 read it from too
    const { after, notes, plan } = planRecord({
      extraFiles: ["docs/kb/c.md"],
      text: recordText({
        body: "\n[C](<c.md>)\n",
        frontmatter: ["type: Decision"],
      }),
    });

    // Then - kept, with nothing to report
    expect(plan.state).toBe("migrate");
    expect(after).toBeUndefined();
    expect(notes).toStrictEqual([]);
  });

  test("rewrites a path field and a link in the same record", () => {
    // Given - both
    const text = recordText({
      body: "\n[A](a.md)\n",
      frontmatter: ["resource: a.md"],
    });

    // When - planning it
    const { after } = planRecord({ text });

    // Then - both rewritten
    expect(after).toBe(
      recordText({
        body: "\n[A](../a.md)\n",
        frontmatter: ["resource: ../a.md"],
      })
    );
  });
});
