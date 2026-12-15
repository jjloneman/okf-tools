import { existsSync, linkSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { useOutput } from "#test/output";
import { DISK_SPELLING, useTestRepo } from "#test/repo";

import type { BundleContext } from "./run-context.ts";

import { EXIT_CODES } from "./exit-codes.ts";
import { runMv } from "./mv.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** The lines each run prints, emptied before each test, and their output. */
const { errors, infos, output } = useOutput();

/** The record's name, composed (NFC), as git prints it. */
const COMPOSED = "café.md";

/** The same name decomposed (NFD), as some tools write it. */
const DECOMPOSED = "café.md";

/** A new name for the record, composed (NFC). */
const NEW_COMPOSED = "crème.md";

/** The same new name decomposed (NFD), as a path typed decomposed. */
const NEW_DECOMPOSED = "crème.md";

/** The record that moves, from the repo root, composed. */
const FROM = `docs/decisions/${COMPOSED}`;

/** The moved record: a title and a description its index line repeats. */
const RECORD = [
  "---",
  "type: Decision",
  'title: "Café"',
  'description: "About Café."',
  "status: draft",
  "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
  "---",
  "",
  "# Café",
  "",
].join("\n");

/** A record that links the moved one, spelled decomposed. */
const REFERRER = [
  "---",
  "type: Decision",
  'title: "B"',
  'description: "About B."',
  "status: draft",
  "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
  "---",
  "",
  `Read [Café](${DECOMPOSED}) first.`,
  "",
].join("\n");

/** The index's front, declared v0.3. */
const INDEX_HEAD = '---\nokf_version: "0.3"\n---\n# Decisions\n\n';

/** The index, listing the record decomposed, with a note indented under it. */
const INDEX = [
  `${INDEX_HEAD}- [B](b.md) - About B.`,
  `- [Café](${DECOMPOSED}) - About Café.`,
  "  - A note on it.",
  "",
].join("\n");

/** Run `okf mv` on the record, from the repo root. */
function mv(to: string): number {
  const context: BundleContext = {
    bundleDirs: ["docs/decisions"],
    cwd: repo.root,
    excludeGlobs: [],
    output,
    repoRoot: repo.root,
  };

  return runMv({
    context,
    options: {
      bundles: [],
      from: FROM,
      isDryRun: false,
      shouldStub: false,
      to,
    },
  });
}

/** Write the bundle, the record at a name spelled as given. */
function writeBundle(recordName: string): void {
  repo.write(`docs/decisions/${recordName}`, RECORD);
  repo.write("docs/decisions/b.md", REFERRER);
  repo.write("docs/decisions/index.md", INDEX);

  repo.write(
    "README.md",
    `# Project\n\nSee [Café](docs/decisions/${DECOMPOSED}).\n`
  );
}

describe("runMv", () => {
  describe.skipIf(!DISK_SPELLING.isNormalizationInsensitive)(
    "a link spelling the record in another Unicode form, which macOS finds",
    () => {
      test.each([
        { description: "the disk holds the name composed", name: COMPOSED },
        { description: "the disk holds the name decomposed", name: DECOMPOSED },
      ])("follows the move when $description", ({ name }) => {
        // Given - a record and index line linking it decomposed, the line
        // with a note under it, both committed, as git prints the name
        writeBundle(name);
        repo.commitAll("add records");

        // When - renaming the record in its folder
        const code = mv("docs/decisions/crème.md");

        // Then - both links name the new path, the note kept under its
        // line, and the record listed once
        expect(code).toBe(EXIT_CODES.ok);
        expect(errors).toStrictEqual([]);

        expect(repo.read("docs/decisions/b.md")).toBe(
          REFERRER.replace(DECOMPOSED, "crème.md")
        );

        expect(repo.read("docs/decisions/index.md")).toBe(
          INDEX.replace(DECOMPOSED, "crème.md")
        );

        expect(infos).toContain(
          "README.md:3 links to docs/decisions/café.md from outside the bundles; change it by hand."
        );
      });

      test("plans an untracked record stored decomposed once", () => {
        // Given - the record untracked, stored decomposed, linking itself,
        // which git lists composed, and a subfolder with an index of its own
        writeBundle(DECOMPOSED);

        repo.write(
          `docs/decisions/${DECOMPOSED}`,
          `${RECORD}\nSee [this](${COMPOSED}) and [B](b.md).\n`
        );

        repo.write("docs/decisions/sub/index.md", "# Sub\n");

        // When - moving it into the subfolder
        const code = mv("docs/decisions/sub/café.md");

        // Then - nothing is left at the old path, each file is rewritten
        // once, and the new index lists the record
        expect(code).toBe(EXIT_CODES.ok);
        expect(errors).toStrictEqual([]);
        expect(existsSync(path.join(repo.root, FROM))).toBe(false);

        expect(
          infos.filter((line) => line.startsWith("Rewrote "))
        ).toStrictEqual([
          "Rewrote docs/decisions/b.md.",
          "Rewrote docs/decisions/index.md.",
          "Rewrote docs/decisions/sub/index.md.",
          `Rewrote docs/decisions/sub/${COMPOSED}.`,
        ]);

        expect(repo.read("docs/decisions/sub/index.md")).toBe(
          "# Sub\n\n- [Café](café.md) - About Café.\n"
        );

        expect(repo.read("docs/decisions/b.md")).toBe(
          REFERRER.replace(DECOMPOSED, "sub/café.md")
        );
      });

      test("refuses a <to> spelling the record itself in the other form", () => {
        // Given - the record stored decomposed
        writeBundle(DECOMPOSED);

        // When - moving it to its own name, typed decomposed
        const code = mv(`docs/decisions/${DECOMPOSED}`);

        // Then - it's already there, and nothing moves
        expect(code).toBe(EXIT_CODES.failure);

        expect(errors).toStrictEqual([
          `docs/decisions/${DECOMPOSED} is already there.`,
          "Nothing was written.",
        ]);

        expect(repo.read("docs/decisions/b.md")).toBe(REFERRER);
      });

      test("refuses a rename only in case across Unicode forms", () => {
        // Given - the record stored decomposed, where git lists names
        // composed
        writeBundle(DECOMPOSED);
        repo.git("config", "core.precomposeUnicode", "true");

        // When - renaming it only in case, typed decomposed
        const code = mv("docs/decisions/Cafe\u0301.md");

        // Then - git mv by hand, and nothing moves
        expect(code).toBe(EXIT_CODES.failure);

        expect(errors).toStrictEqual([
          `docs/decisions/Cafe\u0301.md differs from docs/decisions/${DECOMPOSED} only in case; rename it with git mv by hand.`,
          "Nothing was written.",
        ]);
      });

      test("drops the old index's line when the record changes index", () => {
        // Given - the record listed decomposed, with no note, and a
        // subfolder with an index of its own
        writeBundle(COMPOSED);

        repo.write(
          "docs/decisions/index.md",
          `${INDEX_HEAD}- [B](b.md) - About B.\n- [Café](${DECOMPOSED}) - About Café.\n`
        );

        repo.write("docs/decisions/sub/index.md", "# Sub\n");

        // When - moving it into the subfolder
        const code = mv("docs/decisions/sub/café.md");

        // Then - the old index drops its line, and the new one lists it
        expect(code).toBe(EXIT_CODES.ok);

        expect(repo.read("docs/decisions/index.md")).toBe(
          `${INDEX_HEAD}- [B](b.md) - About B.\n`
        );

        expect(repo.read("docs/decisions/sub/index.md")).toBe(
          "# Sub\n\n- [Café](café.md) - About Café.\n"
        );

        expect(repo.read("docs/decisions/b.md")).toBe(
          REFERRER.replace(DECOMPOSED, "sub/café.md")
        );
      });
    }
  );

  describe("a <to> typed decomposed", () => {
    test.each([
      {
        description: "spells it composed where git lists names composed",
        expected: NEW_COMPOSED,
        precompose: "true",
      },
      {
        description: "keeps it as typed where git lists names as the disk does",
        expected: NEW_DECOMPOSED,
        precompose: "false",
      },
    ])("$description", ({ expected, precompose }) => {
      // Given - the record committed, linked composed, as a disk that
      // keeps the forms apart finds it, and git's precompose setting
      writeBundle(COMPOSED);
      repo.write("docs/decisions/b.md", REFERRER.replace(DECOMPOSED, COMPOSED));

      repo.write(
        "docs/decisions/index.md",
        INDEX.replace(DECOMPOSED, COMPOSED)
      );

      repo.commitAll("add records");
      repo.git("config", "core.precomposeUnicode", precompose);

      // When - renaming it to a name typed decomposed
      const code = mv(`docs/decisions/${NEW_DECOMPOSED}`);

      // Then - each link, and the path git stages, in that spelling
      expect(code).toBe(EXIT_CODES.ok);

      expect(repo.read("docs/decisions/b.md")).toBe(
        REFERRER.replace(DECOMPOSED, expected)
      );

      expect(repo.read("docs/decisions/index.md")).toContain(
        `- [Café](${expected}) - About Café.\n`
      );

      expect(
        repo.git("diff", "--cached", "--name-only", "-z").split("\0")
      ).toContain(`docs/decisions/${expected}`);
    });

    test("names a taken <to> by the relative path typed", () => {
      // Given - the new name taken, where git lists names composed
      writeBundle(COMPOSED);
      repo.write(`docs/decisions/${NEW_COMPOSED}`, RECORD);
      repo.git("config", "core.precomposeUnicode", "true");

      // When - renaming the record to it, typed decomposed
      const code = mv(`docs/decisions/${NEW_DECOMPOSED}`);

      // Then - the refusal names it from the repo root, not the disk's root
      expect(code).toBe(EXIT_CODES.failure);

      expect(errors).toStrictEqual([
        `docs/decisions/${NEW_COMPOSED} already exists.`,
        "Nothing was written.",
      ]);
    });
  });

  describe.skipIf(DISK_SPELLING.isNormalizationInsensitive)(
    "a link spelling the record in another Unicode form, which Linux keeps apart",
    () => {
      test("leaves a link to a separate file in the other form", () => {
        // Given - the record, and a separate record at its decomposed name,
        // which the link and the index line name
        writeBundle(COMPOSED);
        repo.write(`docs/decisions/${DECOMPOSED}`, RECORD);

        // When - renaming the record in its folder
        const code = mv("docs/decisions/crème.md");

        // Then - the links still name the other file, and the index lists
        // both records
        expect(code).toBe(EXIT_CODES.ok);
        expect(repo.read("docs/decisions/b.md")).toBe(REFERRER);

        expect(repo.read("docs/decisions/index.md")).toContain(
          `- [Café](${DECOMPOSED}) - About Café.\n  - A note on it.\n`
        );

        expect(repo.read("docs/decisions/index.md")).toContain(
          "- [Café](crème.md) - About Café.\n"
        );
      });

      test("renames the record to its own name in the other form", () => {
        // Given - the record stored composed, where git lists names as the
        // disk spells them
        writeBundle(COMPOSED);
        repo.commitAll("add records");
        repo.git("config", "core.precomposeUnicode", "false");

        // When - renaming it to the same name, decomposed
        const code = mv(`docs/decisions/${DECOMPOSED}`);

        // Then - it moves, as to any other name
        expect(code).toBe(EXIT_CODES.ok);
        expect(errors).toStrictEqual([]);
        expect(existsSync(path.join(repo.root, FROM))).toBe(false);
        expect(repo.read(`docs/decisions/${DECOMPOSED}`)).toBe(RECORD);
      });

      test("rewrites a link to a hard link of the record", () => {
        // Given - the record, hard linked at its decomposed name, which the
        // link names
        writeBundle(COMPOSED);

        linkSync(
          path.join(repo.root, FROM),
          path.join(repo.root, `docs/decisions/${DECOMPOSED}`)
        );

        // When - renaming the record in its folder
        const code = mv("docs/decisions/crème.md");

        // Then - the disk finds that name as the record's own file, so the
        // link follows the move
        expect(code).toBe(EXIT_CODES.ok);

        expect(repo.read("docs/decisions/b.md")).toBe(
          REFERRER.replace(DECOMPOSED, "crème.md")
        );
      });
    }
  );
});
