import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";

import { forInvocation, INVOCATIONS, useCli } from "#test/cli";
import { draftRecord, verifiedRecord } from "#test/repo";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo } = useCli();

/** The record every test here signs off and revokes. */
const FILE_PATH = "docs/decisions/b.md";

describe.each(INVOCATIONS)("as $command", (invocation) => {
  const { runIn } = forInvocation({ invocation, repo });

  /** Commit a draft, sign it off without committing, and stage the result. */
  async function stageSignOff(): Promise<void> {
    repo.write(FILE_PATH, draftRecord("B"));
    repo.commitAll("add b");
    await runIn(["--yes", "--no-commit", FILE_PATH]);
    repo.git("add", FILE_PATH);
    infos.length = 0;
  }

  /** The line that says the record was staged again, or would be. */
  function stagedLine(verb: "staged" | "would stage"): string {
    return `${invocation.prefix} ${verb} ${FILE_PATH}, so git's index no longer holds the sign-off`;
  }

  /** The line that names a record whose index copy can't be staged again. */
  const STUCK_LINE = `${invocation.prefix} ${FILE_PATH}: git's index still holds the sign-off, which the next commit would take. Run \`git add ${FILE_PATH}\` to stage the revocation with the file's other changes, or \`git restore --staged ${FILE_PATH}\` to unstage it.`;

  describe("run --yes --revoke with the sign-off staged", () => {
    beforeEach(() => {
      mkdirSync(path.join(repo.root, "docs/references"), { recursive: true });
    });

    test("stages the revocation of a sign-off HEAD doesn't hold", async () => {
      // Given - a sign-off made with --no-commit, then staged
      await stageSignOff();

      // When - revoking it
      const code = await runIn(["--yes", "--revoke", FILE_PATH]);

      // Then - the index back as HEAD holds it, with nothing committed
      expect({ code, infos }).toStrictEqual({
        code: 0,
        infos: [
          `${invocation.prefix} ${FILE_PATH}: HEAD doesn't hold this sign-off, so the commit leaves it out`,
          `${invocation.prefix} revoked ${FILE_PATH}`,
          `${invocation.prefix} Nothing to commit: HEAD doesn't hold these sign-offs.`,
          stagedLine("staged"),
        ],
      });

      expect(repo.git("diff", "--cached", "--name-only")).toBe("");
      expect(repo.git("log", "-1", "--format=%s")).toBe("add b\n");
    });

    test("stages the revocation under --no-commit", async () => {
      // Given - a sign-off made with --no-commit, then staged
      await stageSignOff();

      // When - revoking it, without committing
      const code = await runIn(["--yes", "--revoke", "--no-commit", FILE_PATH]);

      // Then - the index no longer holds the sign-off
      expect({ code, infos }).toStrictEqual({
        code: 0,
        infos: [
          `${invocation.prefix} revoked ${FILE_PATH}`,
          `${invocation.prefix} Left uncommitted (--no-commit).`,
          stagedLine("staged"),
        ],
      });

      expect(repo.git("status", "--porcelain")).toBe("");
    });

    test("names a staged sign-off it can't stage without other changes", async () => {
      // Given - a staged sign-off, then another edit left unstaged
      await stageSignOff();
      repo.write(FILE_PATH, `${repo.read(FILE_PATH)}More.\n`);
      const staged = repo.git("diff", "--cached");

      // When - revoking it
      const code = await runIn(["--yes", "--revoke", FILE_PATH]);

      // Then - named, with the index left as it was
      expect(code).toBe(0);
      expect(infos.at(-1)).toBe(STUCK_LINE);
      expect(repo.git("diff", "--cached")).toBe(staged);
    });

    test("says what it would stage under --dry-run, staging nothing", async () => {
      // Given - a staged sign-off
      await stageSignOff();
      const staged = repo.git("diff", "--cached");

      // When - revoking it under --dry-run
      const code = await runIn(["--yes", "--revoke", "--dry-run", FILE_PATH]);

      // Then - the line before the dry run's closing note, and the index as
      // it was
      expect(code).toBe(0);
      expect(infos.at(-2)).toBe(stagedLine("would stage"));
      expect(repo.git("diff", "--cached")).toBe(staged);
    });

    test("stages a revocation an earlier run left on disk", async () => {
      // Given - a staged sign-off, taken out on disk but not in the index
      await stageSignOff();
      repo.write(FILE_PATH, draftRecord("B"));

      // When - revoking it
      const code = await runIn(["--yes", "--revoke", FILE_PATH]);

      // Then - skipped on disk, and staged
      expect({ code, infos }).toStrictEqual({
        code: 0,
        infos: [
          `${invocation.prefix} skipped ${FILE_PATH}: no sign-off by human:jjloneman`,
          `${invocation.prefix} Nothing to commit: HEAD doesn't hold these sign-offs.`,
          stagedLine("staged"),
        ],
      });

      expect(repo.git("status", "--porcelain")).toBe("");
    });

    test("names a staged sign-off with nothing else to revoke", async () => {
      // Given - a staged sign-off, with the disk changed besides
      await stageSignOff();
      repo.write(FILE_PATH, `${draftRecord("B")}More.\n`);

      // When - revoking it
      const code = await runIn(["--yes", "--revoke", FILE_PATH]);

      // Then - named, and nothing to revoke
      expect({ code, infos }).toStrictEqual({
        code: 2,
        infos: [
          `${invocation.prefix} skipped ${FILE_PATH}: no sign-off by human:jjloneman`,
          STUCK_LINE,
          `${invocation.prefix} Nothing to revoke.`,
        ],
      });
    });

    test("fails when git won't stage the revocation", async () => {
      // Given - a staged sign-off, and git's index locked by another process
      await stageSignOff();
      writeFileSync(path.join(repo.root, ".git/index.lock"), "");

      // When - revoking it, without committing
      const code = await runIn(["--yes", "--revoke", "--no-commit", FILE_PATH]);

      // Then - revoked on disk, and the record named as still staged
      expect(code).toBe(1);

      expect(infos.at(-1)).toBe(
        `${invocation.prefix} Left uncommitted (--no-commit).`
      );

      expect(errors).toHaveLength(1);

      expect(errors[0]).toContain(
        `git won't stage ${FILE_PATH}, so its index copy still holds the sign-off`
      );

      expect(repo.read(FILE_PATH)).toBe(draftRecord("B"));
    });

    test("revokes a record whose name holds a line break, leaving the index alone", async () => {
      // Given - a sign-off, made with --no-commit, of a record whose name
      // holds a line break, which git cat-file can't name
      const name = "docs/decisions/a\nb.md";

      repo.write(name, draftRecord("A"));
      repo.commitAll("add a");
      await runIn(["--yes", "--no-commit", name]);
      infos.length = 0;

      // When - revoking it, without committing
      const code = await runIn(["--yes", "--revoke", "--no-commit", name]);

      // Then - revoked on disk, as before the index was read
      expect({ code, errors }).toStrictEqual({ code: 0, errors: [] });
      expect(repo.read(name)).toBe(draftRecord("A"));
    });

    test("fails when git's index can't be read", async () => {
      // Given - a committed sign-off, and an index git can't read
      repo.write(
        FILE_PATH,
        verifiedRecord({ by: "human:jjloneman", title: "B" })
      );

      repo.commitAll("add b");
      repo.write(".git/index", "garbage\n");

      // When - revoking it, without committing
      const code = await runIn(["--yes", "--revoke", "--no-commit", FILE_PATH]);

      // Then - the reason, with the record left alone
      expect(code).toBe(1);
      expect(errors).toHaveLength(1);

      expect(repo.read(FILE_PATH)).toBe(
        verifiedRecord({ by: "human:jjloneman", title: "B" })
      );
    });

    test("names a staged sign-off whose file mode changed since", async () => {
      // Given - a staged sign-off, then the file made executable
      await stageSignOff();
      chmodSync(path.join(repo.root, FILE_PATH), 0o755);
      const staged = repo.git("diff", "--cached");

      // When - revoking it
      const code = await runIn(["--yes", "--revoke", FILE_PATH]);

      // Then - named, since git add would stage the mode too
      expect(code).toBe(0);
      expect(infos.at(-1)).toBe(STUCK_LINE);
      expect(repo.git("diff", "--cached")).toBe(staged);
    });

    test("stages the revocation when the commit of another record fails", async () => {
      // Given - a committed sign-off, a staged one HEAD doesn't hold, and a
      // hook that rejects every commit
      repo.write(
        "docs/decisions/a.md",
        verifiedRecord({ by: "human:jjloneman", title: "A" })
      );

      await stageSignOff();
      repo.installFailingHook({ output: "rejected" });

      // When - revoking both
      const code = await runIn([
        "--yes",
        "--revoke",
        "docs/decisions/a.md",
        FILE_PATH,
      ]);

      // Then - the commit failed, and the staged sign-off staged again
      expect(code).toBe(1);
      expect(infos).toContain(stagedLine("staged"));
      expect(repo.git("diff", "--cached", "--name-only")).toBe("");
    });

    test("stages nothing when the run writes nothing", async () => {
      // Given - a committed sign-off, a staged one HEAD doesn't hold, and a
      // merge in progress, which refuses a commit of only some files
      repo.write(
        "docs/decisions/a.md",
        verifiedRecord({ by: "human:jjloneman", title: "A" })
      );

      await stageSignOff();
      repo.write(".git/MERGE_HEAD", repo.git("rev-parse", "HEAD"));
      const staged = repo.git("diff", "--cached");

      // When - revoking both
      const code = await runIn([
        "--yes",
        "--revoke",
        "docs/decisions/a.md",
        FILE_PATH,
      ]);

      // Then - refused, with the index as it was
      expect(code).toBe(1);
      expect(infos).not.toContain(stagedLine("staged"));
      expect(repo.git("diff", "--cached")).toBe(staged);
    });
  });
});
