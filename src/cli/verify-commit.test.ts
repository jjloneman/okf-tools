import { DateTime } from "luxon";
import { chmodSync, unlinkSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";

import {
  commitYesRecords,
  forInvocation,
  INVOCATIONS,
  useCli,
} from "#test/cli";
import {
  draftRecord,
  record,
  REFUSAL_REASON,
  refusedRecord,
  verifiedRecord,
} from "#test/repo";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo } = useCli();

/** Write the scratch repo's okf config with the given style. */
function configureStyle(style: string): void {
  repo.write(
    "package.json",
    JSON.stringify({
      okf: {
        bundles: ["docs/decisions", "docs/references"],
        style,
        verifiedBy: "human:jjloneman",
      },
    })
  );
}

describe.each(INVOCATIONS)("as $command", (invocation) => {
  const { prefixed, runIn } = forInvocation({ invocation, repo });

  describe("run --yes", () => {
    beforeEach(() => {
      commitYesRecords(repo);
    });

    test("fails without touching anything when a named record refuses the edit", async () => {
      // Given - a record whose verified key holds a single value, which the
      // editor refuses
      repo.write("docs/decisions/e.md", refusedRecord("Decision"));

      // When - naming it with a good one
      const code = await runIn([
        "--yes",
        "docs/decisions/a.md",
        "docs/decisions/e.md",
      ]);

      // Then - the refusal named before any write, and no file changed
      expect(code).toBe(1);

      expect(errors.join("\n")).toContain(
        `docs/decisions/e.md: ${REFUSAL_REASON}`
      );

      expect(repo.read("docs/decisions/a.md")).toBe(draftRecord("A"));
    });

    test("fails, leaving the edit on disk, when the commit is rejected", async () => {
      // Given - a hook that rejects every commit
      repo.installFailingHook({ output: "hook says no" });

      // When - verifying a record
      const code = await runIn(["--yes", "docs/decisions/a.md"]);

      // Then - the hook's output, and the file still edited
      expect(code).toBe(1);

      expect(errors.join("\n")).toContain(
        `the commit failed:\n${invocation.prefix} hook says no`
      );

      expect(repo.read("docs/decisions/a.md")).toContain("status: stable");

      expect(infos.at(-1)).toBe(
        `${invocation.prefix} Once the commit can go through, run the same command again to commit it.`
      );
    });

    test("a re-run after a rejected commit commits the sign-off as it is", async () => {
      // Given - a sign-off left on disk by a commit a hook rejected
      repo.installFailingHook({ output: "hook says no" });
      await runIn(["--yes", "docs/decisions/a.md"]);
      unlinkSync(path.join(repo.root, ".git/hooks/pre-commit"));

      const signedOff = repo.read("docs/decisions/a.md");

      infos.length = 0;

      // When - running the same command again
      const code = await runIn(["--yes", "docs/decisions/a.md"]);

      // Then - committed unchanged, with no warning about its own change
      expect(code).toBe(0);
      expect(repo.git("status", "--porcelain")).toBe("");
      expect(repo.read("docs/decisions/a.md")).toBe(signedOff);

      expect(infos).toStrictEqual([
        `${invocation.prefix} committing docs/decisions/a.md: already verified, not yet committed`,
        expect.stringMatching(prefixed(/committed [0-9a-f]+$/u)),
      ]);
    });

    test("takes out a re-stamp's reason, and a re-run after a rejected commit commits it", async () => {
      // Given - a draft whose re-stamp gave a reason, committed
      const reason = "x-okf-restamp-reason: the spec moved";

      repo.write(
        "docs/decisions/a.md",
        draftRecord("A").replace("status: draft", `status: draft\n${reason}`)
      );

      repo.commitAll("re-stamp a");
      repo.installFailingHook({ output: "hook says no" });
      await runIn(["--yes", "docs/decisions/a.md"]);
      unlinkSync(path.join(repo.root, ".git/hooks/pre-commit"));

      const signedOff = repo.read("docs/decisions/a.md");

      infos.length = 0;

      // When - running it again
      const code = await runIn(["--yes", "docs/decisions/a.md"]);

      // Then - signed off without the reason, and committed as it is, with
      // no warning about its own change
      expect(code).toBe(0);
      expect(signedOff).toContain("status: stable");
      expect(signedOff).not.toContain("x-okf-restamp-reason");
      expect(repo.git("status", "--porcelain")).toBe("");
      expect(repo.read("docs/decisions/a.md")).toBe(signedOff);

      expect(infos).toStrictEqual([
        `${invocation.prefix} committing docs/decisions/a.md: already verified, not yet committed`,
        expect.stringMatching(prefixed(/committed [0-9a-f]+$/u)),
      ]);
    });

    test("--stale-in sets stale_after that long after the sign-off", async () => {
      // When - verifying a record to go stale in 90 days
      const code = await runIn([
        "--yes",
        "--stale-in",
        "P90D",
        "docs/decisions/a.md",
      ]);

      // Then - stale_after after the sign-off, 90 days on, committed
      const text = repo.read("docs/decisions/a.md");
      const signedAt =
        /^verified: \{ by: "\S+", at: "(?<at>[^"]+)" \}$/mu.exec(text)?.groups
          ?.at ?? "";
      const staleAfter = DateTime.fromISO(signedAt, { zone: "utc" })
        .plus({ days: 90 })
        .toFormat("yyyy-MM-dd'T'HH:mm:ss'Z'");

      expect(code).toBe(0);

      expect(text).toMatch(
        new RegExp(`^verified: .+\\nstale_after: ${staleAfter}\\n`, "mu")
      );

      expect(repo.git("status", "--porcelain")).toBe("");
    });

    test("a re-run after a rejected commit commits a sign-off with a display name, though the map changed since", async () => {
      // Given - a sign-off with a display name left on disk by a rejected
      // commit
      const config = {
        okf: {
          bundles: ["docs/decisions", "docs/references"],
          displayNames: { "human:jjloneman": "Ada Lovelace" },
          verifiedBy: "human:jjloneman",
        },
      };

      repo.write("package.json", JSON.stringify(config));
      repo.commitAll("map a display name");
      repo.installFailingHook({ output: "hook says no" });
      await runIn(["--yes", "docs/decisions/a.md"]);
      unlinkSync(path.join(repo.root, ".git/hooks/pre-commit"));

      const signedOff = repo.read("docs/decisions/a.md");

      repo.write(
        "package.json",
        JSON.stringify({
          okf: { ...config.okf, displayNames: { "human:jjloneman": "Ada" } },
        })
      );

      infos.length = 0;

      // When - running it again, now that the map names someone else
      const code = await runIn(["--yes", "docs/decisions/a.md"]);

      // Then - committed as it is, with the name it was signed with
      expect(code).toBe(0);
      expect(signedOff).toContain("x-okf-display-name");
      expect(repo.read("docs/decisions/a.md")).toBe(signedOff);

      expect(infos[0]).toBe(
        `${invocation.prefix} committing docs/decisions/a.md: already verified, not yet committed`
      );
    });

    test("a re-run after a rejected commit commits a sign-off with stale_after", async () => {
      // Given - a sign-off with stale_after left on disk by a rejected commit
      repo.installFailingHook({ output: "hook says no" });
      await runIn(["--yes", "--stale-in", "P1Y", "docs/decisions/a.md"]);
      unlinkSync(path.join(repo.root, ".git/hooks/pre-commit"));

      const signedOff = repo.read("docs/decisions/a.md");

      infos.length = 0;

      // When - running it again, without --stale-in
      const code = await runIn(["--yes", "docs/decisions/a.md"]);

      // Then - committed as it is, stale_after included
      expect(code).toBe(0);
      expect(signedOff).toContain("stale_after: ");
      expect(repo.git("status", "--porcelain")).toBe("");
      expect(repo.read("docs/decisions/a.md")).toBe(signedOff);

      expect(infos[0]).toBe(
        `${invocation.prefix} committing docs/decisions/a.md: already verified, not yet committed`
      );
    });

    test("re-commits a one-line sign-off an earlier style appended", async () => {
      // Given - okf.style set to block, and a one-line sign-off on disk after
      // someone's event, as okf-tools wrote one under block before
      configureStyle("block");

      const lines = [
        "type: Decision",
        'title: "B"',
        "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
        "verified:",
        "  - { by: human:someone, at: 2026-09-01T00:00:00Z }",
      ];

      repo.write("docs/decisions/b.md", record(["status: draft", ...lines]));
      repo.commitAll("add b");

      repo.write(
        "docs/decisions/b.md",
        record([
          "status: stable",
          ...lines,
          '  - { by: "human:jjloneman", at: "2026-10-02T13:30:00Z" }',
        ])
      );

      // When - running okf verify on it
      const code = await runIn(["--yes", "docs/decisions/b.md"]);

      // Then - recognized as the sign-off alone, with no warning of other
      // changes, and committed
      expect(code).toBe(0);
      expect(repo.git("status", "--porcelain")).toBe("");

      expect(infos).toStrictEqual([
        `${invocation.prefix} committing docs/decisions/b.md: already verified, not yet committed`,
        expect.stringMatching(/ committed [0-9a-f]+$/u),
      ]);
    });

    test("writes and re-commits a sign-off in the configured style", async () => {
      // Given - okf.style set to block, and a sign-off a hook rejected
      configureStyle("block");
      repo.commitAll("configure the style");
      repo.installFailingHook({ output: "hook says no" });
      await runIn(["--yes", "docs/decisions/a.md"]);
      unlinkSync(path.join(repo.root, ".git/hooks/pre-commit"));

      // When - running the same command again
      const code = await runIn(["--yes", "docs/decisions/a.md"]);

      // Then - a block entry, recognized as the sign-off and committed
      expect(code).toBe(0);
      expect(repo.git("status", "--porcelain")).toBe("");

      expect(repo.read("docs/decisions/a.md")).toMatch(
        /^verified:\n {2}- by: "human:jjloneman"\n {4}at: "\S+"\n/mu
      );

      expect(infos).toContain(
        `${invocation.prefix} committing docs/decisions/a.md: already verified, not yet committed`
      );
    });

    test("re-commits a sign-off left in a style since changed, as it is", async () => {
      // Given - a block sign-off a hook rejected, then okf.style back to match
      configureStyle("block");
      repo.commitAll("configure the style");
      repo.installFailingHook({ output: "hook says no" });
      await runIn(["--yes", "docs/decisions/a.md"]);
      unlinkSync(path.join(repo.root, ".git/hooks/pre-commit"));
      configureStyle("match");

      const signedOff = repo.read("docs/decisions/a.md");

      infos.length = 0;

      // When - running the same command again
      const code = await runIn(["--yes", "docs/decisions/a.md"]);

      // Then - committed as it is, with no warning about other changes
      expect(code).toBe(0);
      expect(repo.read("docs/decisions/a.md")).toBe(signedOff);

      expect(infos).toStrictEqual([
        `${invocation.prefix} committing docs/decisions/a.md: already verified, not yet committed`,
        expect.stringMatching(prefixed(/committed [0-9a-f]+$/u)),
      ]);
    });

    test("--changed commits a verified record HEAD doesn't have, beside a draft", async () => {
      // Given - a new record verified on disk but never committed, and a draft
      repo.write(
        "docs/decisions/e.md",
        verifiedRecord({ by: "human:jjloneman", title: "E" })
      );

      repo.write("docs/decisions/a.md", `${draftRecord("A")}\nMore.\n`);

      // When - verifying every changed record
      const code = await runIn(["--yes", "--changed"]);

      // Then - both in one commit, the draft edited and the new one as it is
      expect(code).toBe(0);

      expect(repo.git("show", "--name-only", "--format=%s", "HEAD")).toBe(
        "docs(decisions): 📝 verify 2 decision records\n\ndocs/decisions/a.md\ndocs/decisions/e.md\n"
      );

      expect(infos).toContain(
        `${invocation.prefix} verified docs/decisions/a.md`
      );

      expect(infos).not.toContain(
        `${invocation.prefix} verified docs/decisions/e.md`
      );
    });

    test("--no-commit still skips a verified record that isn't committed", async () => {
      // Given - a sign-off on disk, not committed
      repo.write(
        "docs/decisions/a.md",
        verifiedRecord({ by: "human:jjloneman", title: "A" })
      );

      // When - naming it without committing
      const code = await runIn(["--yes", "--no-commit", "docs/decisions/a.md"]);

      // Then - nothing to do
      expect(code).toBe(2);

      expect(infos[0]).toBe(
        `${invocation.prefix} skipped docs/decisions/a.md: already verified, unchanged`
      );
    });

    test("skips a verified record when HEAD can't be read", async () => {
      // Given - a verified record on a branch with no commits yet
      repo.git("checkout", "--quiet", "--orphan", "empty");

      // When - naming it
      const code = await runIn(["--yes", "docs/decisions/b.md"]);

      // Then - skipped, as when it's committed
      expect(code).toBe(2);

      expect(infos[0]).toBe(
        `${invocation.prefix} skipped docs/decisions/b.md: already verified, unchanged`
      );
    });

    test("commits a verified record whose HEAD copy isn't a record", async () => {
      // Given - a file committed with no frontmatter, now a verified record
      repo.write("docs/decisions/e.md", "# Just notes\n");
      repo.commitAll("add notes");

      repo.write(
        "docs/decisions/e.md",
        verifiedRecord({ by: "human:jjloneman", title: "E" })
      );

      // When - naming it
      const code = await runIn(["--yes", "docs/decisions/e.md"]);

      // Then - committed as it is
      expect(code).toBe(0);
      expect(repo.git("status", "--porcelain")).toBe("");
    });

    test("a re-run commits a renewed sign-off over an older committed one", async () => {
      // Given - b.md regenerated on disk, re-verified, and the commit rejected
      repo.write(
        "docs/decisions/b.md",
        verifiedRecord({ by: "human:jjloneman", title: "B" }).replace(
          "at: 2026-10-01T15:00:00Z",
          "at: 2026-10-03T15:00:00Z"
        )
      );

      repo.installFailingHook({ output: "hook says no" });
      await runIn(["--yes", "docs/decisions/b.md"]);
      unlinkSync(path.join(repo.root, ".git/hooks/pre-commit"));

      // When - running the same command again
      const code = await runIn(["--yes", "docs/decisions/b.md"]);

      // Then - the renewed sign-off is committed
      expect(code).toBe(0);
      expect(repo.git("status", "--porcelain")).toBe("");
    });

    test("warns when an uncommitted sign-off carries other changes too", async () => {
      // Given - a sign-off left by a rejected commit, then a body edit
      repo.installFailingHook({ output: "hook says no" });
      await runIn(["--yes", "docs/decisions/a.md"]);
      unlinkSync(path.join(repo.root, ".git/hooks/pre-commit"));

      repo.write(
        "docs/decisions/a.md",
        `${repo.read("docs/decisions/a.md")}\nMore.\n`
      );

      // When - running the same command again
      const code = await runIn(["--yes", "docs/decisions/a.md"]);

      // Then - committed whole, with the warning naming it
      expect(code).toBe(0);

      expect(infos.join("\n")).toContain(
        `which the commit will include:\n${invocation.prefix} docs/decisions/a.md`
      );
    });

    test("skips an older sign-off restored over the committed one", async () => {
      // Given - b.md committed with a later sign-off, and the older copy
      // restored
      const older = verifiedRecord({ by: "human:jjloneman", title: "B" });

      repo.write(
        "docs/decisions/b.md",
        older.replace("at: 2026-10-02T13:30:00Z", "at: 2026-10-05T13:30:00Z")
      );

      repo.commitAll("renew b");
      repo.write("docs/decisions/b.md", older);

      // When - naming it
      const code = await runIn(["--yes", "docs/decisions/b.md"]);

      // Then - skipped, and left uncommitted
      expect(code).toBe(2);

      expect(repo.git("status", "--porcelain")).toBe(
        " M docs/decisions/b.md\n"
      );
    });

    test("still skips a verified record git ignores, and verifies the rest", async () => {
      // Given - a verified record never committed, which git ignores
      repo.write(".gitignore", "docs/decisions/e.md\n");
      repo.commitAll("ignore e");

      repo.write(
        "docs/decisions/e.md",
        verifiedRecord({ by: "human:jjloneman", title: "E" })
      );

      // When - naming it beside a draft
      const code = await runIn([
        "--yes",
        "docs/decisions/a.md",
        "docs/decisions/e.md",
      ]);

      // Then - skipped, and the draft committed
      expect(code).toBe(0);

      expect(infos).toContain(
        `${invocation.prefix} skipped docs/decisions/e.md: already verified, unchanged`
      );

      expect(repo.git("status", "--porcelain")).toBe("");
    });

    test("fails when git status can't confirm an uncommitted sign-off", async () => {
      // Given - a sign-off on disk, not committed, and an index git can't read
      repo.write(
        "docs/decisions/a.md",
        verifiedRecord({ by: "human:jjloneman", title: "A" })
      );

      repo.write(".git/index", "garbage\n");

      // When - naming it
      const code = await runIn(["--yes", "docs/decisions/a.md"]);

      // Then - why, and the record as it was
      expect(code).toBe(1);

      expect(errors).toContainEqual(
        expect.stringMatching(
          prefixed(/Couldn't read git status for docs\/decisions\/a\.md: /u)
        )
      );
    });

    test("leaves the record untouched when a merge is in progress", async () => {
      // Given - a merge stopped before its commit
      repo.git("checkout", "--quiet", "-b", "other");
      repo.write("other.txt", "x\n");
      repo.commitAll("other");
      repo.git("checkout", "--quiet", "feature");
      repo.write("feature.txt", "y\n");
      repo.commitAll("feature");
      repo.git("merge", "--quiet", "--no-ff", "--no-commit", "other");

      // When - verifying a draft
      const code = await runIn(["--yes", "docs/decisions/a.md"]);

      // Then - refused before any write
      expect(code).toBe(1);

      expect(errors).toStrictEqual([
        `${invocation.prefix} A merge is in progress, and git won't commit only some files during one; finish or abort it first.\n${invocation.prefix} No files changed.`,
      ]);

      expect(repo.read("docs/decisions/a.md")).toBe(draftRecord("A"));
    });

    test("leaves an ignored record untouched", async () => {
      // Given - a draft that git ignores
      repo.write(".gitignore", "docs/decisions/e.md\n");
      repo.commitAll("ignore e");
      repo.write("docs/decisions/e.md", draftRecord("E"));

      // When - verifying it
      const code = await runIn(["--yes", "docs/decisions/e.md"]);

      // Then - refused with git's reason, and the file as it was
      expect(code).toBe(1);

      const refusal = String.raw`git won't stage docs\/decisions\/e\.md:`;
      const reason = String.raw` The following paths are ignored`;

      expect(errors[0]).toMatch(
        prefixed(new RegExp(String.raw`${refusal}${reason}`, "u"))
      );

      expect(repo.read("docs/decisions/e.md")).toBe(draftRecord("E"));
    });

    test("restores every record when one can't be written", async () => {
      // Given - two drafts, the second read-only
      chmodSync(path.join(repo.root, "docs/references/d.md"), 0o444);

      // When - verifying both
      const code = await runIn([
        "--yes",
        "docs/decisions/a.md",
        "docs/references/d.md",
      ]);

      // Then - a failure naming it, no "verified" lines, and the first
      // untouched
      expect(code).toBe(1);

      expect(errors.join("\n")).toContain(
        "Couldn't write docs/references/d.md"
      );

      expect(infos.some((line) => line.includes("verified "))).toBe(false);
      expect(repo.read("docs/decisions/a.md")).toBe(draftRecord("A"));
    });

    test.for([
      {
        args: ["--changed"],
        description: "--changed",
        paths: "docs/decisions, docs/references",
      },
      {
        args: ["docs/decisions/a.md"],
        description: "a named record",
        paths: "docs/decisions/a.md",
      },
    ])(
      "$description fails naming the paths when git status fails",
      async ({ args, paths }) => {
        // Given - an index git can't read
        repo.write(".git/index", "garbage\n");

        // When - verifying
        const code = await runIn(["--yes", ...args]);

        // Then - a failure naming the paths, and nothing written
        expect(code).toBe(1);

        expect(errors).toStrictEqual([
          `${invocation.prefix} Couldn't read git status for ${paths}: fatal: .git/index: index file smaller than expected`,
        ]);

        expect(repo.read("docs/decisions/a.md")).toBe(draftRecord("A"));
      }
    );

    test.for([
      {
        args: ["--no-commit", "docs/decisions/a.md"],
        code: 0,
        description: "a run that doesn't commit",
        said: [],
      },
      {
        args: ["docs/decisions/b.md"],
        code: 2,
        description: "a run with nothing to verify",
        said: [
          "Couldn't tell which records' cited files changed: Couldn't list the files git tracks: fatal: .git/index: index file smaller than expected",
        ],
      },
    ])("$description never needs git status", async ({ args, code, said }) => {
      // Given - an index git can't read
      repo.write(".git/index", "garbage\n");

      // When - verifying named records
      const exitCode = await runIn(["--yes", ...args]);

      // Then - the run ends as it would with a working index, saying it
      // couldn't read the cited files of a record already signed off
      expect({ errors, exitCode }).toStrictEqual({
        errors: said.map((line) => `${invocation.prefix} ${line}`),
        exitCode: code,
      });
    });

    test("refuses a named record that can't be read", async () => {
      // Given - a record that can't be read
      chmodSync(path.join(repo.root, "docs/decisions/a.md"), 0o000);

      // When - verifying it
      const code = await runIn(["--yes", "docs/decisions/a.md"]);

      // Then - the reason, as a failure
      expect(code).toBe(1);

      expect(errors.join("\n")).toMatch(
        /docs\/decisions\/a\.md can't be read: .*EACCES/u
      );
    });
  });
});
