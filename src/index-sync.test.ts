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

import { toPathKey } from "./git.ts";
import { findIndexDrift } from "./index-sync.ts";
import { TAG_INDEX_END, TAG_INDEX_START } from "./index-write.ts";

/** A record's name composed (NFC), as git on macOS prints it. */
const COMPOSED_NAME = "café.md";

/** The same name decomposed (NFD), as some tools write it. */
const DECOMPOSED_NAME = "café.md";

/** The decomposed name's path from the repo root. */
const DECOMPOSED_PATH = `docs/decisions/${DECOMPOSED_NAME}`;

/** A record whose name has a composed letter. */
const CAFE = makeRecord({
  description: "Kept.",
  path: `docs/decisions/${COMPOSED_NAME}`,
  title: "Café",
});

/**
 * Find a path in either Unicode form, as macOS does.
 *
 * @param filePath - The path from the repo root.
 */
function findEitherForm(filePath: string): boolean {
  return toPathKey(filePath) === CAFE.path;
}

describe("syncIndex", () => {
  describe("review fixes", () => {
    test("adds a record at the first run's indent", () => {
      // Given - a run nested under a group line
      const text = "- Group\n  - [B](b.md) - The second.\n";

      // When - syncing with a missing record
      const synced = sync(text, { records: [A, B] });

      // Then - the new line nested beside the others
      expect(synced).toBe(
        "- Group\n  - [A](a.md) - The first.\n  - [B](b.md) - The second.\n"
      );
    });

    test("lists a record again when the only link to it is gone in its case", () => {
      // Given - a link spelled in another case that a case-sensitive disk lacks
      const text = "# Decisions\n\n- [Old](A.md)\n";

      // When - syncing with no such file on disk
      const synced = sync(text, { records: [A] });

      // Then - the gone line dropped and the record listed, the blank line
      // the gone run sat before kept
      expect(synced).toBe("# Decisions\n\n- [A](a.md) - The first.\n\n");
    });

    test("lists a record that another line names only in another case", () => {
      // Given - a link to a file that differs from the record only in case
      const text = "# Decisions\n\n- [Other](A.md)\n";

      // When - syncing with that file on disk too
      const synced = sync(text, { doesExist: () => true, records: [A] });

      // Then - paths are case-sensitive (§6), so the record gets its own line
      expect(synced).toBe(
        "# Decisions\n\n- [A](a.md) - The first.\n\n- [Other](A.md)\n"
      );
    });

    test("leaves a fence opened under a record line as written", () => {
      // Given - a record line with fenced code under it, and a link in the code
      const text =
        "- [A](a.md)\n  ```md\n\n  - [B](b.md) - old\n  ```\n\n- [C](c.md)\n";

      // When - syncing it
      const synced = sync(text, {
        findIndex: listOnly([A, C]),
        records: [A, B, C],
      });

      // Then - the code as written, the lines outside it synced
      expect(synced).toBe(
        "- [A](a.md) - The first.\n  ```md\n\n  - [B](b.md) - old\n  ```\n\n- [C](c.md) - The third.\n"
      );
    });

    test("writes a title over lines on one line, and keeps it there", () => {
      // Given - a record whose title holds line breaks
      const record = makeRecord({
        description: "Folded.",
        path: "docs/decisions/a.md",
        title: "Line one\n  line two\n",
      });

      // When - syncing twice
      const once = sync("# Decisions\n", { records: [record] });
      const twice = sync(once, { records: [record] });

      // Then - one line, unchanged by the second sync
      expect(once).toBe(
        "# Decisions\n\n- [Line one line two](a.md) - Folded.\n"
      );

      expect(twice).toBe(once);
    });

    test("encodes a file name's percent sign, hash, and question mark", () => {
      // Given - a record whose file name holds all three
      const record = makeRecord({
        path: "docs/decisions/c#%?.md",
        title: "Odd",
      });

      // When - syncing twice
      const once = sync("# Decisions\n", { records: [record] });
      const twice = sync(once, { records: [record] });

      // Then - a target that reads back as the record, listed once
      expect(once).toBe("# Decisions\n\n- [Odd](c%23%25%3F.md)\n");
      expect(twice).toBe(once);
    });

    test("ignores tag-index markers quoted in fenced code", () => {
      // Given - an example of the markers in a fence, then the real ones
      const fenced = `\`\`\`md\n${TAG_INDEX_START}\n${TAG_INDEX_END}\n\`\`\``;
      const text = `# Decisions\n\n- [A](a.md) - The first.\n\n${fenced}\n\n${TAG_INDEX_START}\n${TAG_INDEX_END}\n`;

      // When - syncing a record with tags
      const synced = sync(text, { records: [A] });

      // Then - the example as written, and only the real tag index filled
      expect(synced).toBe(
        `# Decisions\n\n- [A](a.md) - The first.\n\n${fenced}\n\n${TAG_INDEX_START}\n\n- \`api\`\n  - [A](a.md)\n- \`cli\`\n  - [A](a.md)\n\n${TAG_INDEX_END}\n`
      );
    });

    test.each([
      {
        description: "nested deep under another item",
        line: "- Group\n    - [Old](a.md)",
      },
      { description: "in a numbered list", line: "1. [Old](a.md)" },
    ])("adds no second line for a record linked $description", ({ line }) => {
      // Given - an index linking a record in a form that isn't a record line
      const text = `# Decisions\n\n${line}\n`;

      // When - syncing with that record in scope
      const synced = sync(text, { doesExist: () => true, records: [A] });

      // Then - the index as written
      expect(synced).toBe(text);
    });
  });

  describe("Unicode forms", () => {
    test("reads a decomposed link as its record where the disk finds it", () => {
      // Given - a decomposed link to a composed record, as macOS finds it
      const text = `# Decisions\n\n- [Old](${DECOMPOSED_NAME})\n`;

      // When - syncing it, then syncing the result
      const synced = sync(text, { doesExist: findEitherForm, records: [CAFE] });
      const again = sync(synced, {
        doesExist: findEitherForm,
        records: [CAFE],
      });

      // Then - one line, spelled as the record, and nothing left to change
      expect(synced).toBe(
        `# Decisions\n\n- [Café](${COMPOSED_NAME}) - Kept.\n`
      );

      expect(again).toBe(synced);
    });

    test("lists the record again where the disk keeps both forms apart", () => {
      // Given - a decomposed link, which a disk such as Linux's lacks
      const text = `# Decisions\n\n- [Old](${DECOMPOSED_NAME})\n`;

      // When - syncing it
      const synced = sync(text, {
        doesExist: (filePath) => filePath === CAFE.path,
        records: [CAFE],
      });

      // Then - the gone line dropped and the record listed as spelled
      expect(synced).toBe(
        `# Decisions\n\n- [Café](${COMPOSED_NAME}) - Kept.\n\n`
      );
    });

    test.each([
      {
        description: "percent-encoded, with a fragment",
        target: `${encodeURIComponent(DECOMPOSED_NAME)}#top`,
        written: `${COMPOSED_NAME}#top`,
      },
      {
        description: "in angle brackets, with a fragment a bare one can't hold",
        target: `<${DECOMPOSED_NAME}#a b>`,
        written: `<${COMPOSED_NAME}#a b>`,
      },
      {
        description: "from the bundle root",
        target: `/${DECOMPOSED_NAME}`,
        written: `/${COMPOSED_NAME}`,
      },
      {
        description: "with a leading ./",
        target: `./${DECOMPOSED_NAME}`,
        written: `./${COMPOSED_NAME}`,
      },
      {
        description: "through its folder's parent",
        target: `../decisions/${DECOMPOSED_NAME}`,
        written: `../decisions/${COMPOSED_NAME}`,
      },
    ])(
      "spells a decomposed link $description as its record",
      ({ target, written }) => {
        // Given - a decomposed link with a suffix
        const text = `- [Old](${target})\n`;

        // When - syncing it, as macOS finds it
        const synced = sync(text, {
          doesExist: findEitherForm,
          records: [CAFE],
        });

        // Then - the record's spelling, the suffix kept
        expect(synced).toBe(`- [Café](${written}) - Kept.\n`);
      }
    );

    test("lists a record a nested line links decomposed, on every disk", () => {
      // Given - a decomposed link that isn't a record line, so it's never
      // rewritten
      const text = `# Decisions\n\n- Group\n    - [Old](${DECOMPOSED_NAME})\n`;

      // When - syncing it as macOS finds it, and as Linux does
      const mac = sync(text, { doesExist: findEitherForm, records: [CAFE] });
      const linux = sync(text, {
        doesExist: (filePath) => filePath === CAFE.path,
        records: [CAFE],
      });

      // Then - the record gets its own line on both, the nested one kept
      expect(mac).toBe(
        `# Decisions\n\n- [Café](${COMPOSED_NAME}) - Kept.\n\n- Group\n    - [Old](${DECOMPOSED_NAME})\n`
      );

      expect(linux).toBe(mac);
    });

    test("spells a composed link as a record git holds decomposed", () => {
      // Given - a record whose path is decomposed, linked composed
      const record = { ...CAFE, path: DECOMPOSED_PATH };
      const text = `- [Old](${COMPOSED_NAME})\n`;

      // When - syncing it, as macOS finds it
      const synced = sync(text, {
        doesExist: findEitherForm,
        records: [record],
      });

      // Then - the record's own spelling
      expect(synced).toBe(`- [Café](${DECOMPOSED_NAME}) - Kept.\n`);
    });

    test("keeps two records whose names differ only in form apart", () => {
      // Given - both forms on a disk that keeps them apart, each linked
      const decomposed = {
        ...CAFE,
        description: "Apart.",
        path: DECOMPOSED_PATH,
      };
      const text = `- [Café](${DECOMPOSED_NAME}) - Apart.\n- [Café](${COMPOSED_NAME}) - Kept.\n`;

      // When - syncing it
      const synced = sync(text, {
        doesExist: () => true,
        records: [CAFE, decomposed],
      });

      // Then - each line its own record's, and none added
      expect(synced).toBe(text);
    });
  });

  describe("what it keeps", () => {
    test("leaves fenced code alone", () => {
      // Given - record lines inside backtick and tilde fences
      const text = [
        "````md",
        "- [Old](a.md)",
        "```",
        "```` not a close",
        "~~~~",
        "- [Old](a.md)",
        "````",
        "",
        "~~~~",
        "- [Old](a.md)",
        "~~~",
        "```",
        "~~~~~",
        "",
        "- [Old](a.md)",
        "",
      ].join("\n");

      // When - syncing it
      const synced = sync(text, { records: [A] });

      // Then - only the line after the fences rewritten
      expect(synced).toBe(
        text.replace(/- \[Old\]\(a\.md\)\n$/u, "- [A](a.md) - The first.\n")
      );
    });

    test("keeps a root index's frontmatter byte for byte", () => {
      // Given - a root index with frontmatter in its own style
      const frontmatter = '---\nokf_version:   "0.2"  # pinned\n---\n';
      const text = `${frontmatter}\n# Root\n\n- [Old](docs/decisions/a.md)\n`;

      // When - syncing it
      const synced = sync(text, { indexPath: "index.md", records: [A] });

      // Then - the frontmatter as it was, the line rewritten
      expect(synced).toBe(
        `${frontmatter}\n# Root\n\n- [A](docs/decisions/a.md) - The first.\n`
      );
    });

    test("adds a line after frontmatter that ends the file", () => {
      // Given - an index of frontmatter alone, with no final line break
      const text = "---\nokf_version: '0.2'\n---";

      // When - syncing it with a record no line lists
      const synced = sync(text, { records: [A] });

      // Then - the closing fence kept whole, the line after it
      expect(synced).toBe(
        "---\nokf_version: '0.2'\n---\n- [A](a.md) - The first.\n"
      );
    });

    test("leaves frontmatter that ends the file alone when nothing is added", () => {
      // Given - an index of frontmatter alone, with no final line break
      const text = "---\nokf_version: '0.2'\n---";

      // When/Then - syncing it with no records leaves it as it was
      expect(sync(text, { records: [] })).toBe(text);
    });

    test("reads a heading after a byte order mark, and keeps the mark", () => {
      // Given - an index with a byte order mark and no frontmatter
      const text = "﻿# Decisions\n";

      // When - syncing it
      const synced = sync(text, { records: [A] });

      // Then - the list under the heading, the mark kept
      expect(synced).toBe("﻿# Decisions\n\n- [A](a.md) - The first.\n");
    });

    test("writes CRLF line breaks in a CRLF index", () => {
      // Given - a CRLF index with frontmatter, a note under an item, and a tag
      // index
      const text = [
        "---",
        "okf_version: '0.2'",
        "---",
        "# Decisions",
        "",
        "- [x](c.md) - Old.",
        "  - A note.",
        "- [x](a.md)",
        "",
        TAG_INDEX_START,
        TAG_INDEX_END,
        "",
      ].join("\r\n");

      // When - syncing it
      const synced = sync(text, { records: [A, B, C] });

      // Then - every line it writes ends in CRLF
      expect(synced).toBe(
        [
          "---",
          "okf_version: '0.2'",
          "---",
          "# Decisions",
          "",
          "- [A](a.md) - The first.",
          "- [B](b.md) - The second.",
          "- [C](c.md) - The third.",
          "  - A note.",
          "",
          TAG_INDEX_START,
          "",
          "- `api`",
          "  - [A](a.md)",
          "- `cli`",
          "  - [A](a.md)",
          "  - [B](b.md)",
          "",
          TAG_INDEX_END,
          "",
        ].join("\r\n")
      );
    });

    test("syncs to the same text twice", () => {
      // Given - an out-of-date index with every kind of line
      const text = [
        "# Decisions",
        "",
        "- [x](b.md) - Old.",
        "  - A note.",
        "- [Gone](gone.md)",
        "- [Site](https://example.com)",
        "",
        "```",
        "- [x](a.md)",
        "```",
        "",
        TAG_INDEX_START,
        "- `cli` — Commands.",
        "- `old` — Unused.",
        TAG_INDEX_END,
      ].join("\n");

      // When - syncing it, then syncing the result
      const once = sync(text);
      const twice = sync(once);

      // Then - the second sync changes nothing
      expect(once).not.toBe(text);
      expect(twice).toBe(once);
    });

    test("returns the text unchanged when it's current", () => {
      // Given - an index already in sync
      const text = "# Decisions\n\n- [A](a.md) - The first.\n";

      // When/Then - the same text
      expect(sync(text, { records: [A] })).toBe(text);
    });
  });
});

