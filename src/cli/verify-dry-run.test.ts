import { mkdirSync, unlinkSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  commitYesRecords,
  forInvocation,
  INVOCATIONS,
  useCli,
} from "#test/cli";
import { draftRecord, verifiedRecord } from "#test/repo";

import { formatLines } from "../output.ts";
import { formatDiff } from "../text-diff.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo } = useCli();

/** The time the fake clock is set to, so every sign-off reads it. */
const AT = "2026-11-25T10:00:00Z";

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(AT), toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe.each(INVOCATIONS)("as $command", (invocation) => {
  const { runIn } = forInvocation({ invocation, repo });
  const { prefix } = invocation;

  /** The diff a run prints for a record, under the invocation's prefix. */
  const printedDiff = (params: {
    /** The record's text after the edit. @example `"---\n…"` */
    after: string;

    /** The record's text before the edit. @example `"---\n…"` */
    before: string;

    /** The record's path. @example "docs/decisions/a.md" */
    filePath: string;
  }): string => formatLines({ message: formatDiff(params), prefix });

  describe("run --yes --dry-run", () => {
    test("prints the sign-off a real run then makes, and writes and commits nothing", async () => {
      // Given - committed drafts
      commitYesRecords(repo);
      const head = repo.git("rev-parse", "HEAD");

      // When - verifying one as a dry run
      const code = await runIn(["--yes", "--dry-run", "docs/decisions/a.md"]);

      // Then - the diff, what it would do, and nothing written or committed
      expect(code).toBe(0);
      expect(errors).toStrictEqual([]);
      expect(repo.read("docs/decisions/a.md")).toBe(draftRecord("A"));
      expect(repo.git("rev-parse", "HEAD")).toBe(head);

      const printed = [...infos];

      // When - verifying it for real
      infos.length = 0;
      await runIn(["--yes", "docs/decisions/a.md"]);

      // Then - the edit the dry run printed
      expect(printed).toStrictEqual([
        printedDiff({
          after: repo.read("docs/decisions/a.md"),
          before: draftRecord("A"),
          filePath: "docs/decisions/a.md",
        }),
        `${prefix} would verify docs/decisions/a.md`,
        `${prefix} would commit docs/decisions/a.md`,
        `${prefix} Dry run: nothing was written.`,
      ]);
    });

    test("says nothing of a commit under --no-commit", async () => {
      // Given - committed drafts
      commitYesRecords(repo);

      // When - verifying one as a dry run that wouldn't commit
      const code = await runIn([
        "--yes",
        "--dry-run",
        "--no-commit",
        "docs/decisions/a.md",
      ]);

      // Then - no commit named
      expect(code).toBe(0);
      expect(infos.slice(1)).toStrictEqual([
        `${prefix} would verify docs/decisions/a.md`,
        `${prefix} Dry run: nothing was written.`,
      ]);
    });

    test("exits as a real run does when there's nothing to verify", async () => {
      // Given - a record already signed off
      commitYesRecords(repo);

      // When - verifying it as a dry run
      const code = await runIn(["--yes", "--dry-run", "docs/decisions/b.md"]);

      // Then - nothing to verify
      expect(code).toBe(2);
      expect(infos.at(-1)).toBe(`${prefix} Nothing to verify.`);
    });

    test("refuses as a real run does when git won't commit", async () => {
      // Given - a merge stopped before its commit
      commitYesRecords(repo);
      repo.git("checkout", "--quiet", "-b", "other");
      repo.write("other.txt", "x\n");
      repo.commitAll("other");
      repo.git("checkout", "--quiet", "feature");
      repo.write("feature.txt", "y\n");
      repo.commitAll("feature");
      repo.git("merge", "--quiet", "--no-ff", "--no-commit", "other");

      // When - verifying a draft as a dry run
      const code = await runIn(["--yes", "--dry-run", "docs/decisions/a.md"]);

      // Then - the refusal a real run gives, and nothing printed as done
      expect(code).toBe(1);
      expect(errors).toStrictEqual([
        `${prefix} A merge is in progress, and git won't commit only some files during one; finish or abort it first.\n${prefix} No files changed.`,
      ]);
      expect(infos).toStrictEqual([]);
    });

    test("says it would commit a sign-off a rejected commit left on disk", async () => {
      // Given - a sign-off left on disk by a commit a hook rejected
      commitYesRecords(repo);
      repo.installFailingHook({ output: "hook says no" });
      await runIn(["--yes", "docs/decisions/a.md"]);
      unlinkSync(path.join(repo.root, ".git/hooks/pre-commit"));
      infos.length = 0;

      // When - running the same command as a dry run
      const code = await runIn(["--yes", "--dry-run", "docs/decisions/a.md"]);

      // Then - what it would commit, in the conditional
      expect(code).toBe(0);
      expect(infos).toStrictEqual([
        `${prefix} would commit docs/decisions/a.md: already verified, not yet committed`,
        `${prefix} would commit docs/decisions/a.md`,
        `${prefix} Dry run: nothing was written.`,
      ]);
    });
  });

  describe("run --yes --revoke --dry-run", () => {
    test("prints the revocation a real run then makes, and writes and commits nothing", async () => {
      // Given - a committed record signed off by the configured signer
      const signed = verifiedRecord({ by: "human:jjloneman", title: "B" });
      mkdirSync(path.join(repo.root, "docs/references"), { recursive: true });
      repo.write("docs/decisions/b.md", signed);
      repo.commitAll("add b");
      const head = repo.git("rev-parse", "HEAD");

      // When - revoking it as a dry run
      const code = await runIn([
        "--yes",
        "--revoke",
        "--dry-run",
        "docs/decisions/b.md",
      ]);

      // Then - nothing written or committed
      expect(code).toBe(0);
      expect(errors).toStrictEqual([]);
      expect(repo.read("docs/decisions/b.md")).toBe(signed);
      expect(repo.git("rev-parse", "HEAD")).toBe(head);

      const printed = [...infos];

      // When - revoking it for real
      await runIn(["--yes", "--revoke", "docs/decisions/b.md"]);

      // Then - the edit the dry run printed
      expect(printed).toStrictEqual([
        printedDiff({
          after: repo.read("docs/decisions/b.md"),
          before: signed,
          filePath: "docs/decisions/b.md",
        }),
        `${prefix} would revoke docs/decisions/b.md`,
        `${prefix} would commit docs/decisions/b.md`,
        `${prefix} Dry run: nothing was written.`,
      ]);
    });

    test("says it would commit a revocation a rejected commit left on disk", async () => {
      // Given - a revocation whose commit a hook rejected
      mkdirSync(path.join(repo.root, "docs/references"), { recursive: true });
      repo.write(
        "docs/decisions/b.md",
        verifiedRecord({ by: "human:jjloneman", title: "B" })
      );
      repo.commitAll("add b");
      repo.installFailingHook({ output: "hook says no" });
      await runIn(["--yes", "--revoke", "docs/decisions/b.md"]);
      unlinkSync(path.join(repo.root, ".git/hooks/pre-commit"));
      infos.length = 0;

      // When - running the same command as a dry run
      const code = await runIn([
        "--yes",
        "--revoke",
        "--dry-run",
        "docs/decisions/b.md",
      ]);

      // Then - what it would commit, in the conditional
      expect(code).toBe(0);
      expect(infos).toStrictEqual([
        `${prefix} would commit docs/decisions/b.md: sign-off already revoked, not yet committed`,
        `${prefix} would commit docs/decisions/b.md`,
        `${prefix} Dry run: nothing was written.`,
      ]);
    });

    test("says there'd be nothing to commit when HEAD holds none of the sign-offs", async () => {
      // Given - a sign-off made but never committed
      mkdirSync(path.join(repo.root, "docs/references"), { recursive: true });
      repo.write("docs/decisions/b.md", draftRecord("B"));
      repo.commitAll("add b");
      await runIn(["--yes", "--no-commit", "docs/decisions/b.md"]);
      infos.length = 0;

      // When - revoking it as a dry run
      const code = await runIn([
        "--yes",
        "--revoke",
        "--dry-run",
        "docs/decisions/b.md",
      ]);

      // Then - why nothing would be committed
      expect(code).toBe(0);
      expect(infos.slice(-3)).toStrictEqual([
        `${prefix} would revoke docs/decisions/b.md`,
        `${prefix} Nothing to commit: HEAD doesn't hold these sign-offs.`,
        `${prefix} Dry run: nothing was written.`,
      ]);
    });
  });
});
