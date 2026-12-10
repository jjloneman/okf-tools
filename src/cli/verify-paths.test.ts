import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { forInvocation, INVOCATIONS, useCli } from "#test/cli";
import { DISK_SPELLING, draftRecord } from "#test/repo";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo } = useCli();

describe.each(INVOCATIONS)("as $command", (invocation) => {
  const { runCli, runIn } = forInvocation({ invocation, repo });

  describe("run --yes, given a symlink in the repo", () => {
    /** The reason a linked path is refused, after the path it leads to. */
    const LINK_EXPLANATION =
      "Records are edited only at their own path, since git commits a symlink, not the file it points to.";

    let outsideDir: string;

    beforeEach(() => {
      outsideDir = realpathSync(
        mkdtempSync(path.join(tmpdir(), "okf-outside-"))
      );

      mkdirSync(path.join(repo.root, "docs/references"), { recursive: true });
    });

    afterEach(() => {
      rmSync(outsideDir, { force: true, recursive: true });
    });

    test("never writes through a record linked to a file outside the repo", async () => {
      // Given - a record that is a symlink to a draft outside the repo
      const outside = path.join(outsideDir, "elsewhere.md");

      writeFileSync(outside, draftRecord("Elsewhere"));
      mkdirSync(path.join(repo.root, "docs/decisions"), { recursive: true });
      symlinkSync(outside, path.join(repo.root, "docs/decisions/link.md"));

      // When - verifying it
      const code = await runIn([
        "--yes",
        "--no-commit",
        "docs/decisions/link.md",
      ]);

      // Then - refused, naming where it leads, and the file left alone
      expect({ code, errors }).toStrictEqual({
        code: 1,
        errors: [
          `${invocation.prefix} docs/decisions/link.md is a symlink, or inside one, to ${outside}. ${LINK_EXPLANATION}`,
        ],
      });

      expect(readFileSync(outside, "utf8")).toBe(draftRecord("Elsewhere"));
    });

    test.each([
      {
        description: "a file elsewhere in the repo",
        target: "../../drafts/real.md",
        targetPath: "drafts/real.md",
      },
      {
        description: "another record in the same bundle",
        target: "b.md",
        targetPath: "docs/decisions/b.md",
      },
    ])(
      "refuses a record linked to $description, leaving it committed",
      async ({ target, targetPath }) => {
        // Given - a committed record that is a symlink to a committed draft
        repo.write(targetPath, draftRecord("Real"));
        mkdirSync(path.join(repo.root, "docs/decisions"), { recursive: true });
        symlinkSync(target, path.join(repo.root, "docs/decisions/link.md"));
        repo.commitAll("add a linked record");

        // When - verifying the link, committing
        const code = await runIn(["--yes", "docs/decisions/link.md"]);

        // Then - refused, with nothing written
        expect({ code, errors }).toStrictEqual({
          code: 1,
          errors: [
            `${invocation.prefix} docs/decisions/link.md is a symlink, or inside one, to ${path.join(repo.root, targetPath)}. ${LINK_EXPLANATION}`,
          ],
        });

        expect(repo.git("status", "--porcelain")).toBe("");
      }
    );

    test("fails a --changed run that finds a linked record", async () => {
      // Given - a new record that is a symlink to a draft
      repo.write("drafts/real.md", draftRecord("Real"));
      mkdirSync(path.join(repo.root, "docs/decisions"), { recursive: true });

      symlinkSync(
        "../../drafts/real.md",
        path.join(repo.root, "docs/decisions/link.md")
      );

      // When - verifying every changed record
      const code = await runIn(["--yes", "--no-commit", "--changed"]);

      // Then - refused, with the draft left alone
      expect(code).toBe(1);

      expect(errors.join("\n")).toContain(
        "docs/decisions/link.md is a symlink, or inside one"
      );

      expect(repo.read("drafts/real.md")).toBe(draftRecord("Real"));
    });

    test("refuses a bundle reached through a symlink", async () => {
      // Given - a committed bundle directory that is a symlink to a folder
      repo.write("real/a.md", draftRecord("A"));
      mkdirSync(path.join(repo.root, "docs"), { recursive: true });
      symlinkSync("../real", path.join(repo.root, "docs/decisions"));
      repo.commitAll("add a behind a symlink");

      // When - verifying the record through the linked bundle
      const code = await runIn(["--yes", "docs/decisions/a.md"]);

      // Then - refused before any record is read, with nothing written
      expect({ code, errors }).toStrictEqual({
        code: 1,
        errors: [
          `${invocation.prefix} The bundle ${path.join(repo.root, "docs/decisions")} is a symlink, or inside one, to ${path.join(repo.root, "real")}. ${LINK_EXPLANATION}`,
        ],
      });

      expect(repo.git("status", "--porcelain")).toBe("");
    });
  });

  describe("run --yes, given another spelling of a path", () => {
    /** The record's name, decomposed, as some tools write it. */
    const DECOMPOSED = "docs/decisions/cafe\u0301.md";

    /** The same name, composed, as git on macOS prints it. */
    const COMPOSED = "docs/decisions/caf\u00e9.md";

    let outsideDir: string;

    beforeEach(() => {
      outsideDir = realpathSync(
        mkdtempSync(path.join(tmpdir(), "okf-outside-"))
      );

      mkdirSync(path.join(repo.root, "docs/references"), { recursive: true });
    });

    afterEach(() => {
      rmSync(outsideDir, { force: true, recursive: true });
    });

    test("signs a record when the cwd reaches the repo through a symlink", async () => {
      // Given - a symlink to the repo, and a draft
      const link = path.join(outsideDir, "repo-link");

      symlinkSync(repo.root, link);
      repo.write("docs/decisions/a.md", draftRecord("A"));

      // When - verifying it from the linked path
      const code = await runCli({
        args: ["--yes", "docs/decisions/a.md"],
        cwd: link,
        isInteractive: false,
      });

      // Then - signed and committed at its path in the repo
      expect({ code, errors }).toStrictEqual({ code: 0, errors: [] });
      expect(repo.git("status", "--porcelain")).toBe("");

      expect(repo.git("show", "--name-only", "--format=", "HEAD")).toBe(
        "docs/decisions/a.md\n"
      );
    });

    test.skipIf(!DISK_SPELLING.isCaseInsensitive)(
      "signs a record from a cwd spelled in another case",
      async () => {
        // Given - a draft, and the repo root spelled in upper case
        repo.write("docs/decisions/a.md", draftRecord("A"));

        // When - verifying it from that spelling
        const code = await runCli({
          args: ["--yes", "docs/decisions/a.md"],
          cwd: repo.root.toUpperCase(),
          isInteractive: false,
        });

        // Then - signed and committed
        expect({ code, errors }).toStrictEqual({ code: 0, errors: [] });
        expect(repo.git("status", "--porcelain")).toBe("");
      }
    );

    test.skipIf(!DISK_SPELLING.isCaseInsensitive)(
      "finds a changed record when the bundle is configured in another case",
      async () => {
        // Given - a bundle configured in another case, and a new draft in it
        repo.write(
          "package.json",
          JSON.stringify({
            okf: { bundles: ["docs/Decisions"], verifiedBy: "human:jjloneman" },
          })
        );

        repo.commitAll("configure the bundle");
        repo.write("docs/decisions/a.md", draftRecord("A"));

        // When - verifying every changed record
        const code = await runIn(["--yes", "--changed"]);

        // Then - found under git's spelling, signed and committed
        expect({ code, errors }).toStrictEqual({ code: 0, errors: [] });
        expect(repo.git("status", "--porcelain")).toBe("");

        expect(repo.git("show", "--name-only", "--format=", "HEAD")).toBe(
          "docs/decisions/a.md\n"
        );
      }
    );

    test.skipIf(!DISK_SPELLING.isCaseInsensitive)(
      "commits a record named, with its bundle, in another case",
      async () => {
        // Given - a committed draft
        repo.write("docs/decisions/a.md", draftRecord("A"));
        repo.commitAll("add a");

        // When - naming the bundle and the record in another case
        const code = await runIn([
          "--yes",
          "--bundle",
          "docs/Decisions",
          "DOCS/Decisions/A.md",
        ]);

        // Then - signed and committed at the path git knows
        expect({ code, errors }).toStrictEqual({ code: 0, errors: [] });
        expect(repo.git("status", "--porcelain")).toBe("");
        expect(repo.read("docs/decisions/a.md")).toContain("status: stable");
      }
    );

    test.skipIf(!DISK_SPELLING.isCaseInsensitive)(
      "refuses the bundle's index.md named in another case",
      async () => {
        // Given - a bundle with an index
        repo.write("docs/decisions/index.md", draftRecord("Index"));

        // When - naming the index in another case
        const code = await runIn(["--yes", "docs/decisions/INDEX.md"]);

        // Then - refused as not a record
        expect({ code, errors }).toStrictEqual({
          code: 1,
          errors: [
            `${invocation.prefix} docs/decisions/INDEX.md isn't a record in docs/decisions, docs/references.`,
          ],
        });
      }
    );

    test.skipIf(!DISK_SPELLING.isCaseInsensitive)(
      "keeps git's spelling when the disk's differs only in case",
      async () => {
        // Given - a committed draft whose folder was renamed only in case on
        // disk, so git still spells it as configured
        repo.write("docs/decisions/a.md", draftRecord("A"));
        repo.commitAll("add a");

        renameSync(
          path.join(repo.root, "docs/decisions"),
          path.join(repo.root, "docs/Decisions")
        );

        repo.write("docs/decisions/a.md", `${draftRecord("A")}\nMore.\n`);

        // When - verifying every changed record
        const code = await runIn(["--yes", "--changed"]);

        // Then - found, signed and committed under git's spelling
        expect({ code, errors }).toStrictEqual({ code: 0, errors: [] });

        expect(repo.git("show", "--name-only", "--format=", "HEAD")).toBe(
          "docs/decisions/a.md\n"
        );
      }
    );

    test.skipIf(!DISK_SPELLING.isCaseInsensitive)(
      "commits a record named as the disk spells it after a rename in case",
      async () => {
        // Given - a committed draft renamed only in case on disk
        repo.write("docs/decisions/a.md", draftRecord("A"));
        repo.commitAll("add a");

        renameSync(
          path.join(repo.root, "docs/decisions/a.md"),
          path.join(repo.root, "docs/decisions/A.md")
        );

        // When - naming it as the disk spells it
        const code = await runIn(["--yes", "docs/decisions/A.md"]);

        // Then - signed and committed at the path git knows
        expect({ code, errors }).toStrictEqual({ code: 0, errors: [] });
        expect(repo.git("status", "--porcelain")).toBe("");

        expect(repo.git("show", "--name-only", "--format=", "HEAD")).toBe(
          "docs/decisions/a.md\n"
        );
      }
    );

    test.skipIf(!DISK_SPELLING.isCaseInsensitive)(
      "commits a new record in a bundle folder renamed only in case on disk",
      async () => {
        // Given - the bundle's folder renamed only in case on disk, and a new
        // draft in it
        repo.write("docs/decisions/a.md", draftRecord("A"));
        repo.commitAll("add a");

        renameSync(
          path.join(repo.root, "docs/decisions"),
          path.join(repo.root, "docs/Decisions")
        );

        repo.write("docs/Decisions/b.md", draftRecord("B"));

        // When - naming it as the disk spells it
        const code = await runIn(["--yes", "docs/Decisions/b.md"]);

        // Then - signed and committed under git's spelling of the folder
        expect({ code, errors }).toStrictEqual({ code: 0, errors: [] });
        expect(repo.git("status", "--porcelain")).toBe("");

        expect(repo.git("show", "--name-only", "--format=", "HEAD")).toBe(
          "docs/decisions/b.md\n"
        );
      }
    );

    test.skipIf(!DISK_SPELLING.isCaseInsensitive)(
      "finds a new record in a bundle folder renamed only in case on disk",
      async () => {
        // Given - the bundle's folder renamed only in case on disk, and a new
        // draft in it
        repo.write("docs/decisions/a.md", draftRecord("A"));
        repo.commitAll("add a");

        renameSync(
          path.join(repo.root, "docs/decisions"),
          path.join(repo.root, "docs/Decisions")
        );

        repo.write("docs/Decisions/b.md", draftRecord("B"));

        // When - verifying every changed record
        const code = await runIn(["--yes", "--changed"]);

        // Then - found, signed and committed under git's spelling of the
        // folder
        expect({ code, errors }).toStrictEqual({ code: 0, errors: [] });
        expect(repo.git("status", "--porcelain")).toBe("");

        expect(repo.git("show", "--name-only", "--format=", "HEAD")).toBe(
          "docs/decisions/b.md\n"
        );
      }
    );

    test.skipIf(!DISK_SPELLING.isNormalizationInsensitive)(
      "finds a changed record in a bundle whose folder is decomposed",
      async () => {
        // Given - a bundle configured composed, its folder decomposed on disk
        repo.write(
          "package.json",
          JSON.stringify({
            okf: { bundles: ["docs/caf\u00e9"], verifiedBy: "human:jjloneman" },
          })
        );

        repo.commitAll("configure the bundle");
        repo.write("docs/cafe\u0301/a.md", draftRecord("A"));

        // When - verifying every changed record
        const code = await runIn(["--yes", "--changed"]);

        // Then - found, signed and committed
        expect({ code, errors }).toStrictEqual({ code: 0, errors: [] });
        expect(repo.git("status", "--porcelain")).toBe("");
      }
    );

    test("commits a record whose name is decomposed Unicode", async () => {
      // Given - a committed draft whose file name is decomposed
      repo.write(DECOMPOSED, draftRecord("Cafe"));
      repo.commitAll("add cafe");

      // When - naming it as the disk spells it
      const code = await runIn(["--yes", DECOMPOSED]);

      // Then - signed and committed
      expect({ code, errors }).toStrictEqual({ code: 0, errors: [] });
      expect(repo.git("status", "--porcelain")).toBe("");
    });

    test.skipIf(!DISK_SPELLING.isNormalizationInsensitive)(
      "commits a decomposed record named in composed Unicode",
      async () => {
        // Given - a committed draft whose file name is decomposed
        repo.write(DECOMPOSED, draftRecord("Cafe"));
        repo.commitAll("add cafe");

        // When - naming it composed, as typed on most keyboards
        const code = await runIn(["--yes", COMPOSED]);

        // Then - signed and committed
        expect({ code, errors }).toStrictEqual({ code: 0, errors: [] });
        expect(repo.git("status", "--porcelain")).toBe("");
      }
    );

    test("commits an uncommitted sign-off on a decomposed record", async () => {
      // Given - a committed draft whose name is decomposed, signed off on disk
      repo.write(DECOMPOSED, draftRecord("Cafe"));
      repo.commitAll("add cafe");
      await runIn(["--yes", "--no-commit", DECOMPOSED]);
      infos.length = 0;

      // When - naming it again, as the disk spells it
      const code = await runIn(["--yes", DECOMPOSED]);

      // Then - the sign-off is committed as it is, named as git's index
      // spells it, which git on macOS composes
      expect({ code, errors }).toStrictEqual({ code: 0, errors: [] });

      expect(infos[0]).toBe(
        `${invocation.prefix} committing ${repo.git("-c", "core.quotePath=false", "ls-files", DECOMPOSED).trim()}: already verified, not yet committed`
      );

      expect(repo.git("status", "--porcelain")).toBe("");
    });
  });
});