describe("findIndexDrift", () => {
  test("says why it can't read an index okf index refuses", () => {
    // Given - a tag index that never closes, over a stale line
    const text = `- [Old](a.md)\n${TAG_INDEX_START}\n`;

    // When/Then - the problem, as syncIndex gives it
    expect(
      findIndexDrift({
        bundleDirs: BUNDLE_DIRS,
        doesExist: () => false,
        findIndex: listOnly([A]),
        indexPath: INDEX_PATH,
        records: [A],
        text,
      })
    ).toStrictEqual({
      isOk: false,
      problem: expect.stringContaining("tag-index:end") as string,
    });
  });

  test("leaves a record linked twice in a row in order", () => {
    // Given - B listed twice, then C
    const text =
      "- [B](b.md) - The second.\n- [B](b.md) - The second.\n- [C](c.md) - The third.\n";

    // When/Then - nothing out of order
    expect(
      findIndexDrift({
        bundleDirs: BUNDLE_DIRS,
        doesExist: () => false,
        findIndex: listOnly([B, C]),
        indexPath: INDEX_PATH,
        records: [B, C],
        text,
      })
    ).toStrictEqual({ drift: [], isOk: true });
  });

  test.each([
    {
      description:
        "finds nothing in a wrapped line that says what its record does",
      drift: [],
      text: "# Decisions\n\n- [A](a.md) - The\n  first.\n- [B](b.md) - The second.\n",
    },
    {
      description: "names a stale wrapped line once, at its first line",
      drift: [{ kind: "stale", line: 3, recordPath: A.path }],
      text: "# Decisions\n\n- [A](a.md) - The first. And more.\n  And more.\n- [B](b.md) - The second.\n",
    },
  ])("$description", ({ drift, text }) => {
    // When/Then - the drift okf index --check would see
    expect(
      findIndexDrift({
        bundleDirs: BUNDLE_DIRS,
        doesExist: () => false,
        findIndex: listOnly([A, B]),
        indexPath: INDEX_PATH,
        records: [A, B],
        text,
      })
    ).toStrictEqual({ drift, isOk: true });
  });

  test("names the line that sorts before the line above it", () => {
    // Given - a run written as B, C, A
    const text = sync("", {
      findIndex: listOnly([B, C]),
      records: [B, C],
    }).replace(/$/u, "- [A](a.md) - The first.\n");

    // When/Then - A, on line 3, not B, which is in order with C
    expect(
      findIndexDrift({
        bundleDirs: BUNDLE_DIRS,
        doesExist: () => false,
        findIndex: listOnly([A, B, C]),
        indexPath: INDEX_PATH,
        records: [A, B, C],
        text,
      })
    ).toStrictEqual({
      drift: [{ kind: "order", line: 3, recordPath: A.path }],
      isOk: true,
    });
  });

  test("reports a missing record that sorts first, and no line out of order", () => {
    // Given - a root index listing B then C, with A, which sorts first, missing
    const records = [A, B, C];
    const text = `---\nokf_version: "0.3"\n---\n${sync("", { findIndex: listOnly([B, C]), records: [B, C] })}`;

    // When - finding the drift with every record in scope
    const drift = findIndexDrift({
      bundleDirs: BUNDLE_DIRS,
      doesExist: () => false,
      findIndex: listOnly(records),
      indexPath: INDEX_PATH,
      records,
      text,
    });

    // Then - only the missing record
    expect(drift).toStrictEqual({
      drift: [{ kind: "missing", line: undefined, recordPath: A.path }],
      isOk: true,
    });
  });
});
