import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { forInvocation, INVOCATIONS, useCli } from "#test/cli";
import { draftRecord } from "#test/repo";

import { EXIT_CODES } from "../exit-codes.ts";
import { runInteractive } from "../interactive.ts";

// The prompts are covered in interactive.test.ts; here only the dispatch is.
vi.mock(import("../interactive.ts"), () => ({
  runInteractive: vi.fn(() => Promise.resolve(EXIT_CODES.ok)),
}));

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo } = useCli();

afterEach(() => {
  vi.mocked(runInteractive).mockClear();
});

describe.each(INVOCATIONS)("as $command", (invocation) => {
  const { runCli, runIn } = forInvocation({ invocation, repo });

  describe("run, before any records are read", () => {
    test("prints the usage for --help", async () => {
      // When - asking for help
      const code = await runIn(["--help"]);

      // Then - the usage on stdout
      expect(code).toBe(0);

      expect(infos.join("\n")).toContain(
        `${invocation.prefix} usage: ${invocation.command} [options]`
      );
    });

    test("prints the problem and the usage for bad arguments", async () => {
      // When - passing --yes alone
      const code = await runIn(["--yes"]);

      // Then - both on stderr
      expect(code).toBe(1);
      expect(errors.join("\n")).toContain("needs --changed");

      expect(errors.join("\n")).toContain(
        `${invocation.prefix} usage: ${invocation.command} [options]`
      );
    });

    test("refuses the prompts without a terminal", async () => {
      // Given - a bundle to scan
      repo.write("docs/decisions/a.md", draftRecord("A"));
      repo.write("docs/references/b.md", draftRecord("B"));

      // When - running without --yes or a terminal
      const code = await runIn([]);

      // Then - a pointer to --yes
      expect(code).toBe(1);

      expect(errors.join("\n")).toContain(
        "pass --yes with --changed or record paths"
      );

      expect(runInteractive).not.toHaveBeenCalled();
    });

    test.each([
      {
        args: [],
        description: "a directory outside any repo",
        directory: "/",
        expected: "Couldn't find the repo root",
      },
      {
        args: ["--bundle", "missing"],
        description: "a missing bundle",
        directory: ".",
        expected: "No bundle directory at",
      },
      {
        args: ["--by", "has space", "--bundle", "."],
        description: "an unusable actor",
        directory: ".",
        expected: "isn't an actor a record can hold",
      },
      {
        args: ["--by", "human:ana (Ana Lima)", "--bundle", "."],
        description: "an actor written with a name",
        directory: ".",
        expected: `"human:ana (Ana Lima)" writes a name after the actor, which okf check --strict fails in a record. Use "human:ana", and save the name with: okf config displayNames set --actor 'human:ana' 'Ana Lima'. To move names already in records, run okf migrate-names.`,
      },
    ])("fails on $description", async ({ args, directory, expected }) => {
      // When - running there
      const code = await runCli({
        args,
        cwd: directory === "/" ? "/" : path.join(repo.root, directory),
        isInteractive: true,
      });

      // Then - why, on stderr
      expect(code).toBe(1);
      expect(errors.join("\n")).toContain(expected);
    });

    test("fails on an unreadable package.json", async () => {
      // Given - a repo whose package.json isn't JSON
      repo.write("package.json", "{");
      repo.commitAll("break package.json");

      // When - running
      const code = await runIn(["--bundle", "."]);

      // Then - why
      expect(code).toBe(1);
      expect(errors.join("\n")).toContain("package.json isn't valid JSON");
    });

    test("runs with flags alone when there is no package.json", async () => {
      // Given - a repo without a package.json, with one draft
      repo.git("rm", "--quiet", "package.json");
      repo.commitAll("drop package.json");
      repo.write("decisions/a.md", draftRecord("A"));

      // When - verifying it with flags
      const code = await runIn([
        "--yes",
        "--bundle",
        "decisions",
        "--by",
        "human:jjloneman",
        "decisions/a.md",
      ]);

      // Then - verified
      expect(code).toBe(0);

      expect(repo.read("decisions/a.md")).toContain(
        'verified: { by: "human:jjloneman"'
      );
    });

    test("still signs as a configured actor written with a name", async () => {
      // Given - verifiedBy in the old form, which okf migrate-names moves
      repo.write(
        "package.json",
        JSON.stringify({
          okf: { bundles: ["decisions"], verifiedBy: "human:ana (Ana Lima)" },
        })
      );

      repo.write("decisions/a.md", draftRecord("A"));
      repo.commitAll("add a");

      // When - verifying with no --by
      const code = await runIn(["--yes", "--no-commit", "decisions/a.md"]);

      // Then - signed as configured
      expect(code).toBe(0);

      expect(repo.read("decisions/a.md")).toContain(
        'verified: { by: "human:ana (Ana Lima)"'
      );
    });
  });

  describe("run, interactively", () => {
    test("hands a terminal run to the prompts with the resolved context", async () => {
      // Given - both bundles exist
      repo.write("docs/decisions/a.md", draftRecord("A"));
      repo.write("docs/references/b.md", draftRecord("B"));

      // When - running in a terminal from a subdirectory
      const code = await runCli({
        args: ["--no-commit"],
        cwd: path.join(repo.root, "docs"),
        isInteractive: true,
      });

      // Then - the prompts get the bundles from the root
      expect(code).toBe(0);

      expect(runInteractive).toHaveBeenCalledWith({
        bundleDirs: ["docs/decisions", "docs/references"],
        cwd: path.join(repo.root, "docs"),
        excludeGlobs: [],
        output: {
          data: expect.any(Function) as unknown,
          error: expect.any(Function) as unknown,
          info: expect.any(Function) as unknown,
        },
        repoRoot: repo.root,
        shouldAskDisplayName: true,
        shouldCommit: false,
        style: "match",
        verifiedBy: "human:jjloneman",
      });
    });

    test("reports an unexpected error instead of throwing", async () => {
      // Given - both bundles, and prompts that throw
      repo.write("docs/decisions/a.md", draftRecord("A"));
      repo.write("docs/references/b.md", draftRecord("B"));

      vi.mocked(runInteractive).mockRejectedValueOnce(
        new Error("prompts broke")
      );

      // When - running in a terminal
      const code = await runCli({
        args: [],
        cwd: repo.root,
        isInteractive: true,
      });

      // Then - the error, as a failure
      expect(code).toBe(1);
      expect(errors.join("\n")).toContain("prompts broke");
    });
  });

  describe("run --yes, given records that are bytes, not only text", () => {
    /** A draft whose body holds a Latin-1 é, a byte that isn't valid UTF-8. */
    const LATIN1_DRAFT = Buffer.concat([
      Buffer.from(draftRecord("Latin-1")),
      Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]),
    ]);

    /** A draft with a byte order mark and a UTF-8 é in its body. */
    const UTF8_DRAFT = Buffer.from(`\uFEFF${draftRecord("UTF-8")}café\n`);

    /** Read a file's bytes, relative to the repo root. */
    function readBytes(filePath: string): Buffer {
      return readFileSync(path.join(repo.root, filePath));
    }

    /** Write a file's bytes, relative to the repo root. */
    function writeBytes(params: {
      /** The bytes to write. @example Buffer.from("a") */
      bytes: Buffer;

      /** The file's path, relative to the repo root. @example "a.md" */
      filePath: string;
    }): void {
      const { bytes, filePath } = params;

      writeFileSync(path.join(repo.root, filePath), bytes);
    }

    beforeEach(() => {
      repo.write("docs/decisions/b.md", draftRecord("B"));
      repo.write("docs/references/c.md", draftRecord("C"));
    });

    test("refuses a record that isn't valid UTF-8, leaving its bytes alone", async () => {
      // Given - a draft whose body isn't valid UTF-8
      writeBytes({ bytes: LATIN1_DRAFT, filePath: "docs/decisions/a.md" });

      // When - verifying it with a good one
      const code = await runIn([
        "--yes",
        "--no-commit",
        "docs/decisions/a.md",
        "docs/decisions/b.md",
      ]);

      // Then - the reason, as a failure, and neither file changed
      expect(code).toBe(1);

      expect(errors.join("\n")).toContain(
        "docs/decisions/a.md can't be read: it isn't valid UTF-8."
      );

      expect(readBytes("docs/decisions/a.md")).toStrictEqual(LATIN1_DRAFT);
      expect(repo.read("docs/decisions/b.md")).toBe(draftRecord("B"));
    });

    test("restores a record's exact bytes when a later write fails", async () => {
      // Given - a draft with a byte order mark and an é, then a read-only one
      writeBytes({ bytes: UTF8_DRAFT, filePath: "docs/decisions/a.md" });
      chmodSync(path.join(repo.root, "docs/decisions/b.md"), 0o444);

      // When - verifying both, so the second write fails after the first
      const code = await runIn([
        "--yes",
        "--no-commit",
        "docs/decisions/a.md",
        "docs/decisions/b.md",
      ]);

      // Then - "No files changed" holds byte for byte
      expect(code).toBe(1);
      expect(errors.join("\n")).toContain("No files changed");
      expect(readBytes("docs/decisions/a.md")).toStrictEqual(UTF8_DRAFT);
    });

    test("keeps a byte order mark when it verifies a record", async () => {
      // Given - a draft with a byte order mark and an é
      writeBytes({ bytes: UTF8_DRAFT, filePath: "docs/decisions/a.md" });

      // When - verifying it
      const code = await runIn(["--yes", "--no-commit", "docs/decisions/a.md"]);

      // Then - the same bytes before and after the frontmatter edit
      const after = readBytes("docs/decisions/a.md").toString("utf8");

      expect(code).toBe(0);
      expect(after.startsWith("\uFEFF---\n")).toBe(true);
      expect(after).toContain("status: stable");
      expect(after.endsWith("café\n")).toBe(true);
    });
  });
});
