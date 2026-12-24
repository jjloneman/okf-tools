import { chmodSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { useCheck } from "#test/check";
import { ROOT_INDEX, SIGNED_AT, VERIFIED_BY } from "#test/records";
import { isRoot, record } from "#test/repo";

import type { CheckReport } from "./check-report.ts";
import type { HouseRules } from "./house-rules-config.ts";

import { EXIT_CODES } from "./exit-codes.ts";
import { getRecordState, readRecordSummary } from "./frontmatter/read.ts";

/** The current test's scratch repo and `okf check` runner. */
const { check, data, errors, infos, repo } = useCheck();

/** The rules that quote values and sort link definitions, turned on. */
const FORMATTING: HouseRules = {
  "issue-links": { level: "error", url: "https://github.com/o/r/issues/" },
  "link-definitions-sorted": "error",
  "text-quoted": "error",
  "trust-quoted": "error",
};

/** A fabricated record, signed off, written with every value plain. */
const PLAIN_SIGNED = `${record([
  "type: Decision",
  "title: A plain title",
  "description: Why it's so.",
  "status: stable",
  "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
  "verified:",
  `  - by: ${VERIFIED_BY}`,
  `    at: ${SIGNED_AT}`,
])}See [b] and [a].\n\n[b]: https://x.test/b\n\n[a]: https://x.test/a\n`;

describe("runCheck --fix", () => {
  /** Every fixable house rule, turned on. */
  const FIXABLE: HouseRules = {
    "index-entry-missing": "error",
    "issue-links": { level: "error", url: "https://github.com/o/r/issues/" },
    "key-order": { level: "warn", order: ["type", "title", "tags"] },
    "tags-layout": { layout: "block", level: "warn" },
    "tags-sorted": "error",
  };

  test("fixes what has one obvious fix, then reports what's left", () => {
    // Given - a record out of order in every fixable way, missing from its
    // index
    repo.write("kb/index.md", ROOT_INDEX);

    repo.write(
      "kb/z.md",
      `${record([
        "tags: [c, a, b] # kept",
        "title: A",
        "type: Decision",
        "x-acme-owner: data-team",
        "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
      ])}See #12.\n`
    );

    // When - checking with --fix
    const code = check({ houseRules: FIXABLE, isFix: true });

    // Then - both files fixed, generated untouched, nothing left to report
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);

    expect(infos).toStrictEqual([
      "Fixed kb/z.md.",
      "Fixed kb/index.md.",
      "2 files checked: 0 errors, 0 warnings, 0 info.",
    ]);

    expect(repo.read("kb/z.md")).toBe(
      `${record([
        "type: Decision",
        "title: A",
        "tags: # kept",
        "  - a",
        "  - b",
        "  - c",
        "x-acme-owner: data-team",
        "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
      ])}See [#12].\n\n[#12]: https://github.com/o/r/issues/12\n`
    );

    expect(repo.read("kb/index.md")).toContain("[A](z.md)");

    // When - fixing again
    infos.length = 0;
    check({ houseRules: FIXABLE, isFix: true });

    // Then - nothing left to fix
    expect(infos).toStrictEqual([
      "2 files checked: 0 errors, 0 warnings, 0 info.",
    ]);
  });

  test("prints the fixes on stderr beside a JSON report", () => {
    // Given - a record with unsorted tags
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/a.md", record(["type: Decision", "tags: [b, a]"]));

    // When - checking with --fix, as JSON
    const code = check({
      format: "json",
      houseRules: { "tags-sorted": "error" },
      isFix: true,
    });

    // Then - stdout holds only the report, which finds nothing left
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual(["Fixed kb/a.md."]);
    expect(infos).toStrictEqual([]);

    expect((JSON.parse(data.join("")) as CheckReport).findings).toStrictEqual(
      []
    );
  });

  test.each([
    {
      description: "as text, on stdout",
      format: "text" as const,
      stderr: [],
    },
    {
      description: "beside a JSON report, on stderr",
      format: "json" as const,
      stderr: undefined,
    },
  ])(
    "--dry-run prints each fix as a diff $description, and writes nothing",
    ({ format, stderr }) => {
      // Given - a record with unsorted tags
      const text = record(["type: Decision", "tags: [b, a]"]);
      repo.write("kb/index.md", ROOT_INDEX);
      repo.write("kb/a.md", text);

      // When - checking with --fix as a dry run
      const code = check({
        format,
        houseRules: { "tags-sorted": "error" },
        isDryRun: true,
        isFix: true,
      });

      // Then - the diff, the record as it was, and the report as the fix
      // would leave it
      const lines = [
        [
          "--- a/kb/a.md",
          "+++ b/kb/a.md",
          "@@ -3 +3 @@",
          "-tags: [b, a]",
          "+tags: [a, b]",
        ].join("\n"),
        "Would fix kb/a.md.",
        "Dry run: nothing was written.",
      ];

      expect(code).toBe(EXIT_CODES.ok);
      expect(repo.read("kb/a.md")).toBe(text);

      const isJson = stderr === undefined;
      const findings = isJson
        ? (JSON.parse(data.join("")) as CheckReport).findings
        : [];

      expect(errors).toStrictEqual(isJson ? lines : stderr);

      expect(infos).toStrictEqual(
        isJson
          ? []
          : [...lines, "2 files checked: 0 errors, 0 warnings, 0 info."]
      );

      expect(findings).toStrictEqual([]);
    }
  );

  test("--dry-run exits as the fixes it refuses would leave it", () => {
    // Given - unsorted tags with an anchor, which can't be fixed
    const text = record(["type: Decision", "tags: &t [b, a]"]);
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/a.md", text);

    // When - checking with --fix as a dry run
    const code = check({
      houseRules: { "tags-sorted": "error" },
      isDryRun: true,
      isFix: true,
    });

    // Then - the refusal, the finding, and nothing written
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors[0]).toMatch(/^Not fixed: kb\/a\.md/u);
    expect(infos).toContain("Dry run: nothing was written.");
    expect(repo.read("kb/a.md")).toBe(text);
  });

  test("names what it can't fix, and keeps its findings", () => {
    // Given - unsorted tags with an anchor, a flow list under the flow layout,
    // and an index okf index can't read
    repo.write("kb/index.md", `${ROOT_INDEX}\n<!-- tag-index:start -->\n`);
    repo.write("kb/a.md", record(["type: Decision", "tags: &t [b, a]"]));
    repo.write("kb/b.md", record(["type: Decision", "tags:", "  - a"]));

    // When - checking with --fix
    const code = check({
      houseRules: {
        "index-entry-missing": "warn",
        "tags-layout": { layout: "flow", level: "warn" },
        "tags-sorted": "error",
      },
      isFix: true,
    });

    // Then - each named, nothing written, the findings kept
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      "Not fixed: kb/a.md: `tags` has an anchor or a tag; fix the record by hand",
      "Not fixed: kb/index.md can't be synced: it has a tag-index:start marker but no tag-index:end",
    ]);

    expect(infos.filter((line) => line.startsWith("Fixed"))).toStrictEqual([]);
    expect(infos.at(-1)).toBe("3 files checked: 1 error, 2 warnings, 0 info.");
  });

  test("fixes only what changed under --changed", () => {
    // Given - two records with unsorted tags, one changed since the commit
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/a.md", record(["type: Decision", "tags: [b, a]"]));
    repo.write("kb/b.md", record(["type: Decision", "tags: [d, c]"]));
    repo.commitAll("add the records");
    repo.write("kb/b.md", record(["type: Decision", "tags: [f, e]"]));

    // When - checking with --fix under --changed
    check({
      houseRules: { "tags-sorted": "error" },
      isChanged: true,
      isFix: true,
    });

    // Then - only the changed record is fixed
    expect(repo.read("kb/a.md")).toBe(
      record(["type: Decision", "tags: [b, a]"])
    );

    expect(repo.read("kb/b.md")).toBe(
      record(["type: Decision", "tags: [e, f]"])
    );
  });

  test("fixes a record in scope only for citing a changed file under --changed", () => {
    // Given - a committed record citing a source, its tags out of order,
    // and the source changed since
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/a.ts", "export {};\n");

    repo.write(
      "kb/a.md",
      record([
        "type: Decision",
        "tags: [b, a]",
        "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
        "sources: [{ resource: ../src/a.ts }]",
      ])
    );

    repo.commitAll("add the record");
    repo.write("src/a.ts", "export const a = 1;\n");

    // When - checking with --fix under --changed
    check({
      houseRules: { "tags-sorted": "error" },
      isChanged: true,
      isFix: true,
    });

    // Then - its tags sorted, and its source change still reported
    expect(repo.read("kb/a.md")).toContain("tags: [a, b]");

    expect(infos).toStrictEqual([
      "Fixed kb/a.md.",
      expect.stringMatching(/^kb\/a\.md:5: info T007 source-changed: /u),
      "1 file checked: 0 errors, 0 warnings, 1 info.",
    ]);
  });

  const location = String.raw`^kb\/a\.md:5:`;
  const rule = String.raw` info T007 source-changed:`;
  const change = String.raw` source \.\.\/src\/a\.ts has uncommitted changes `;

  test.each([
    {
      description: "warns while its uncommitted fix doesn't re-stamp it",
      expected: [
        expect.stringMatching(
          new RegExp(String.raw`${location}${rule}${change}`, "u")
        ),
        "2 files checked: 0 errors, 0 warnings, 1 info.",
      ],
      generatedAt: "2026-10-01T15:00:00Z",
    },
    {
      description: "passes once an uncommitted re-stamp follows its fix",
      expected: ["2 files checked: 0 errors, 0 warnings, 0 info."],
      generatedAt: "2026-10-03T15:00:00Z",
    },
  ])(
    "judges a record with an uncommitted fix and source change: $description",
    ({ expected, generatedAt }) => {
      /*
       * Given - a committed record citing a source, its tags out of order,
       * the source changed and left uncommitted, and the record's tags
       * fixed, then perhaps re-stamped, uncommitted too
       */
      repo.write("kb/index.md", ROOT_INDEX);
      repo.write("src/a.ts", "export {};\n");

      repo.write(
        "kb/a.md",
        record([
          "type: Decision",
          "tags: [b, a]",
          "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
          "sources: [{ resource: ../src/a.ts }]",
        ])
      );

      repo.commitAll("add the record");
      repo.write("src/a.ts", "export const a = 1;\n");
      check({ houseRules: { "tags-sorted": "error" }, isFix: true });

      repo.write(
        "kb/a.md",
        repo.read("kb/a.md").replace("2026-10-01T15:00:00Z", generatedAt)
      );

      infos.length = 0;

      // When - checking it
      const code = check({ houseRules: { "tags-sorted": "error" } });

      // Then - the source change warns unless the record was re-stamped
      expect(repo.read("kb/a.md")).toContain("tags: [a, b]");
      expect(code).toBe(EXIT_CODES.ok);
      expect(infos).toStrictEqual(expected);
    }
  );

  test("keeps a record's source-changed warning once its fix is committed", () => {
    // Given - a record citing a source, its tags out of order, and the
    // source changed in a later commit
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/a.ts", "export {};\n");

    repo.write(
      "kb/a.md",
      record([
        "type: Decision",
        "tags: [b, a]",
        "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
        "sources: [{ resource: ../src/a.ts }]",
      ])
    );

    repo.commitAll("add the record");
    repo.write("src/a.ts", "export const a = 1;\n");
    repo.commitAll("edit a");

    // When - fixing it, checking it before and after committing the fix
    check({ houseRules: { "tags-sorted": "error" }, isFix: true });
    infos.length = 0;

    const dirtyCode = check({ houseRules: { "tags-sorted": "error" } });
    const dirtyInfos = [...infos];

    infos.length = 0;
    repo.commitAll("sort the tags");

    const code = check({ houseRules: { "tags-sorted": "error" } });

    // Then - the warning while the fix is uncommitted and after its commit,
    // since neither re-stamps the record
    const expected = [
      expect.stringMatching(/^kb\/a\.md:5: info T007 source-changed: /u),
      "2 files checked: 0 errors, 0 warnings, 1 info.",
    ];

    expect(dirtyCode).toBe(EXIT_CODES.ok);
    expect(dirtyInfos).toStrictEqual(expected);
    expect(code).toBe(EXIT_CODES.ok);
    expect(infos).toStrictEqual(expected);
  });

  test("quotes values and sorts link definitions, keeping a sign-off", () => {
    // Given - a signed-off record on main, every value plain and its link
    // definitions out of order, and a branch
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/a.md", PLAIN_SIGNED);
    repo.commitAll("add the record");
    repo.git("switch", "--quiet", "-c", "format");

    // When - fixing it, committing the fix, and checking the branch
    const fixCode = check({ houseRules: FORMATTING, isFix: true });

    repo.commitAll("format the record");
    infos.length = 0;

    const code = check({ houseRules: FORMATTING, isChanged: true });

    // Then - each value quoted and the definitions sorted, with nothing
    // left to report and the sign-off still current
    const text = repo.read("kb/a.md");
    const summary = readRecordSummary({ text, verifiedBy: VERIFIED_BY });

    expect(fixCode).toBe(EXIT_CODES.ok);
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);

    expect(text).toBe(
      `${record([
        "type: Decision",
        'title: "A plain title"',
        `description: "Why it's so."`,
        "status: stable",
        'generated: { by: "claude-code/1.0", at: "2026-10-01T15:00:00Z" }',
        "verified:",
        `  - by: "${VERIFIED_BY}"`,
        `    at: "${SIGNED_AT}"`,
      ])}See [b] and [a].\n\n[a]: https://x.test/a\n[b]: https://x.test/b\n`
    );

    expect(infos).toStrictEqual([
      "1 file checked: 0 errors, 0 warnings, 0 info.",
    ]);

    expect(summary && getRecordState(summary)).toBe("verified");
  });

  test("sorts the definition issue-links appends into the run", () => {
    // Given - a record whose run is sorted, and an issue to link before it
    repo.write("kb/index.md", ROOT_INDEX);

    repo.write(
      "kb/a.md",
      `${record([
        "type: Decision",
        'title: "A"',
      ])}See #12 and [#20].\n\n[#20]: https://github.com/o/r/issues/20\n`
    );

    // When - checking with --fix
    const code = check({ houseRules: FORMATTING, isFix: true });

    // Then - the issue linked, its definition in order
    expect(code).toBe(EXIT_CODES.ok);

    expect(repo.read("kb/a.md")).toBe(
      `${record(["type: Decision", 'title: "A"'])}${[
        "See [#12] and [#20].",
        "",
        "[#12]: https://github.com/o/r/issues/12",
        "[#20]: https://github.com/o/r/issues/20",
        "",
      ].join("\n")}`
    );
  });

  test("names a sort it refuses after linking an issue", () => {
    // Given - a record whose run is in order but defines a label twice, and
    // an issue to link before it
    repo.write("kb/index.md", ROOT_INDEX);

    const run = "[a]: x\n[a]: x\n";

    repo.write(
      "kb/a.md",
      `${record(["type: Decision", 'title: "A"'])}See #12.\n\n${run}`
    );

    // When - checking with --fix
    const code = check({ houseRules: FORMATTING, isFix: true });

    // Then - the issue linked, the run left unsorted, which the refusal
    // explains beside the H017 it leaves
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      "Not fixed: kb/a.md: a label is defined twice at the end of the body, and CommonMark keeps the first, so sorting would change a link; remove one by hand",
    ]);

    expect(infos).toContain(
      "kb/a.md:14: error H017 link-definitions-sorted: the link definitions ending the body aren't sorted by label: [#12] comes after [a]"
    );

    expect(repo.read("kb/a.md")).toBe(
      `${record(["type: Decision", 'title: "A"'])}See [#12].\n\n${run}\n` +
        "[#12]: https://github.com/o/r/issues/12\n"
    );
  });

  test("names each value and run it can't fix, fixing the rest", () => {
    // Given - a number for a title, a boolean for a description, a plain
    // stamp, and a label defined twice
    repo.write("kb/index.md", ROOT_INDEX);

    repo.write(
      "kb/a.md",
      `${record([
        "type: Decision",
        "title: 1.0",
        "description: true",
        "generated: { by: claude-code/1.0 }",
      ])}\n[b]: https://x.test/b\n[a]: x\n[a]: x\n`
    );

    // When - checking with --fix
    const code = check({ houseRules: FORMATTING, isFix: true });

    // Then - each refusal named on its file, the stamp quoted
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      "Not fixed: kb/a.md: a label is defined twice at the end of the body, and CommonMark keeps the first, so sorting would change a link; remove one by hand",
      "Not fixed: kb/a.md: `title: 1.0` reads as something other than text unquoted, such as a number, a boolean or a null, so quoting it would change it; quote it by hand if text was meant (§4)",
      "Not fixed: kb/a.md: `description: true` reads as something other than text unquoted, such as a number, a boolean or a null, so quoting it would change it; quote it by hand if text was meant (§4)",
    ]);

    expect(repo.read("kb/a.md")).toContain(
      'generated: { by: "claude-code/1.0" }\n'
    );
  });

  test("leaves a title a hash cuts short byte for byte, and reports it", () => {
    // Given - an unquoted title holding an issue number
    const text = record(["type: Decision", "title: Fix issue #12 in it"]);
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/a.md", text);

    // When - checking with --fix
    const code = check({ houseRules: FORMATTING, isFix: true });

    // Then - the file as it was, the title named, the finding kept
    expect(code).toBe(EXIT_CODES.failure);
    expect(repo.read("kb/a.md")).toBe(text);

    expect(errors).toStrictEqual([
      "Not fixed: kb/a.md: a ` #` cuts `title: Fix issue` short, since YAML reads what follows as a comment; quote the whole text by hand, or only the value if the rest is a comment",
    ]);

    expect(infos.at(-1)).toContain("1 error");
  });

  test.skipIf(isRoot)("fails, writing nothing, when a write fails", () => {
    // Given - two records to fix, the second read-only
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/a.md", record(["type: Decision", "tags: [b, a]"]));
    repo.write("kb/b.md", record(["type: Decision", "tags: [d, c]"]));
    chmodSync(path.join(repo.root, "kb/b.md"), 0o444);

    // When - checking with --fix
    let code: number;

    try {
      code = check({ houseRules: { "tags-sorted": "error" }, isFix: true });
    } finally {
      chmodSync(path.join(repo.root, "kb/b.md"), 0o644);
    }

    // Then - a failure naming the file, the first restored
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      expect.stringMatching(
        /^Couldn't write kb\/b\.md: .*\nNo files changed\.$/su
      ),
    ]);

    expect(repo.read("kb/a.md")).toBe(
      record(["type: Decision", "tags: [b, a]"])
    );
  });
});
