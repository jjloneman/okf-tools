import { describe, expect, test } from "vitest";

import { checkFiles, findLines, listIndexes } from "#test/house-rules";
import { ROOT_INDEX } from "#test/records";
import { concept } from "#test/repo";

import type { HouseRules } from "./house-rules-config.ts";

import { buildCheckReport } from "./check-engine.ts";
import { readCheckedFile } from "./check-file.ts";
import { buildHouseRules } from "./house-rules.ts";

describe("H007, H008 and H009 index entries", () => {
  /** Every index rule, at `warn`. */
  const INDEX_RULES: HouseRules = {
    "index-entry-missing": "warn",
    "index-entry-order": "warn",
    "index-entry-stale": "warn",
  };

  /** A concept with a title and a description. */
  function described(title: string, description: string): string {
    return concept([`title: ${title}`, `description: ${description}`]);
  }

  test("finds nothing in an index okf index wrote", () => {
    // Given - two records, listed as okf index lists them
    const files = {
      "kb/a.md": concept([
        "title: Alpha",
        "description: The first.",
        "tags: [x]",
      ]),
      "kb/b.md": described("Beta", "The second."),
      "kb/index.md":
        "# KB\n\n- [Alpha](a.md) - The first.\n- [Beta](b.md) - The second.\n",
    };

    // When/Then - nothing
    expect(findLines({ files, rules: INDEX_RULES })).toStrictEqual([]);
  });

  test("reports a missing record on the record, and a stale or misordered line on the index", () => {
    // Given - one record unlisted, one line stale, and two lines out of order
    const files = {
      "kb/a.md": described("Alpha", "The first."),
      "kb/b.md": described("Beta", "The second."),
      "kb/c.md": described("Gamma", "The third."),
      "kb/d.md": described("Delta", "The fourth."),
      "kb/index.md": `${ROOT_INDEX}\n- [Beta](b.md) - Old.\n- [Alpha](a.md) - The first.\n- [Gamma](c.md) - The third.\n`,
    };

    // When/Then - one of each, on the records, the order on the line that
    // sorts before the one above it
    expect(findLines({ files, rules: INDEX_RULES })).toStrictEqual([
      "kb/a.md:1 H009",
      "kb/b.md:1 H008",
      "kb/d.md:1 H007",
    ]);
  });

  test("finds no missing line for a file §3.2 doesn't call a concept", () => {
    // Given - one listed concept, and unlisted files with no type
    const files = {
      "kb/a.md": described("Alpha", "The first."),
      "kb/empty.md": "---\ntype: ''\ntitle: Empty\n---\n# Empty\n",
      "kb/index.md": `${ROOT_INDEX}\n- [Alpha](a.md) - The first.\n`,
      "kb/notes.md": "---\ntitle: Notes\n---\n# Notes\n",
    };

    // When/Then - nothing, as okf index adds no line for either
    expect(findLines({ files, rules: INDEX_RULES })).toStrictEqual([]);
  });

  test("lists a record in its nearest index", () => {
    // Given - a subfolder with its own index, and one without
    const files = {
      "kb/index.md": "# KB\n\n- [Top](top.md) - Top.\n",
      "kb/other/c.md": described("Other", "Other."),
      "kb/sub/b.md": described("Sub", "Sub."),
      "kb/sub/index.md": "# Sub\n",
      "kb/top.md": described("Top", "Top."),
    };

    // When/Then - each missing from its own nearest index
    expect(findLines({ files, rules: INDEX_RULES })).toStrictEqual([
      "kb/other/c.md:1 H007",
      "kb/sub/b.md:1 H007",
    ]);
  });

  test("finds nothing for a record with no index up to the bundle", () => {
    // When/Then - nothing to list it in
    expect(
      findLines({
        files: {
          "kb/a.md": described("A", "A."),
          "kb/sub/index.md": "# Sub\n",
        },
        rules: INDEX_RULES,
      })
    ).toStrictEqual([]);
  });

  test("names the record and the fix", () => {
    // Given - a stale line
    const files = {
      "kb/a.md": described("Alpha", "The first."),
      "kb/index.md": "- [Alpha](a.md) - Old.\n",
    };
    const report = buildCheckReport({
      bundles: [
        {
          bundleDir: "kb",
          files: Object.entries(files).map(([filePath, text]) =>
            readCheckedFile({
              bundleDir: "kb",
              doesExist: (p) => p in files,
              filePath,
              text,
            })
          ),
        },
      ],
      rules: buildHouseRules({
        findIndex: listIndexes(files),
        rules: {
          "index-entry-missing": "warn",
          "index-entry-order": "warn",
          "index-entry-stale": "warn",
        },
        signers: [],
      }),
      skipped: [],
    });

    // When/Then - the message
    expect(report.findings.map(({ message }) => message)).toStrictEqual([
      "its line in kb/index.md:1 differs from the record's title or description; run okf index",
    ]);
  });
});

describe("H007, H008 and H009 on an index okf index can't read", () => {
  test("say so under each rule turned on", () => {
    // Given - a tag index that never closes
    const files = {
      "kb/a.md": concept(["title: A"]),
      "kb/index.md": "- [Old](a.md)\n<!-- tag-index:start -->\n",
    };

    // When - checking it under all three index rules
    const report = checkFiles({
      files,
      rules: {
        "index-entry-missing": "warn",
        "index-entry-order": "warn",
        "index-entry-stale": "error",
      },
    });

    // Then - one finding a rule, on the index, saying why
    expect(
      report.findings.map(({ code, line, message, path }) => ({
        code,
        line,
        message,
        path,
      }))
    ).toStrictEqual(
      ["H007", "H008", "H009"].map((code) => ({
        code,
        line: 1,
        message:
          "can't judge kb/index.md against its records, since okf index can't read it: it has a tag-index:start marker but no tag-index:end",
        path: "kb/index.md",
      }))
    );
  });
});
