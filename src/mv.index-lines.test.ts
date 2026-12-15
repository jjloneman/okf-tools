import { describe, expect, test } from "vitest";

import { useOutput } from "#test/output";
import { useTestRepo } from "#test/repo";

import type { BundleContext } from "./run-context.ts";

import { EXIT_CODES } from "./exit-codes.ts";
import { runIndex } from "./index-command.ts";
import { runMv } from "./mv.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** The lines each run prints, emptied before each test, and their output. */
const { errors, output } = useOutput();

/** The bundle's root index's front, declared v0.3. */
const INDEX_HEAD = '---\nokf_version: "0.3"\n---\n# Decisions\n\n';

/** The subfolder's index, which will list the moved record. */
const SUB_INDEX = "# Sub\n";

/** The repo, config and bundles each run reads. */
function makeContext(): BundleContext {
  return {
    bundleDirs: ["docs/decisions"],
    cwd: repo.root,
    excludeGlobs: [],
    output,
    repoRoot: repo.root,
  };
}

/** A record, by its title and description. */
function makeRecord(title: string): string {
  return [
    "---",
    "type: Decision",
    `title: "${title}"`,
    `description: "About ${title}."`,
    "status: draft",
    "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
    "---",
    "",
    `# ${title}`,
    "",
  ].join("\n");
}

describe("runMv", () => {
  describe("an old index's line to the record, when it changes index", () => {
    test.each([
      {
        description: "a plain line",
        expected: "- [B](b.md) - About B.\n",
        lines: "- [A](a.md) - About A.\n- [B](b.md) - About B.\n",
      },
      {
        description: "a line wrapped onto a second, with code in it",
        expected: "- [B](b.md) - About B.\n",
        lines:
          "- [A](a.md) - About A, which\n  wraps `here`.\n- [B](b.md) - About B.\n",
      },
      {
        description: "a line with a note under it",
        expected:
          "- [A](sub/a.md) - About A.\n  - A note.\n- [B](b.md) - About B.\n",
        lines: "- [A](a.md) - About A.\n  - A note.\n- [B](b.md) - About B.\n",
      },
      {
        description: "a wrapped line with a note under it",
        expected:
          "- [A](sub/a.md) - About\n  A.\n  - A note.\n- [B](b.md) - About B.\n",
        lines:
          "- [A](a.md) - About\n  A.\n  - A note.\n- [B](b.md) - About B.\n",
      },
      {
        description: "a note under it that links it too",
        expected:
          "- [A](sub/a.md) - About A.\n  - See [A](sub/a.md#top).\n- [B](b.md) - About B.\n",
        lines:
          "- [A](a.md) - About A.\n  - See [A](a.md#top).\n- [B](b.md) - About B.\n",
      },
      {
        description: "a nested line under another record's",
        expected: "- [B](b.md) - About B.\n  - [A](sub/a.md)\n",
        lines: "- [B](b.md) - About B.\n  - [A](a.md)\n",
      },
      {
        description: "a numbered line",
        expected: "1. [A](sub/a.md) - About A.\n\n- [B](b.md) - About B.\n",
        lines: "1. [A](a.md) - About A.\n\n- [B](b.md) - About B.\n",
      },
      {
        description: "a line with two spaces after its marker",
        expected: "-  [A](sub/a.md) - About A.\n- [B](b.md) - About B.\n",
        lines: "-  [A](a.md) - About A.\n- [B](b.md) - About B.\n",
      },
      {
        description: "a line with CRLF line breaks and a note",
        expected:
          "- [A](sub/a.md) - About A.\r\n  - A note.\r\n- [B](b.md) - About B.\r\n",
        lines:
          "- [A](a.md) - About A.\r\n  - A note.\r\n- [B](b.md) - About B.\r\n",
      },
    ])(
      "leaves no link to the old path for $description",
      ({ expected, lines }) => {
        // Given - the root index listing the record as written, in its
        // line breaks, and a subfolder with an index of its own
        const head = lines.includes("\r")
          ? INDEX_HEAD.replaceAll("\n", "\r\n")
          : INDEX_HEAD;

        repo.write("docs/decisions/index.md", `${head}${lines}`);
        repo.write("docs/decisions/a.md", makeRecord("A"));
        repo.write("docs/decisions/b.md", makeRecord("B"));
        repo.write("docs/decisions/sub/index.md", SUB_INDEX);
        repo.commitAll("add records");

        // When - moving the record into the subfolder
        const code = runMv({
          context: makeContext(),
          options: {
            bundles: [],
            from: "docs/decisions/a.md",
            isDryRun: false,
            shouldStub: false,
            to: "docs/decisions/sub/a.md",
          },
        });

        /*
         * Then - the old index keeps only what's the person's own, naming
         * the new path; the new index lists the record; and okf index
         * finds both current
         */
        expect(code).toBe(EXIT_CODES.ok);
        expect(errors).toStrictEqual([]);

        expect(repo.read("docs/decisions/index.md")).toBe(`${head}${expected}`);

        expect(repo.read("docs/decisions/sub/index.md")).toBe(
          "# Sub\n\n- [A](a.md) - About A.\n"
        );

        expect(runIndex({ context: makeContext(), isCheck: true })).toBe(
          EXIT_CODES.ok
        );
      }
    );
  });
});
