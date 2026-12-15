import { beforeEach, describe, expect, test } from "vitest";

import {
  commitYesRecords,
  forInvocation,
  INVOCATIONS,
  useCli,
} from "#test/cli";
import { record } from "#test/repo";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli();

/** The sign-off `CITING_RECORD` holds, before any renewal. */
const OLD_SIGN_OFF =
  "verified: { by: human:jjloneman, at: 2026-10-02T10:00:00Z }";

/** A signed-off record that cites `src/a.ts`. */
const CITING_RECORD = record([
  "type: Decision",
  "title: E",
  "sources:",
  "  - id: a",
  "    resource: ../../src/a.ts",
  "    title: src/a.ts",
  "status: stable",
  "generated: { by: claude-code/model, at: 2026-10-01T10:00:00Z }",
  OLD_SIGN_OFF,
]);

/** What a run says about `CITING_RECORD` once `src/a.ts` changed. */
const SOURCE_CHANGE = [
  String.raw`docs\/decisions\/e\.md: source \.\.\/\.\.\/src\/a\.ts`,
  String.raw` changed in [0-9a-f]+, at [^,]+,`,
  String.raw` which isn't in the history of the record's`,
  String.raw` last re-stamp or sign-off, [0-9a-f]+$`,
].join("");

describe.each(INVOCATIONS)("as $command", (invocation) => {
  const { prefixed, runIn } = forInvocation({ invocation, repo });

  describe("run --yes on a record whose cited file changed", () => {
    beforeEach(() => {
      // A record signed off on main, citing a file the branch then changes.
      repo.write("src/a.ts", "export const a = 1;\n");
      repo.write("docs/decisions/e.md", CITING_RECORD);
      commitYesRecords(repo);
      repo.write("src/a.ts", "export const a = 2;\n");
      repo.commitAll("change a");
    });

    test.for([
      { args: ["docs/decisions/e.md"], description: "named" },
      { args: ["--changed"], description: "under --changed" },
    ])(
      "signs it off again when $description, naming the change",
      async ({ args }) => {
        // When - verifying it
        const code = await runIn(["--yes", ...args]);

        // Then - the change named, a new sign-off committed, and the
        // record's content and status as they were
        expect(code).toBe(0);
        expect(errors).toStrictEqual([]);

        expect(infos).toContainEqual(
          expect.stringMatching(prefixed(new RegExp(SOURCE_CHANGE, "u")))
        );

        expect(infos).toContain(
          `${invocation.prefix} verified docs/decisions/e.md`
        );

        const text = repo.read("docs/decisions/e.md");

        expect(text).not.toContain(OLD_SIGN_OFF);
        expect(text).toContain("status: stable");

        expect(text).toContain(
          "generated: { by: claude-code/model, at: 2026-10-01T10:00:00Z }"
        );

        expect(repo.git("status", "--porcelain")).toBe("");
      }
    );

    test("skips it once signed off again, since okf check no longer reports it", async () => {
      // Given - the record signed off again
      await runIn(["--yes", "docs/decisions/e.md"]);
      infos.length = 0;

      // When - verifying it, then checking the bundles
      const code = await runIn(["--yes", "docs/decisions/e.md"]);
      const checkCode = await runOkf({
        args: ["check", "--format", "json"],
      });

      // Then - nothing to verify, and no T007
      expect(code).toBe(2);

      expect(infos).toContain(
        `${invocation.prefix} skipped docs/decisions/e.md: already verified, unchanged`
      );

      expect(checkCode).toBe(0);
      expect(infos.join("\n")).not.toContain("T007");
    });

    test("names it under --dry-run, and writes nothing", async () => {
      // When - a dry run
      const code = await runIn(["--yes", "--dry-run", "docs/decisions/e.md"]);

      // Then - the change and the sign-off it would make, and the record as
      // it was
      expect(code).toBe(0);

      expect(infos).toContainEqual(
        expect.stringMatching(prefixed(new RegExp(SOURCE_CHANGE, "u")))
      );

      expect(infos).toContain(
        `${invocation.prefix} would verify docs/decisions/e.md`
      );

      expect(repo.read("docs/decisions/e.md")).toBe(CITING_RECORD);
    });
  });

  test("names where a split moved a cited module's code, without T007's advice", async () => {
    // Given - a signed-off record whose cited module the branch splits
    repo.write("src/a.ts", "export const a = 1;\nexport const b = 2;\n");
    repo.write("docs/decisions/e.md", CITING_RECORD);
    commitYesRecords(repo);
    repo.write("src/a.ts", "export const a = 1;\n");
    repo.write("src/b.ts", "export const b = 2;\n");
    repo.commitAll("split a");

    // When - a dry run
    await runIn(["--yes", "--dry-run", "docs/decisions/e.md"]);

    // Then - its line ends with where the code went
    expect(infos).toContainEqual(
      expect.stringMatching(
        /moved code from it to src\/b\.ts, from the repo .+ that code$/u
      )
    );
  });

  describe("run --yes on a record whose cited file changed off the branch", () => {
    beforeEach(() => {
      // The file changed on main, before the branch was made from it.
      repo.write("src/a.ts", "export const a = 1;\n");
      repo.write("docs/decisions/e.md", CITING_RECORD);
      commitYesRecords(repo);
      repo.git("checkout", "--quiet", "main");
      repo.write("src/a.ts", "export const a = 2;\n");
      repo.commitAll("change a");
      repo.git("checkout", "--quiet", "-B", "feature");
    });

    test("leaves it out of --changed, which lists what the branch changed", async () => {
      // When - verifying the branch's changes
      const code = await runIn(["--yes", "--changed"]);

      // Then - nothing the branch changed needs a sign-off
      expect(code).toBe(2);
      expect(infos).toContain(`${invocation.prefix} Nothing to verify.`);
      expect(repo.read("docs/decisions/e.md")).toBe(CITING_RECORD);
    });

    test("signs it off again when named", async () => {
      // When - naming it
      const code = await runIn(["--yes", "docs/decisions/e.md"]);

      // Then - signed off again
      expect(code).toBe(0);
      expect(repo.read("docs/decisions/e.md")).not.toContain(OLD_SIGN_OFF);
    });
  });

  describe("run --yes on a record whose cited file has uncommitted changes", () => {
    beforeEach(() => {
      // A signed-off record, then an edit to its cited file, not committed.
      repo.write("src/a.ts", "export const a = 1;\n");
      repo.write("docs/decisions/e.md", CITING_RECORD);
      commitYesRecords(repo);
      repo.write("src/a.ts", "export const a = 2;\n");
    });

    test("skips it until the file is committed, which no sign-off clears", async () => {
      // When - naming it
      const code = await runIn(["--yes", "docs/decisions/e.md"]);

      // Then - nothing to sign, and the record as it was
      expect(code).toBe(2);

      expect(infos).toContain(
        `${invocation.prefix} skipped docs/decisions/e.md: already verified, unchanged`
      );

      expect(repo.read("docs/decisions/e.md")).toBe(CITING_RECORD);
    });

    test("signs it off again once the file is committed", async () => {
      // Given - the edit committed
      repo.commitAll("change a");

      // When - naming it
      const code = await runIn(["--yes", "docs/decisions/e.md"]);

      // Then - signed off again
      expect(code).toBe(0);
      expect(repo.read("docs/decisions/e.md")).not.toContain(OLD_SIGN_OFF);
    });
  });

  describe("run --yes on a record whose cited file has an uncommitted edit over a commit", () => {
    beforeEach(() => {
      // A signed-off record, then a commit to its cited file on the branch.
      repo.write("src/a.ts", "export const a = 1;\n");
      repo.write("docs/decisions/e.md", CITING_RECORD);
      commitYesRecords(repo);
      repo.write("src/a.ts", "export const a = 2;\n");
      repo.commitAll("change a");
    });

    test.for([
      {
        args: ["--changed"],
        description: "an unstaged edit, under --changed",
        isStaged: false,
        text: "export const a = 3;\n",
      },
      {
        args: ["docs/decisions/e.md"],
        description: "an unstaged edit, named",
        isStaged: false,
        text: "export const a = 3;\n",
      },
      {
        args: ["--changed"],
        description: "a staged edit",
        isStaged: true,
        text: "export const a = 3;\n",
      },
      {
        args: ["--changed"],
        description: "an edit back to what the sign-off saw",
        isStaged: false,
        text: "export const a = 1;\n",
      },
    ])(
      "signs it off again for the commit, with $description",
      async ({ args, isStaged, text }) => {
        // Given - the cited file edited again, not committed
        repo.write("src/a.ts", text);

        if (isStaged) {
          repo.git("add", "src/a.ts");
        }

        const edited = repo.git("status", "--porcelain");

        // When - verifying it, twice
        const code = await runIn(["--yes", ...args]);
        const said = [...infos];
        const again = await runIn(["--yes", ...args]);

        // Then - the commit named and signed off once, with the edit as it
        // was, and nothing left to sign
        expect(code).toBe(0);
        expect(errors).toStrictEqual([]);

        expect(said).toContainEqual(
          expect.stringMatching(prefixed(new RegExp(SOURCE_CHANGE, "u")))
        );

        expect(repo.read("docs/decisions/e.md")).not.toContain(OLD_SIGN_OFF);
        expect(repo.read("src/a.ts")).toBe(text);
        expect(repo.git("status", "--porcelain")).toBe(edited);
        expect(again).toBe(2);
      }
    );
  });

  test("signs off again under --changed for a commit off the branch, once the file is edited on it", async () => {
    // Given - the cited file changed on main before the branch was made,
    // then edited on the branch, not committed
    repo.write("src/a.ts", "export const a = 1;\n");
    repo.write("docs/decisions/e.md", CITING_RECORD);
    commitYesRecords(repo);
    repo.git("checkout", "--quiet", "main");
    repo.write("src/a.ts", "export const a = 2;\n");
    repo.commitAll("change a");
    repo.git("checkout", "--quiet", "-B", "feature");
    repo.write("src/a.ts", "export const a = 3;\n");

    // When - verifying the branch's changes
    const code = await runIn(["--yes", "--changed"]);

    // Then - signed off again, since the edit is the branch's change to the
    // file, as okf check --changed counts it
    expect(code).toBe(0);
    expect(repo.read("docs/decisions/e.md")).not.toContain(OLD_SIGN_OFF);
  });

  test("skips a commit T007 doesn't report, under an uncommitted edit", async () => {
    // Given - a signed-off record whose cited module the branch only
    // reformats, then edits without committing
    repo.write("src/a.ts", "export const a = 1;\n");
    repo.write("docs/decisions/e.md", CITING_RECORD);
    commitYesRecords(repo);
    repo.write("src/a.ts", "export const a  =  1;\n");
    repo.commitAll("reformat a");
    repo.write("src/a.ts", "export const a = 3;\n");

    // When - verifying the branch's changes
    const code = await runIn(["--yes", "--changed"]);

    // Then - nothing to sign, as before the edit
    expect(code).toBe(2);
    expect(repo.read("docs/decisions/e.md")).toBe(CITING_RECORD);
  });

  describe("run --yes --changed on a draft whose cited file the branch changed", () => {
    beforeEach(() => {
      // A draft on main that cites a file the branch then changes.
      repo.write("src/a.ts", "export const a = 1;\n");

      repo.write(
        "docs/decisions/e.md",
        CITING_RECORD.replace(`${OLD_SIGN_OFF}\n`, "").replace(
          "status: stable",
          "status: draft"
        )
      );

      commitYesRecords(repo);
      repo.write("src/a.ts", "export const a = 2;\n");
      repo.commitAll("change a");
    });

    test("leaves it out, since the branch never touched it", async () => {
      // When - verifying the branch's changes
      const code = await runIn(["--yes", "--changed"]);

      // Then - nothing the branch changed needs a sign-off
      expect(code).toBe(2);
      expect(infos).toContain(`${invocation.prefix} Nothing to verify.`);
      expect(repo.read("docs/decisions/e.md")).toContain("status: draft");
    });
  });
});
