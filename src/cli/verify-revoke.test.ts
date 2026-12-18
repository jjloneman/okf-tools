import { mkdirSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";

import { forInvocation, INVOCATIONS, useCli } from "#test/cli";
import { HEAD_LINES } from "#test/records";
import { draftRecord, record, verifiedRecord } from "#test/repo";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo } = useCli();

/** A record signed off by the configured signer and by someone else. */
const SHARED = record([
  ...HEAD_LINES,
  "status: stable",
  "verified:",
  "  - { by: human:someone, at: 2026-10-02T12:00:00Z }",
  "  - { by: human:jjloneman, at: 2026-10-02T13:30:00Z }",
]);

describe.each(INVOCATIONS)("as $command", (invocation) => {
  const { prefixed, runIn } = forInvocation({ invocation, repo });

  describe("run --yes --revoke", () => {
    beforeEach(() => {
      mkdirSync(path.join(repo.root, "docs/references"), { recursive: true });
    });

    test("takes the signer's sign-off out, sets it back to draft, and commits it", async () => {
      // Given - a committed record signed off by the configured signer
      repo.write(
        "docs/decisions/b.md",
        verifiedRecord({ by: "human:jjloneman", title: "B" })
      );

      repo.commitAll("add b");

      // When - revoking it
      const code = await runIn(["--yes", "--revoke", "docs/decisions/b.md"]);

      // Then - the entry gone, the record a draft, and one commit naming it
      expect(code).toBe(0);

      expect(repo.read("docs/decisions/b.md")).toBe(
        record([
          "type: Decision",
          'title: "B"',
          "status: draft",
          "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
        ])
      );

      expect(infos[0]).toBe(`${invocation.prefix} revoked docs/decisions/b.md`);
      expect(infos[1]).toMatch(prefixed(/committed [0-9a-f]+$/u));

      expect(repo.git("log", "-1", "--format=%B").trim()).toBe(
        "docs(decisions): 📝 revoke sign-off on 1 decision record\n\n- B (b.md)"
      );

      expect(repo.git("status", "--porcelain")).toBe("");
    });

    test("keeps another signer's entry", async () => {
      // Given - a record signed off by the signer and by someone else
      repo.write("docs/decisions/b.md", SHARED);
      repo.commitAll("add b");

      // When - revoking it, without committing
      const code = await runIn([
        "--yes",
        "--revoke",
        "--no-commit",
        "docs/decisions/b.md",
      ]);

      // Then - only the signer's entry gone, the record still stable on the
      // other sign-off, and the file left uncommitted
      expect({ code, infos }).toStrictEqual({
        code: 0,
        infos: [
          `${invocation.prefix} revoked docs/decisions/b.md`,
          `${invocation.prefix} Left uncommitted (--no-commit).`,
        ],
      });

      expect(repo.read("docs/decisions/b.md")).toBe(
        record([
          ...HEAD_LINES,
          "status: stable",
          "verified:",
          "  - { by: human:someone, at: 2026-10-02T12:00:00Z }",
        ])
      );
    });

    test("revokes the sign-off of the actor --by names", async () => {
      // Given - a record signed off by the signer and by someone else
      repo.write("docs/decisions/b.md", SHARED);
      repo.commitAll("add b");

      // When - revoking someone else's sign-off
      const code = await runIn([
        "--yes",
        "--revoke",
        "--by",
        "human:someone",
        "docs/decisions/b.md",
      ]);

      // Then - only their entry gone
      expect(code).toBe(0);

      expect(repo.read("docs/decisions/b.md")).toBe(
        record([
          ...HEAD_LINES,
          "status: stable",
          "verified:",
          "  - { by: human:jjloneman, at: 2026-10-02T13:30:00Z }",
        ])
      );
    });

    test("leaves a record with no sign-off of the signer's alone", async () => {
      // Given - a draft, and a record signed off by someone else only
      repo.write("docs/decisions/a.md", draftRecord("A"));

      repo.write(
        "docs/decisions/b.md",
        verifiedRecord({ by: "human:someone", title: "B" })
      );

      repo.commitAll("add records");

      // When - revoking both
      const code = await runIn([
        "--yes",
        "--revoke",
        "docs/decisions/a.md",
        "docs/decisions/b.md",
      ]);

      // Then - each reported, nothing revoked, and nothing changed
      expect({ code, infos }).toStrictEqual({
        code: 2,
        infos: [
          `${invocation.prefix} skipped docs/decisions/a.md: no sign-off by human:jjloneman`,
          `${invocation.prefix} skipped docs/decisions/b.md: no sign-off by human:jjloneman`,
          `${invocation.prefix} Nothing to revoke.`,
        ],
      });

      expect(repo.git("status", "--porcelain")).toBe("");
    });

    test("writes nothing when any record refuses the edit", async () => {
      // Given - a revocable record, and one whose sign-off shares its line
      repo.write(
        "docs/decisions/a.md",
        verifiedRecord({ by: "human:jjloneman", title: "A" })
      );

      repo.write(
        "docs/decisions/b.md",
        record([
          ...HEAD_LINES,
          "status: stable",
          "verified: [ { by: human:someone, at: 2026-10-01T13:30:00Z },",
          "  { by: human:jjloneman, at: 2026-10-02T13:30:00Z } ]",
        ])
      );

      repo.commitAll("add records");

      // When - revoking both
      const code = await runIn([
        "--yes",
        "--revoke",
        "docs/decisions/a.md",
        "docs/decisions/b.md",
      ]);

      // Then - refused, naming the record, with neither written
      expect({ code, errors }).toStrictEqual({
        code: 1,
        errors: [
          `${invocation.prefix} No files changed.\n${invocation.prefix} docs/decisions/b.md: a \`verified\` item shares its line with another; edit the record by hand`,
        ],
      });

      expect(repo.git("status", "--porcelain")).toBe("");
    });

    test.each([
      {
        description: "a path that isn't there",
        error: "No record at docs/decisions/missing.md.",
        path: "docs/decisions/missing.md",
      },
      {
        description: "a file with no frontmatter",
        error:
          "docs/decisions/plain.md has no frontmatter block, so it isn't a record (§3.2).",
        path: "docs/decisions/plain.md",
      },
    ])("fails on $description", async ({ error, path: recordPath }) => {
      // Given - a committed file with no frontmatter
      repo.write("docs/decisions/plain.md", "# Plain\n");
      repo.commitAll("add plain");

      // When - revoking the path
      const code = await runIn(["--yes", "--revoke", recordPath]);

      // Then - the reason, with nothing changed
      expect({ code, errors }).toStrictEqual({
        code: 1,
        errors: [`${invocation.prefix} ${error}`],
      });

      expect(repo.git("status", "--porcelain")).toBe("");
    });

    test("warns about a record's other uncommitted changes", async () => {
      // Given - a committed signed-off record, then its body edited
      const signed = verifiedRecord({ by: "human:jjloneman", title: "B" });

      repo.write("docs/decisions/b.md", signed);
      repo.commitAll("add b");
      repo.write("docs/decisions/b.md", `${signed}More.\n`);

      // When - revoking it
      const code = await runIn(["--yes", "--revoke", "docs/decisions/b.md"]);

      // Then - warned before the commit takes the edit with it
      expect(code).toBe(0);

      expect(infos[0]).toBe(
        `${invocation.prefix} These also have other uncommitted changes, which the commit will include:\n${invocation.prefix} docs/decisions/b.md`
      );

      expect(repo.git("status", "--porcelain")).toBe("");
    });

    test("fails when git status can't be read", async () => {
      // Given - a committed signed-off record, and an index git can't read
      repo.write(
        "docs/decisions/b.md",
        verifiedRecord({ by: "human:jjloneman", title: "B" })
      );

      repo.commitAll("add b");
      repo.write(".git/index", "garbage\n");

      // When - revoking it
      const code = await runIn(["--yes", "--revoke", "docs/decisions/b.md"]);

      // Then - the reason, with the record left alone
      expect(code).toBe(1);

      expect(errors).toStrictEqual([
        expect.stringContaining("index file smaller than expected"),
      ]);

      expect(repo.read("docs/decisions/b.md")).toBe(
        verifiedRecord({ by: "human:jjloneman", title: "B" })
      );
    });

    test("commits a revocation left on disk by a rejected commit on the re-run", async () => {
      // Given - a revocation whose commit a hook rejected
      repo.write(
        "docs/decisions/b.md",
        verifiedRecord({ by: "human:jjloneman", title: "B" })
      );

      repo.commitAll("add b");
      repo.installFailingHook({ output: "hook says no" });

      const failed = await runIn(["--yes", "--revoke", "docs/decisions/b.md"]);

      expect(failed).toBe(1);

      expect(infos.at(-1)).toBe(
        `${invocation.prefix} Once the commit can go through, run the same command again to commit it.`
      );

      repo.write(".git/hooks/pre-commit", "#!/bin/sh\nexit 0\n");
      infos.length = 0;

      // When - running the same command again
      const code = await runIn(["--yes", "--revoke", "docs/decisions/b.md"]);

      // Then - the revocation committed as it is
      expect(code).toBe(0);

      expect(infos[0]).toBe(
        `${invocation.prefix} committing docs/decisions/b.md: sign-off already revoked, not yet committed`
      );

      expect(infos[1]).toMatch(prefixed(/committed [0-9a-f]+$/u));
      expect(repo.git("status", "--porcelain")).toBe("");
    });

    test.each([
      {
        description: "a record HEAD doesn't hold",
        setUp: (): void => {
          repo.write("docs/decisions/a.md", draftRecord("A"));
        },
      },
      {
        description: "a branch with no commits",
        setUp: (): void => {
          repo.write("docs/decisions/a.md", draftRecord("A"));
          repo.git("checkout", "--quiet", "--orphan", "fresh");
        },
      },
      {
        description: "a record whose sign-off HEAD doesn't hold either",
        setUp: (): void => {
          repo.write("docs/decisions/a.md", draftRecord("A"));
          repo.commitAll("add a");
          repo.write("docs/decisions/a.md", draftRecord("A2"));
        },
      },
    ])(
      "skips $description with no sign-off, as no revocation to commit",
      async ({ setUp }) => {
        // Given - a record with no sign-off of the signer's
        setUp();

        // When - revoking it
        const code = await runIn(["--yes", "--revoke", "docs/decisions/a.md"]);

        // Then - skipped
        expect({ code, infos }).toStrictEqual({
          code: 2,
          infos: [
            `${invocation.prefix} skipped docs/decisions/a.md: no sign-off by human:jjloneman`,
            `${invocation.prefix} Nothing to revoke.`,
          ],
        });
      }
    );

    test("commits a revocation left on disk with other changes, warning about them", async () => {
      // Given - a committed sign-off, taken out by hand with a retitle
      repo.write(
        "docs/decisions/a.md",
        verifiedRecord({ by: "human:jjloneman", title: "A" })
      );

      repo.commitAll("add a");
      repo.write("docs/decisions/a.md", draftRecord("A2"));

      // When - revoking it
      const code = await runIn(["--yes", "--revoke", "docs/decisions/a.md"]);

      // Then - committed as it is, after the warning
      expect(code).toBe(0);

      expect(infos.slice(0, 2)).toStrictEqual([
        `${invocation.prefix} committing docs/decisions/a.md: sign-off already revoked, not yet committed`,
        `${invocation.prefix} These also have other uncommitted changes, which the commit will include:\n${invocation.prefix} docs/decisions/a.md`,
      ]);

      expect(infos[2]).toMatch(prefixed(/committed [0-9a-f]+$/u));
      expect(repo.git("status", "--porcelain")).toBe("");
    });

    test("writes a sign-off HEAD doesn't hold back out, leaving it out of the commit", async () => {
      // Given - one committed sign-off, and one made but never committed
      repo.write(
        "docs/decisions/a.md",
        verifiedRecord({ by: "human:jjloneman", title: "A" })
      );

      repo.write("docs/decisions/b.md", draftRecord("B"));
      repo.commitAll("add records");
      await runIn(["--yes", "--no-commit", "docs/decisions/b.md"]);
      infos.length = 0;

      // When - revoking both
      const code = await runIn([
        "--yes",
        "--revoke",
        "docs/decisions/a.md",
        "docs/decisions/b.md",
      ]);

      // Then - both revoked, and only the committed one in the commit
      expect(code).toBe(0);

      expect(infos[0]).toBe(
        `${invocation.prefix} docs/decisions/b.md: HEAD doesn't hold this sign-off, so the commit leaves it out`
      );

      expect(repo.git("log", "-1", "--format=%B").trim()).toBe(
        "docs(decisions): 📝 revoke sign-off on 1 decision record\n\n- A (a.md)"
      );

      expect(repo.git("status", "--porcelain")).toBe("");
    });

    test("says there's nothing to commit when HEAD held none of the sign-offs", async () => {
      // Given - a sign-off made but never committed
      repo.write("docs/decisions/b.md", draftRecord("B"));
      repo.commitAll("add b");
      await runIn(["--yes", "--no-commit", "docs/decisions/b.md"]);
      infos.length = 0;

      // When - revoking it
      const code = await runIn(["--yes", "--revoke", "docs/decisions/b.md"]);

      // Then - the record back as HEAD holds it, with no commit made
      expect({ code, infos }).toStrictEqual({
        code: 0,
        infos: [
          `${invocation.prefix} docs/decisions/b.md: HEAD doesn't hold this sign-off, so the commit leaves it out`,
          `${invocation.prefix} revoked docs/decisions/b.md`,
          `${invocation.prefix} Nothing to commit: HEAD doesn't hold these sign-offs.`,
        ],
      });

      expect(repo.git("log", "-1", "--format=%s")).toBe("add b\n");
      expect(repo.git("status", "--porcelain")).toBe("");
    });

    test("leaves a new record's sign-off out of the commit", async () => {
      // Given - a signed-off record git doesn't track yet
      repo.write(
        "docs/decisions/a.md",
        verifiedRecord({ by: "human:jjloneman", title: "A" })
      );

      // When - revoking it
      const code = await runIn(["--yes", "--revoke", "docs/decisions/a.md"]);

      // Then - revoked on disk, with nothing committed
      expect(code).toBe(0);

      expect(infos.at(-1)).toBe(
        `${invocation.prefix} Nothing to commit: HEAD doesn't hold these sign-offs.`
      );

      expect(repo.git("status", "--porcelain", "--untracked-files=all")).toBe(
        "?? docs/decisions/a.md\n"
      );
    });

    test("doesn't warn about a renewed sign-off it takes out whole", async () => {
      // Given - a committed sign-off, renewed on disk with a later at
      const signed = verifiedRecord({ by: "human:jjloneman", title: "B" });

      repo.write("docs/decisions/b.md", signed);
      repo.commitAll("add b");

      repo.write(
        "docs/decisions/b.md",
        signed.replace("2026-10-02T13:30:00Z", "2026-10-03T08:00:00Z")
      );

      // When - revoking it
      const code = await runIn(["--yes", "--revoke", "docs/decisions/b.md"]);

      // Then - committed with no warning about other changes
      expect(code).toBe(0);
      expect(infos[0]).toBe(`${invocation.prefix} revoked docs/decisions/b.md`);
      expect(repo.git("status", "--porcelain")).toBe("");
    });

    test("commits a sign-off taken out by hand from a layout the edit refuses", async () => {
      // Given - a committed sign-off sharing its line with another, then
      // taken out by hand
      repo.write(
        "docs/decisions/b.md",
        record([
          ...HEAD_LINES,
          "status: stable",
          "verified: [ { by: human:someone, at: 2026-10-01T13:30:00Z },",
          "  { by: human:jjloneman, at: 2026-10-02T13:30:00Z } ]",
        ])
      );

      repo.commitAll("add b");

      repo.write(
        "docs/decisions/b.md",
        record([...HEAD_LINES, "status: draft"])
      );

      // When - revoking it
      const code = await runIn(["--yes", "--revoke", "docs/decisions/b.md"]);

      // Then - committed as it is, warned about since HEAD can't be compared
      expect(code).toBe(0);

      expect(infos.slice(0, 2)).toStrictEqual([
        `${invocation.prefix} committing docs/decisions/b.md: sign-off already revoked, not yet committed`,
        `${invocation.prefix} These also have other uncommitted changes, which the commit will include:\n${invocation.prefix} docs/decisions/b.md`,
      ]);

      expect(repo.git("status", "--porcelain")).toBe("");
    });

    test("skips a record whose HEAD copy the edit refuses, holding someone else's sign-off", async () => {
      // Given - HEAD's list over several lines, only someone else's, then the
      // record rewritten without it
      repo.write(
        "docs/decisions/b.md",
        record([
          ...HEAD_LINES,
          "status: stable",
          "verified: [ { by: human:someone,",
          "  at: 2026-10-02T13:30:00Z } ]",
        ])
      );

      repo.commitAll("add b");

      repo.write(
        "docs/decisions/b.md",
        record([...HEAD_LINES, "status: draft"])
      );

      // When - revoking it
      const code = await runIn(["--yes", "--revoke", "docs/decisions/b.md"]);

      // Then - skipped, with nothing committed
      expect({ code, infos }).toStrictEqual({
        code: 2,
        infos: [
          `${invocation.prefix} skipped docs/decisions/b.md: no sign-off by human:jjloneman`,
          `${invocation.prefix} Nothing to revoke.`,
        ],
      });
    });

    test("fails when HEAD's copies can't be read", async () => {
      // Given - a changed record whose name holds a line break
      const name = "docs/decisions/a\nb.md";

      repo.write(name, verifiedRecord({ by: "human:jjloneman", title: "A" }));
      repo.commitAll("add a");

      repo.write(
        name,
        `${verifiedRecord({ by: "human:jjloneman", title: "A" })}More.\n`
      );

      // When - revoking it
      const code = await runIn(["--yes", "--revoke", name]);

      // Then - the reason, with the record left alone
      expect({ code, errors }).toStrictEqual({
        code: 1,
        errors: [
          `${invocation.prefix} git cat-file can't read a path with a line break`,
        ],
      });
    });

    test("skips a revocation left on disk under --no-commit", async () => {
      // Given - a committed sign-off, revoked on disk but not committed
      repo.write(
        "docs/decisions/b.md",
        verifiedRecord({ by: "human:jjloneman", title: "B" })
      );

      repo.commitAll("add b");
      await runIn(["--yes", "--revoke", "--no-commit", "docs/decisions/b.md"]);
      infos.length = 0;

      // When - revoking it again, without committing
      const code = await runIn([
        "--yes",
        "--revoke",
        "--no-commit",
        "docs/decisions/b.md",
      ]);

      // Then - nothing left to revoke
      expect(code).toBe(2);
      expect(infos.at(-1)).toBe(`${invocation.prefix} Nothing to revoke.`);
    });
  });
});
