import { DateTime } from "luxon";
import { chmodSync, writeFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";

import {
  commitYesRecords,
  forInvocation,
  INVOCATIONS,
  useCli,
} from "#test/cli";
import { NON_CONCEPTS } from "#test/records";
import { draftRecord, NEAR_MISSES, record, verifiedRecord } from "#test/repo";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo } = useCli();

/** A Decision record generated in October and signed off at `at`. */
function signedRecord(at: string): string {
  return record([
    "type: Decision",
    "status: stable",
    "generated: { by: claude-code/model, at: 2026-10-01T10:00:00Z }",
    `verified: { by: human:jjloneman, at: ${at} }`,
  ]);
}

describe.each(INVOCATIONS)("as $command", (invocation) => {
  const { prefixed, runIn } = forInvocation({ invocation, repo });

  describe("run --yes", () => {
    beforeEach(() => {
      commitYesRecords(repo);
    });

    test("--changed verifies every changed record across bundles in one commit", async () => {
      // Given - two records changed on the branch, one already verified
      repo.write("docs/decisions/a.md", `${draftRecord("A")}\nMore.\n`);

      repo.write(
        "docs/decisions/b.md",
        `${verifiedRecord({ by: "human:jjloneman", title: "B" })}\nMore.\n`
      );

      repo.write("docs/references/c.md", `${draftRecord("C")}\nMore.\n`);
      repo.commitAll("edit");

      // When - verifying the changed ones
      const code = await runIn(["--yes", "--changed"]);

      // Then - one commit with both drafts, the verified one skipped
      expect(code).toBe(0);

      expect(repo.git("show", "--name-only", "--format=%B", "HEAD")).toBe(
        "docs(okf): 📝 verify 2 decision records\n\n- A (a.md)\n- C (c.md)\n\n\ndocs/decisions/a.md\ndocs/references/c.md\n"
      );

      expect(infos).toContain(
        `${invocation.prefix} skipped docs/decisions/b.md: already verified, unchanged`
      );

      expect(infos.at(-1)).toMatch(prefixed(/committed [0-9a-f]+$/u));
    });

    test("--changed verifies a changed record in a folder, skipping excluded ones", async () => {
      // Given - nested changes, one in a folder the config excludes
      writeFileSync(
        path.join(repo.root, "package.json"),
        JSON.stringify({
          okf: {
            bundles: ["docs/decisions", "docs/references"],
            exclude: ["docs/decisions/drafts"],
            verifiedBy: "human:jjloneman",
          },
        })
      );

      repo.write("docs/decisions/api/e.md", draftRecord("E"));
      repo.write("docs/decisions/api/log.md", "# Log\n");
      repo.write("docs/decisions/drafts/f.md", "---\nkey: [\n---\n");
      repo.commitAll("add nested records");

      // When - verifying the changed ones
      const code = await runIn(["--yes", "--changed"]);

      // Then - only the nested record is committed
      expect(code).toBe(0);

      expect(repo.git("show", "--name-only", "--format=", "HEAD")).toBe(
        "docs/decisions/api/e.md\n"
      );
    });

    test("--changed fails on a changed record of invalid YAML", async () => {
      // Given - two changed records, one with a duplicated key
      repo.write("docs/decisions/a.md", `${draftRecord("A")}\nMore.\n`);
      repo.write("docs/references/c.md", "---\ntype: A\ntype: B\n---\n");

      // When - verifying the changed ones
      const code = await runIn(["--yes", "--changed", "--no-commit"]);

      // Then - a failure naming it, and nothing verified
      expect(code).toBe(1);

      expect(errors.join("\n")).toContain(
        "docs/references/c.md: frontmatter isn't valid YAML"
      );

      expect(repo.read("docs/decisions/a.md")).toContain("status: draft");
    });

    test.each(NEAR_MISSES)(
      "fails on a changed record with $description, named or not",
      async ({ problem, text }) => {
        // Given - a changed draft whose frontmatter block is almost right
        repo.write("docs/decisions/a.md", text);

        // When - verifying the changed records, then naming it
        const changedCode = await runIn(["--yes", "--changed", "--no-commit"]);
        const namedCode = await runIn([
          "--yes",
          "--no-commit",
          "docs/decisions/a.md",
        ]);

        // Then - both fail naming it and why, and nothing is written
        expect({ changedCode, namedCode }).toStrictEqual({
          changedCode: 1,
          namedCode: 1,
        });

        expect(
          errors.filter((line) =>
            line.includes(`docs/decisions/a.md: ${problem}`)
          )
        ).toHaveLength(2);

        expect(repo.read("docs/decisions/a.md")).toBe(text);
      }
    );

    test("--changed fails on a record regenerated ahead of the clock", async () => {
      // Given - a record signed off long ago, then regenerated an hour ahead
      const ahead = DateTime.utc().plus({ hours: 1 }).startOf("second").toISO({
        suppressMilliseconds: true,
      });

      repo.write(
        "docs/decisions/a.md",
        record([
          "type: Decision",
          "status: stable",
          `generated: { by: claude-code/model, at: ${ahead} }`,
          "verified: { by: human:jjloneman, at: 2026-11-01T10:00:00Z }",
        ])
      );

      repo.commitAll("regenerate");

      // When - verifying the changed ones
      const code = await runIn(["--yes", "--changed", "--no-commit"]);

      // Then - a failure naming it, never a skip as already verified
      expect(code).toBe(1);

      expect(errors.join("\n")).toContain(
        "docs/decisions/a.md: generated.at is ahead of the clock; fix its time zone"
      );

      expect(infos.join("\n")).not.toContain("already verified");
    });

    test.each([
      { args: ["--changed"], description: "--changed" },
      { args: ["docs/decisions/a.md"], description: "a named path" },
    ])(
      "$description signs again a record whose sign-off is ahead of the clock",
      async ({ args }) => {
        // Given - a sign-off dated 2099, then a regeneration before it
        repo.write(
          "docs/decisions/a.md",
          record([
            "type: Decision",
            "status: stable",
            "generated: { by: claude-code/model, at: 2026-11-20T10:00:00Z }",
            "verified: { by: human:jjloneman, at: 2099-01-01T00:00:00Z }",
          ])
        );

        repo.commitAll("regenerate");

        // When - verifying it
        const code = await runIn(["--yes", "--no-commit", ...args]);

        // Then - signed off now, renewing the entry dated 2099
        const text = repo.read("docs/decisions/a.md");

        expect(code).toBe(0);

        expect(infos).toContain(
          `${invocation.prefix} verified docs/decisions/a.md`
        );

        expect(text).not.toContain("2099");
        expect(text.match(/by: human:jjloneman/gu)).toHaveLength(1);
      }
    );

    test("commits a fresh sign-off over an uncommitted one ahead of the clock", async () => {
      // Given - a committed sign-off, and a later one dated 2099 left on disk
      repo.write("docs/decisions/a.md", signedRecord("2026-11-01T10:00:00Z"));
      repo.commitAll("sign off");
      repo.write("docs/decisions/a.md", signedRecord("2099-01-01T00:00:00Z"));

      // When - verifying it by name
      const code = await runIn(["--yes", "docs/decisions/a.md"]);

      // Then - signed again and committed, never as an uncommitted sign-off
      expect(code).toBe(0);
      expect(infos.join("\n")).not.toContain("not yet committed");

      expect(repo.git("show", "HEAD:docs/decisions/a.md")).not.toContain(
        "2099"
      );
    });

    test("commits a renewal left uncommitted over a sign-off ahead of the clock", async () => {
      // Given - a committed sign-off dated 2099, renewed on disk but not
      // committed
      repo.write("docs/decisions/a.md", signedRecord("2099-01-01T00:00:00Z"));
      repo.commitAll("sign off");
      await runIn(["--yes", "--no-commit", "docs/decisions/a.md"]);
      infos.length = 0;

      // When - running the committing command again
      const code = await runIn(["--yes", "docs/decisions/a.md"]);

      // Then - the renewal committed as it is
      expect(code).toBe(0);

      expect(infos).toContain(
        `${invocation.prefix} committing docs/decisions/a.md: already verified, not yet committed`
      );

      expect(repo.git("show", "HEAD:docs/decisions/a.md")).not.toContain(
        "2099"
      );
    });

    test("skips an older revision restored over a sign-off ahead of the clock", async () => {
      // Given - an older signed revision restored over a committed 2099
      // sign-off
      const older = `${signedRecord("2026-11-01T10:00:00Z")}\nOlder.\n`;

      repo.write("docs/decisions/a.md", signedRecord("2099-01-01T00:00:00Z"));
      repo.commitAll("sign off");
      repo.write("docs/decisions/a.md", older);

      // When - verifying it by name
      const code = await runIn(["--yes", "docs/decisions/a.md"]);

      // Then - skipped as verified, never committed as a new sign-off
      expect(code).toBe(2);

      expect(infos).toContain(
        `${invocation.prefix} skipped docs/decisions/a.md: already verified, unchanged`
      );

      expect(repo.read("docs/decisions/a.md")).toBe(older);
    });

    test("--changed fails on a changed record that can't be read", async () => {
      // Given - two changed records, one with no read permission
      repo.write("docs/decisions/a.md", `${draftRecord("A")}\nMore.\n`);
      repo.write("docs/references/c.md", `${draftRecord("C")}\nMore.\n`);
      chmodSync(path.join(repo.root, "docs/decisions/a.md"), 0o000);

      // When - verifying the changed ones
      const code = await runIn(["--yes", "--changed", "--no-commit"]);

      // Then - a failure naming it, and nothing verified
      expect(code).toBe(1);

      expect(errors.join("\n")).toMatch(
        /docs\/decisions\/a\.md can't be read: /u
      );

      expect(repo.read("docs/references/c.md")).toContain("status: draft");
    });

    test("--changed falls back to uncommitted changes without a base branch", async () => {
      // Given - no main to diff against, and one uncommitted edit
      repo.git("branch", "--delete", "--force", "main");
      repo.write("docs/references/d.md", `${draftRecord("D")}\nMore.\n`);

      // When - verifying the changed ones
      const code = await runIn(["--yes", "--changed", "--no-commit"]);

      // Then - a warning, and the uncommitted record verified but not committed
      expect(code).toBe(0);
      expect(infos[0]).toContain("Can't diff against the base branch");

      expect(infos).toContain(
        `${invocation.prefix} verified docs/references/d.md`
      );

      expect(infos.at(-1)).toBe(
        `${invocation.prefix} Left uncommitted (--no-commit).`
      );

      expect(repo.git("status", "--porcelain")).toBe(
        " M docs/references/d.md\n"
      );
    });

    test("named records are verified relative to the cwd", async () => {
      // When - naming one record from a subdirectory
      const code = await runIn(["--yes", "references/d.md"], "docs");

      // Then - it alone, committed under its bundle's scope
      expect(code).toBe(0);

      expect(repo.git("log", "-1", "--format=%s")).toBe(
        "docs(references): 📝 verify 1 decision record\n"
      );
    });

    test("warns when a named record carries other uncommitted changes", async () => {
      // Given - an uncommitted edit to the record
      repo.write("docs/decisions/a.md", `${draftRecord("A")}\nMore.\n`);

      // When - verifying it
      const code = await runIn(["--yes", "docs/decisions/a.md"]);

      // Then - the warning names it, and the commit includes the edit
      expect(code).toBe(0);

      expect(infos.join("\n")).toContain(
        `which the commit will include:\n${invocation.prefix} docs/decisions/a.md`
      );

      expect(repo.git("show", "HEAD", "--", "docs/decisions/a.md")).toContain(
        "+More."
      );
    });

    test.for([
      { args: ["--yes", "--changed"], description: "every changed record" },
      {
        args: ["--yes", "docs/decisions/new.md"],
        description: "a named record",
      },
    ])(
      "doesn't warn that a brand-new record has other changes, signing $description",
      async ({ args }) => {
        // Given - an untracked draft, the most common record to sign
        repo.write("docs/decisions/new.md", draftRecord("New"));

        // When - verifying it
        const code = await runIn(args);

        // Then - committed, with no warning about other uncommitted changes
        expect(code).toBe(0);
        expect(infos.join("\n")).not.toContain("other uncommitted changes");

        expect(
          repo.git("status", "--porcelain", "--", "docs/decisions/new.md")
        ).toBe("");
      }
    );

    test.each([
      { description: "a draft", status: "draft", verified: [] },
      {
        description: "a record signed off before",
        status: "stable",
        verified: [
          "verified: { by: human:jjloneman, at: 2026-11-01T10:00:00Z }",
        ],
      },
    ])(
      "refuses $description generated ahead of the clock",
      async ({ status, verified }) => {
        // Given - a record whose generated.at is a typo for a date to come
        const text = record([
          "type: Decision",
          `status: ${status}`,
          "generated: { by: claude-code/model, at: 2099-11-25T20:00:00Z }",
          ...verified,
        ]);

        repo.write("docs/decisions/a.md", text);

        // When - naming it
        const code = await runIn([
          "--yes",
          "--no-commit",
          "docs/decisions/a.md",
        ]);

        // Then - a failure asking for the time zone, and nothing written
        expect(code).toBe(1);

        expect(errors.join("\n")).toContain(
          "docs/decisions/a.md: generated.at is ahead of the clock; fix its time zone"
        );

        expect(repo.read("docs/decisions/a.md")).toBe(text);
      }
    );

    test("--changed leaves out every file §3.2 doesn't call a concept", async () => {
      // Given - a changed draft, and changed drafts that aren't concepts
      repo.write("docs/decisions/a.md", `${draftRecord("A")}\nMore.\n`);

      for (const [filePath, text] of Object.entries(NON_CONCEPTS)) {
        repo.write(filePath, text);
      }

      repo.commitAll("edit");

      // When - verifying the changed ones
      const code = await runIn(["--yes", "--changed"]);

      // Then - only the concept, signed off and committed
      expect(code).toBe(0);

      expect(repo.git("show", "--name-only", "--format=", "HEAD")).toBe(
        "docs/decisions/a.md\n"
      );
    });

    test("exits 2 when nothing needs verifying", async () => {
      // When - naming an already verified record
      const code = await runIn(["--yes", "docs/decisions/b.md"]);

      // Then - nothing to do
      expect(code).toBe(2);
      expect(infos.at(-1)).toBe(`${invocation.prefix} Nothing to verify.`);
    });

    test.each([
      {
        description: "a path outside the bundles",
        expected: "package.json isn't a record in",
        recordPath: "package.json",
      },
      {
        description: "a file with no frontmatter",
        expected:
          "docs/decisions/e.md has no frontmatter block, so it isn't a record (§3.2).",
        recordPath: "docs/decisions/e.md",
      },
      {
        description: "a draft with no type",
        expected:
          "docs/decisions/no-type.md has no `type` in its frontmatter, or an empty one, so it isn't a record (§3.2).",
        recordPath: "docs/decisions/no-type.md",
      },
      {
        description: "a draft under a dot-folder",
        expected:
          'docs/decisions/.drafts/hidden.md is under a name starting with ".", and OKF leaves those out of the bundle (§3.2).',
        recordPath: "docs/decisions/.drafts/hidden.md",
      },
    ])("fails on $description", async ({ expected, recordPath }) => {
      // Given - non-records in the bundle
      repo.write("docs/decisions/e.md", "# Just notes\n");

      for (const [filePath, text] of Object.entries(NON_CONCEPTS)) {
        repo.write(filePath, text);
      }

      // When - naming it
      const code = await runIn(["--yes", recordPath]);

      // Then - why
      expect(code).toBe(1);
      expect(errors.join("\n")).toContain(expected);
    });
  });
});
