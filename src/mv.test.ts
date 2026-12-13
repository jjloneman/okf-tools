import {
  chmodSync,
  existsSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { useClock, useOutput } from "#test/output";
import { MOVE_FROM, STAMP_AT, STAMP_BY } from "#test/records";
import { isRoot, record, useTestRepo } from "#test/repo";

import type { MvOptions } from "./options/mv.ts";
import type { BundleContext } from "./run-context.ts";

import { EXIT_CODES } from "./exit-codes.ts";
import { runMv } from "./mv.ts";

/**
 * Which disk calls fail from now on, as on a disk that starts refusing them
 * mid-run.
 *
 * - `failRenameFrom` fails every `renameSync` whose source ends in it.
 */
const { disk } = vi.hoisted(() => ({
  disk: { failRenameFrom: undefined as string | undefined },
}));

/*
 * Stands in for a disk that stops letting a file be renamed back after it
 * was renamed once, which no real test machine shows.
 *
 * - Every other call goes to disk for real.
 */
vi.mock(import("node:fs"), async (importOriginal) => {
  const original = await importOriginal();

  return {
    ...original,
    renameSync: (...args: Parameters<typeof original.renameSync>) => {
      const [source] = args;

      if (
        disk.failRenameFrom !== undefined &&
        String(source).endsWith(disk.failRenameFrom)
      ) {
        throw new Error("EIO: i/o error, rename");
      }

      original.renameSync(...args);
    },
  };
});

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** The lines each run prints, emptied before each test, and their output. */
const { errors, infos, output } = useOutput();

useClock(STAMP_AT);

/** The decisions bundle's root index, declared v0.3. */
const INDEX =
  '---\nokf_version: "0.3"\n---\n# Decisions\n\n- [A](a.md) - About A.\n';

/** The moved record: it cites a source file, and links a neighbor. */
const A = [
  "---",
  "type: Decision",
  'title: "A"',
  'description: "About A."',
  "status: draft",
  "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
  "sources:",
  "  - id: code",
  "    resource: ../../src/x.ts",
  "---",
  "",
  "See [B](b.md).[^code]",
  "",
  "[^code]: The code.",
  "",
].join("\n");

/** A signed-off record that links the moved one, and is superseded by it. */
const B = [
  "---",
  "type: Decision",
  'title: "B"',
  'description: "About B."',
  "status: stable",
  "superseded_by: a.md",
  "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
  "verified: { by: human:jjloneman, at: 2026-10-02T13:30:00Z }",
  "---",
  "",
  "Read [A](a.md#why) first.",
  "",
].join("\n");

/** The bundle's log, which links the moved record. */
const LOG = "# Log\n\n## 2026-11-01\n\n- Added [A](a.md).\n";

/** A README outside the bundles, linking the moved record on line 3. */
const README = "# Project\n\nSee [A](docs/decisions/a.md).\n";

beforeEach(() => {
  repo.write("docs/decisions/index.md", INDEX);
  repo.write("docs/references/index.md", '---\nokf_version: "0.3"\n---\n# R\n');
  repo.write(MOVE_FROM, A);
});

afterEach(() => {
  disk.failRenameFrom = undefined;
});

/** Whether a path in the repo exists. */
function exists(filePath: string): boolean {
  return existsSync(path.join(repo.root, filePath));
}

/** Make a folder in the repo. */
function makeFolder(folder: string): void {
  mkdirSync(path.join(repo.root, folder), { recursive: true });
}

/** Run `okf mv` over both bundles, from the repo root. */
function mv(
  options: Partial<
    {
      /** The globs `okf.exclude` leaves out. @example ["docs/x/**"] */
      excludeGlobs: string[];
    } & MvOptions
  > = {}
): number {
  const { excludeGlobs = [], ...overrides } = options;
  const context: BundleContext = {
    bundleDirs: ["docs/decisions", "docs/references"],
    cwd: repo.root,
    excludeGlobs,
    output,
    repoRoot: repo.root,
  };

  return runMv({
    context,
    options: {
      bundles: [],
      by: STAMP_BY,
      from: MOVE_FROM,
      isDryRun: false,
      shouldDraft: false,
      to: "docs/decisions/sub/a.md",
      ...overrides,
    },
  });
}

/** Re-stamp a record's `generated` line for `STAMP_BY` at `STAMP_AT`. */
function restamped(text: string): string {
  return text.replace(
    "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
    `generated: { by: "${STAMP_BY}", at: "${STAMP_AT}" }`
  );
}

describe("runMv", () => {
  describe("a move across folders", () => {
    beforeEach(() => {
      repo.write("docs/decisions/b.md", B);
      repo.write("docs/decisions/log.md", LOG);
      repo.write("README.md", README);
      makeFolder("docs/decisions/sub");
    });

    test("rewrites every link, re-stamping each record it changes", () => {
      // When - moving the record into a subfolder
      const code = mv();

      // Then - every link and path follows it, each record re-stamped
      expect(code).toBe(EXIT_CODES.ok);
      expect(errors).toStrictEqual([]);

      expect(infos).toStrictEqual([
        "Moved docs/decisions/a.md to docs/decisions/sub/a.md.",
        "README.md:3 links to docs/decisions/a.md from outside the bundles; change it by hand.",
        "Rewrote docs/decisions/sub/a.md.",
        "Rewrote docs/decisions/b.md.",
        "Rewrote docs/decisions/index.md.",
        "Rewrote docs/decisions/log.md.",
      ]);

      expect(exists(MOVE_FROM)).toBe(false);

      expect(repo.read("docs/decisions/sub/a.md")).toBe(
        restamped(A)
          .replace("../../src/x.ts", "../../../src/x.ts")
          .replace("[B](b.md)", "[B](../b.md)")
      );

      expect(repo.read("docs/decisions/b.md")).toBe(
        restamped(B)
          .replace("superseded_by: a.md", "superseded_by: sub/a.md")
          .replace("[A](a.md#why)", "[A](sub/a.md#why)")
      );

      expect(repo.read("docs/decisions/index.md")).toBe(
        `${INDEX.replace("(a.md)", "(sub/a.md)")}- [B](b.md) - About B.\n`
      );

      expect(repo.read("docs/decisions/log.md")).toBe(
        LOG.replace("(a.md)", "(sub/a.md)")
      );

      expect(repo.read("README.md")).toBe(README);
    });

    test("--draft sets a stable record it rewrites back to draft", () => {
      // When - moving the record with --draft
      const code = mv({ shouldDraft: true });

      // Then - the signed-off referrer back to draft, its sign-off kept
      expect(code).toBe(EXIT_CODES.ok);

      expect(repo.read("docs/decisions/b.md")).toBe(
        restamped(B)
          .replace("status: stable", "status: draft")
          .replace("superseded_by: a.md", "superseded_by: sub/a.md")
          .replace("[A](a.md#why)", "[A](sub/a.md#why)")
      );
    });

    test("moves a tracked record with git mv", () => {
      // Given - every file committed
      repo.commitAll("add records");

      // When - moving the record
      const code = mv();

      // Then - git sees a rename
      expect(code).toBe(EXIT_CODES.ok);

      expect(repo.git("status", "--porcelain")).toContain(
        "RM docs/decisions/a.md -> docs/decisions/sub/a.md"
      );
    });

    test("moves an untracked record with a plain rename", () => {
      // When - moving the record git doesn't track
      const code = mv();

      // Then - moved on disk, and still untracked
      expect(code).toBe(EXIT_CODES.ok);
      expect(repo.git("ls-files", "docs")).toBe("");
      expect(exists("docs/decisions/sub/a.md")).toBe(true);
    });

    test("--dry-run prints the edits and writes nothing", () => {
      // When - moving the record as a dry run
      const code = mv({ isDryRun: true });

      // Then - a diff for each file, what it would do, and nothing changed
      expect(code).toBe(EXIT_CODES.ok);
      expect(errors).toStrictEqual([]);
      expect(infos).toHaveLength(7);

      const before = String.raw`^--- a\/docs\/decisions\/sub\/a\.md\n`;
      const after = String.raw`\+\+\+ b\/docs\/decisions\/sub\/a\.md\n`;

      expect(infos[0]).toMatch(new RegExp(String.raw`${before}${after}`, "u"));

      expect(
        infos.slice(1, 4).map((diff) => diff.split("\n")[0])
      ).toStrictEqual([
        "--- a/docs/decisions/b.md",
        "--- a/docs/decisions/index.md",
        "--- a/docs/decisions/log.md",
      ]);

      expect(infos.slice(4)).toStrictEqual([
        "Would move docs/decisions/a.md to docs/decisions/sub/a.md.",
        "README.md:3 links to docs/decisions/a.md from outside the bundles; change it by hand.",
        "Dry run: nothing was written.",
      ]);

      expect(repo.read(MOVE_FROM)).toBe(A);
      expect(repo.read("docs/decisions/b.md")).toBe(B);
      expect(exists("docs/decisions/sub/a.md")).toBe(false);
    });

    test("takes a folder as where to go, keeping the file name", () => {
      // When - moving the record to its new folder
      const code = mv({ to: "docs/decisions/sub" });

      // Then - at the same name there
      expect(code).toBe(EXIT_CODES.ok);

      expect(infos[0]).toBe(
        "Moved docs/decisions/a.md to docs/decisions/sub/a.md."
      );

      expect(exists("docs/decisions/sub/a.md")).toBe(true);
    });
  });

  test("leaves an index git ignores alone, as okf check does", () => {
    // Given - the bundle's index, which git ignores
    repo.write(".gitignore", "docs/decisions/index.md\n");

    // When - renaming the record
    const code = mv({ to: "docs/decisions/c.md" });

    // Then - moved, and the index, which the bundle doesn't hold, untouched
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos).toStrictEqual([
      "Moved docs/decisions/a.md to docs/decisions/c.md.",
    ]);

    expect(repo.read("docs/decisions/index.md")).toBe(INDEX);
  });

  test("rewrites the links of a record git ignores", () => {
    // Given - the record, which git ignores, and a subfolder
    repo.write(".gitignore", "docs/decisions/a.md\n");
    makeFolder("docs/decisions/sub");

    // When - moving it into the subfolder
    const code = mv();

    // Then - its own links name the same files from there
    expect(code).toBe(EXIT_CODES.ok);

    expect(repo.read("docs/decisions/sub/a.md")).toBe(
      restamped(A)
        .replace("[B](b.md)", "[B](../b.md)")
        .replace("../../src/x.ts", "../../../src/x.ts")
    );
  });

  test("keeps the text of a record renamed in its folder", () => {
    // Given - a record no other record links, citing nothing
    const lone = record([
      "type: Decision",
      'title: "A"',
      'description: "About A."',
    ]);
    repo.write(MOVE_FROM, lone);

    // When - renaming it in its folder
    const code = mv({ to: "docs/decisions/c.md" });

    // Then - its text as it was, and only the index line rewritten
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos).toStrictEqual([
      "Moved docs/decisions/a.md to docs/decisions/c.md.",
      "Rewrote docs/decisions/index.md.",
    ]);

    expect(repo.read("docs/decisions/c.md")).toBe(lone);

    expect(repo.read("docs/decisions/index.md")).toBe(
      INDEX.replace("(a.md)", "(c.md)")
    );
  });

  describe("links from outside the bundles", () => {
    test("lists each, and rewrites none", () => {
      // Given - a README, an excluded file in the bundle, and a file whose
      // path field names the record in a block scalar
      const excluded = "# Drafts\n\nOld [A](../a.md).\n\nAgain [A](/a.md).\n";
      const refusing =
        "---\nsuperseded_by: |-\n  ../docs/decisions/a.md\n---\n\n# N\n";
      repo.write("README.md", README);
      repo.write("docs/decisions/drafts/x.md", excluded);
      repo.write("notes/n.md", refusing);
      repo.write("notes/plain.md", "# Plain\n\nNo links.\n");

      // When - renaming the record, leaving the drafts out
      const code = mv({
        excludeGlobs: ["docs/decisions/drafts/**"],
        to: "docs/decisions/c.md",
      });

      // Then - each place listed, and none rewritten
      expect(code).toBe(EXIT_CODES.ok);

      expect(infos.filter((line) => line.includes("outside"))).toStrictEqual([
        "README.md:3 links to docs/decisions/a.md from outside the bundles; change it by hand.",
        "docs/decisions/drafts/x.md:3 links to docs/decisions/a.md from outside the bundles; change it by hand.",
        "docs/decisions/drafts/x.md:5 links to docs/decisions/a.md from outside the bundles; change it by hand.",
        "notes/n.md links to docs/decisions/a.md from outside the bundles; change it by hand.",
      ]);

      expect(repo.read("README.md")).toBe(README);
      expect(repo.read("docs/decisions/drafts/x.md")).toBe(excluded);
      expect(repo.read("notes/n.md")).toBe(refusing);
    });

    test("leaves out a link to another file that isn't normalized", () => {
      // Given - a README linking a neighbor by a path not normalized
      repo.write(
        "README.md",
        "# Project\n\nSee [B](docs/../docs/decisions/b.md).\n"
      );

      // When - renaming the record
      const code = mv({ to: "docs/decisions/c.md" });

      // Then - nothing listed, since it doesn't link the record
      expect(code).toBe(EXIT_CODES.ok);

      expect(infos.filter((line) => line.includes("outside"))).toStrictEqual(
        []
      );
    });

    test("skips a Markdown path that's gone from disk or a symlink", () => {
      // Given - a committed file since deleted, and a symlink to the README
      repo.write("gone.md", "[A](docs/decisions/a.md)\n");
      repo.write("README.md", README);
      repo.commitAll("add files");
      rmSync(path.join(repo.root, "gone.md"));
      symlinkSync("README.md", path.join(repo.root, "linked.md"));

      // When - renaming the record
      const code = mv({ to: "docs/decisions/c.md" });

      // Then - only the README listed
      expect(code).toBe(EXIT_CODES.ok);

      expect(infos.filter((line) => line.includes("outside"))).toStrictEqual([
        "README.md:3 links to docs/decisions/a.md from outside the bundles; change it by hand.",
      ]);
    });
  });

  describe("refusals, which write nothing", () => {
    test.each([
      {
        description: "a --by that isn't an actor",
        options: { by: "claude code" },
        reason:
          '"claude code" isn\'t an actor a record can hold, such as human:jjloneman.',
      },
      {
        description: "a source that isn't a record",
        options: { from: "docs/decisions/index.md" },
        reason:
          "docs/decisions/index.md isn't a record in docs/decisions, docs/references.",
      },
      {
        description: "a destination that's already there",
        options: { to: "docs/decisions/b.md" },
        reason: "docs/decisions/b.md already exists.",
      },
      {
        description: "a destination outside the repo",
        options: { to: "../outside.md" },
        reason:
          "../outside.md isn't a record path in docs/decisions, docs/references.",
      },
      {
        description: "a destination outside the bundles",
        options: { to: "notes/a.md" },
        reason:
          "notes/a.md isn't a record path in docs/decisions, docs/references.",
      },
      {
        description: "a destination in another bundle",
        options: { to: "docs/references/a.md" },
        reason:
          "docs/references/a.md isn't in the bundle docs/decisions/a.md is in; okf mv moves a record only within its bundle.",
      },
    ])("refuses $description", ({ options, reason }) => {
      // Given - a neighbor, and a folder outside the bundles
      repo.write("docs/decisions/b.md", B);
      makeFolder("notes");

      // When - moving the record so
      const code = mv(options);

      // Then - why, and nothing moved
      expect(code).toBe(EXIT_CODES.failure);
      expect(errors[0]).toBe(reason);
      expect(repo.read(MOVE_FROM)).toBe(A);
    });

    test.each([
      {
        description: "a source with no frontmatter",
        reason: "docs/decisions/a.md has no frontmatter block.",
        setUp: (): void => {
          repo.write(MOVE_FROM, "# A\n");
        },
        to: "docs/decisions/c.md",
      },
      {
        description: "a destination that's the source",
        reason: "docs/decisions/a.md is already there.",
        setUp: (): void => undefined,
        to: MOVE_FROM,
      },
      {
        description: "a destination that differs only in case",
        reason:
          "docs/decisions/A.md differs from docs/decisions/a.md only in case; rename it with git mv by hand.",
        setUp: (): void => undefined,
        to: "docs/decisions/A.md",
      },
      {
        description: "a bundle declared okf_version 0.2",
        reason:
          "docs/decisions isn't declared okf_version 0.3 or later, so a bare link in it may name a file from the bundle root; run okf migrate first.",
        setUp: (): void => {
          repo.write("docs/decisions/index.md", INDEX.replace("0.3", "0.2"));
        },
        to: "docs/decisions/c.md",
      },
      {
        description: "a bundle that declares no version",
        reason:
          "docs/decisions isn't declared okf_version 0.3 or later, so a bare link in it may name a file from the bundle root; run okf migrate first.",
        setUp: (): void => {
          repo.write("docs/decisions/index.md", "# Decisions\n");
        },
        to: "docs/decisions/c.md",
      },
      {
        description: "a bundle with no index.md",
        reason:
          "docs/decisions isn't declared okf_version 0.3 or later, so a bare link in it may name a file from the bundle root; run okf migrate first.",
        setUp: (): void => {
          rmSync(path.join(repo.root, "docs/decisions/index.md"));
        },
        to: "docs/decisions/c.md",
      },
      {
        description: "a bundle index with invalid YAML",
        reason:
          "docs/decisions isn't declared okf_version 0.3 or later, so a bare link in it may name a file from the bundle root; run okf migrate first.",
        setUp: (): void => {
          repo.write(
            "docs/decisions/index.md",
            '---\nokf_version: ["0.3"\n---\n# Decisions\n'
          );
        },
        to: "docs/decisions/c.md",
      },
      {
        description: "a referrer whose frontmatter uses an anchor",
        reason:
          "docs/decisions/b.md: uses YAML anchors or aliases, which okf mv doesn't edit, since a change would reach every alias; edit it by hand",
        setUp: (): void => {
          repo.write(
            "docs/decisions/b.md",
            "---\ntype: Decision\nsuperseded_by: a.md\nx-base: &base v\n---\n"
          );
        },
        to: "docs/decisions/c.md",
      },
      {
        description: "a referrer whose re-stamp refuses",
        reason: "docs/decisions/b.md: no frontmatter block",
        setUp: (): void => {
          repo.write("docs/decisions/b.md", "# B\n\nSee [A](a.md).\n");
        },
        to: "docs/decisions/c.md",
      },
      {
        description: "a file in the bundle that isn't UTF-8",
        reason: "docs/decisions/latin1.md can't be read: it isn't valid UTF-8.",
        setUp: (): void => {
          writeFileSync(
            path.join(repo.root, "docs/decisions/latin1.md"),
            Buffer.from("# Café\n", "latin1")
          );
        },
        to: "docs/decisions/c.md",
      },
      {
        description: "an index that can't be synced",
        reason:
          "docs/decisions/index.md can't be synced: it has 2 tag-index:start markers",
        setUp: (): void => {
          repo.write(
            "docs/decisions/index.md",
            `${INDEX}\n<!-- tag-index:start -->\n<!-- tag-index:start -->\n<!-- tag-index:end -->\n`
          );
        },
        to: "docs/decisions/c.md",
      },
    ])("refuses $description", ({ reason, setUp, to }) => {
      // Given - the bundle so
      setUp();
      const before = repo.read(MOVE_FROM);

      // When - moving the record
      const code = mv({ to });

      // Then - why, and nothing moved
      expect(code).toBe(EXIT_CODES.failure);
      expect(errors).toStrictEqual([reason, "Nothing was written."]);
      expect(infos).toStrictEqual([]);
      expect(repo.read(MOVE_FROM)).toBe(before);
      expect(exists("docs/decisions/c.md")).toBe(false);
    });

    test("refuses when git can't list the working tree", () => {
      // Given - an index file git can't read
      repo.write(".git/index", "not an index");

      // When - moving the record
      const code = mv({ to: "docs/decisions/c.md" });

      // Then - why, and nothing moved
      expect(code).toBe(EXIT_CODES.failure);

      expect(errors).toStrictEqual([
        expect.stringMatching(/^Couldn't list the files git tracks: /u),
        "Nothing was written.",
      ]);

      expect(repo.read(MOVE_FROM)).toBe(A);
    });
  });

  describe("when the move or a write fails", () => {
    beforeEach(() => {
      repo.write("docs/decisions/b.md", B);
    });

    test("writes nothing when git mv fails", () => {
      // Given - a tracked record, and git's index held by another process
      repo.commitAll("add records");
      repo.write(".git/index.lock", "");

      // When - moving the record
      const code = mv({ to: "docs/decisions/c.md" });

      // Then - why, and every file as it was
      expect(code).toBe(EXIT_CODES.failure);

      const move = String.raw`^Couldn't move docs\/decisions\/a\.md`;
      const target = String.raw` to docs\/decisions\/c\.md:`;
      const lock = String.raw` [\s\S]*index\.lock`;
      const outcome = String.raw`[\s\S]*\nNothing was written\.$`;

      expect(errors).toStrictEqual([
        expect.stringMatching(
          new RegExp(String.raw`${move}${target}${lock}${outcome}`, "u")
        ),
      ]);

      expect(repo.read(MOVE_FROM)).toBe(A);
      expect(repo.read("docs/decisions/b.md")).toBe(B);
    });

    test.skipIf(isRoot)("writes nothing when a plain rename fails", () => {
      // Given - an untracked record, and a folder no one can write
      makeFolder("docs/decisions/sub");
      const folder = path.join(repo.root, "docs/decisions/sub");
      chmodSync(folder, 0o555);

      try {
        // When - moving the record there
        const code = mv();

        // Then - why, and every file as it was
        expect(code).toBe(EXIT_CODES.failure);

        const move = String.raw`^Couldn't move docs\/decisions\/a\.md`;
        const target = String.raw` to docs\/decisions\/sub\/a\.md:`;
        const failure = String.raw` EACCES[^\n]*`;
        const outcome = String.raw`\nNothing was written\.$`;

        expect(errors).toStrictEqual([
          expect.stringMatching(
            new RegExp(String.raw`${move}${target}${failure}${outcome}`, "u")
          ),
        ]);

        expect(repo.read(MOVE_FROM)).toBe(A);
        expect(repo.read("docs/decisions/b.md")).toBe(B);
      } finally {
        chmodSync(folder, 0o755);
      }
    });

    test.skipIf(isRoot)("moves the record back when a write fails", () => {
      // Given - a referrer no one can write
      const referrer = path.join(repo.root, "docs/decisions/b.md");
      chmodSync(referrer, 0o444);

      try {
        // When - renaming the record
        const code = mv({ to: "docs/decisions/c.md" });

        // Then - why, the record back where it was, and nothing changed
        expect(code).toBe(EXIT_CODES.failure);

        const record = String.raw`^Couldn't write docs\/decisions\/b\.md:`;
        const failure = String.raw` EACCES[^\n]*`;
        const outcome = String.raw`\nNo files changed\.`;
        const restored = String.raw`\nThe record is back at `;
        const original = String.raw`docs\/decisions\/a\.md\.$`;

        expect(errors).toStrictEqual([
          expect.stringMatching(
            new RegExp(
              [record, failure, outcome, restored, original].join(""),
              "u"
            )
          ),
        ]);

        expect(repo.read(MOVE_FROM)).toBe(A);
        expect(exists("docs/decisions/c.md")).toBe(false);
        expect(repo.read("docs/decisions/b.md")).toBe(B);
        expect(repo.read("docs/decisions/index.md")).toBe(INDEX);
      } finally {
        chmodSync(referrer, 0o644);
      }
    });

    test.skipIf(isRoot)(
      "says where the record is when moving it back fails",
      () => {
        // Given - a referrer no one can write, and renames back failing
        const referrer = path.join(repo.root, "docs/decisions/b.md");
        chmodSync(referrer, 0o444);
        disk.failRenameFrom = "docs/decisions/c.md";

        try {
          // When - renaming the record
          const code = mv({ to: "docs/decisions/c.md" });

          // Then - both failures, and the record left at its new path
          expect(code).toBe(EXIT_CODES.failure);

          const record = String.raw`^Couldn't write docs\/decisions\/b\.md:`;
          const failure = String.raw` EACCES[^\n]*`;
          const outcome = String.raw`\nNo files changed\.`;
          const move = String.raw`\nCouldn't move docs\/decisions\/c\.md`;
          const target = String.raw` to docs\/decisions\/a\.md:`;
          const ioError = String.raw` EIO: i\/o error, rename;`;
          const leftover = String.raw` it's left at docs\/decisions\/c\.md\.$`;

          expect(errors).toStrictEqual([
            expect.stringMatching(
              new RegExp(
                [
                  record,
                  failure,
                  outcome,
                  move,
                  target,
                  ioError,
                  leftover,
                ].join(""),
                "u"
              )
            ),
          ]);

          expect(exists(MOVE_FROM)).toBe(false);
          expect(repo.read("docs/decisions/c.md")).toBe(A);
        } finally {
          chmodSync(referrer, 0o644);
        }
      }
    );
  });
});
