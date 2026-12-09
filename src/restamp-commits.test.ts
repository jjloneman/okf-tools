import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { record, useTestRepo } from "#test/repo";

import type { HeadChanges } from "./git-renames.ts";
import type { Outcome } from "./outcome.ts";

import { readCheckedFile } from "./check-engine.ts";
import { revokeRecord } from "./frontmatter/revoke.ts";
import { listPathChanges } from "./git-history.ts";
import { readWorkingTree } from "./git-renames.ts";
import { listRestampCommits } from "./restamp-commits.ts";
import { readSignOffDiff } from "./sign-off-diff.ts";
import { readSourcePaths } from "./source-rules.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** Aliases that expand past the parser's limit, so no stamp can be read. */
const ALIAS_BOMB = [
  "a: &a [x, x, x, x, x, x, x, x, x, x]",
  `b: &b [${"*a, ".repeat(10)}*a]`,
  `c: &c [${"*b, ".repeat(10)}*b]`,
  `d: [${"*c, ".repeat(10)}*c]`,
];

/** A record generated in 2026 that cites `src/a.ts`. */
const CITING = record([
  "type: Decision",
  "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
  "sources: [{ resource: ../src/a.ts }]",
]);

/** A `generated` from 2026-10-01. */
const GENERATED_LINE =
  "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }";

/**
 * Commit everything in the scratch repo, authored and committed at a time,
 * as a rebase or a back-dated commit leaves it.
 */
function commitAt(params: {
  /** When it was authored and committed. @example "2026-10-05T15:00:00Z" */
  at: string;

  /** The commit message. @example "edit a" */
  message: string;
}): void {
  const { at, message } = params;

  repo.git("add", "--all");
  execFileSync("git", ["commit", "--quiet", "-m", message], {
    cwd: repo.root,
    env: { ...process.env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/** List the re-stamps and sign-offs of records in the scratch repo. */
function listStampsOf(params: {
  /**
   * Whether the branch has a commit for `git log` to read.
   *
   * @example false
   */
  hasHead?: boolean;

  /**
   * What reads the working tree, `readWorkingTree` by default.
   *
   * @example `() => ({ isOk: false, reason: "no" })`
   */
  readSinceHead?: () => Outcome<HeadChanges>;

  /** The records, from the repo root. @example `["kb/a.md"]` */
  records: readonly string[];
}): {
  /**
   * Why git couldn't say, one line a record.
   *
   * @example `["Couldn't tell which commits re-stamped …"]`
   */
  failures: string[];

  /**
   * The subjects of each record's re-stamps and sign-offs, sorted, by its
   * path from the repo root.
   *
   * @example `new Map([["kb/a.md", ["add the record"]]])`
   */
  stamps: Map<string, string[]>;

  /**
   * The records re-stamped in the working tree, sorted.
   *
   * @example `["kb/a.md"]`
   */
  uncommitted: string[];
} {
  const {
    hasHead = true,
    readSinceHead = () => readWorkingTree(repo.root),
    records,
  } = params;
  const pathChanges = new Map(
    records.flatMap((filePath) => {
      const changes = listPathChanges({
        filePath,
        hasHead,
        repoRoot: repo.root,
      });

      return changes.isOk ? [[filePath, changes.value] as const] : [];
    })
  );
  const listed = listRestampCommits({
    cited: records.map((filePath) => {
      const file = readCheckedFile({
        bundleDir: "kb",
        doesExist: (target) => existsSync(path.join(repo.root, target)),
        filePath,
        text: repo.read(filePath),
      });

      return { file, paths: readSourcePaths(file) };
    }),
    hasHead,
    pathChanges,
    readSinceHead,
    repoRoot: repo.root,
  });

  return {
    failures: listed.failures,
    stamps: new Map(
      [...listed.stamps.commits].map(([filePath, commits]) => [
        filePath,
        commits.map(({ hash }) => readSubject(hash)).sort(),
      ])
    ),
    uncommitted: [...listed.stamps.uncommitted].sort(),
  };
}

/** Read a commit's subject. */
function readSubject(hash: string): string {
  return repo.git("log", "-1", "--format=%s", hash).trim();
}

describe("listRestampCommits", () => {
  test("doesn't count a rename with no change, committed or not", () => {
    // Given - a record, moved whole in a commit, then again with git mv
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    repo.git("mv", "kb/a.md", "kb/b.md");
    repo.commitAll("move the record");
    repo.git("mv", "kb/b.md", "kb/c.md");

    // When - listing its re-stamps
    const listed = listStampsOf({ records: ["kb/c.md"] });

    // Then - only the commit that added it, at its first path
    expect(listed).toStrictEqual({
      failures: [],
      stamps: new Map([["kb/c.md", ["add the record"]]]),
      uncommitted: [],
    });
  });

  test("skips a record whose renames git couldn't read", () => {
    // Given - a record git's index added, and a working tree git can't read
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.git("add", "--all");

    // When - listing its re-stamps
    const listed = listStampsOf({
      readSinceHead: () => ({ isOk: false, reason: "no working tree" }),
      records: ["kb/a.md"],
    });

    // Then - why, and nothing for the record
    expect(listed).toStrictEqual({
      failures: [
        "Couldn't tell which commits re-stamped or signed off kb/a.md: no working tree",
      ],
      stamps: new Map(),
      uncommitted: [],
    });
  });

  test.each([
    {
      description: "changed only its tags",
      edit: (text: string) =>
        text.replace("type: Decision", "type: Decision\ntags: [a]"),
    },
    {
      description: "only rewrote its generated as a block, keys reordered",
      edit: (text: string) =>
        text.replace(
          GENERATED_LINE,
          "generated:\n  at: 2026-10-01T15:00:00Z\n  by: claude-code/1.0"
        ),
    },
  ])("doesn't count a commit to a record that $description", ({ edit }) => {
    // Given - a record, then changed without a re-stamp or a sign-off
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    repo.write("kb/a.md", edit(CITING));
    repo.commitAll("edit the record");

    // When - listing its re-stamps
    const listed = listStampsOf({ records: ["kb/a.md"] });

    // Then - only the commit that added it
    expect(listed).toStrictEqual({
      failures: [],
      stamps: new Map([["kb/a.md", ["add the record"]]]),
      uncommitted: [],
    });
  });

  test("doesn't count breaking a record's frontmatter, or repairing it", () => {
    // Given - a record, then its frontmatter broken and repaired, with no
    // re-stamp
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    repo.write("kb/a.md", CITING.replace("type: Decision", "type: [Decision"));
    repo.commitAll("break the record");
    repo.write("kb/a.md", CITING);
    repo.commitAll("repair the record");

    // When - listing its re-stamps
    const listed = listStampsOf({ records: ["kb/a.md"] });

    // Then - only the commit that added it
    expect(listed.stamps).toStrictEqual(
      new Map([["kb/a.md", ["add the record"]]])
    );
  });

  test("counts a sign-off", () => {
    // Given - a record, then signed off
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    repo.write(
      "kb/a.md",
      CITING.replace(
        "sources:",
        "verified: [{ by: human:a, at: 2026-10-02T15:00:00Z }]\nsources:"
      )
    );
    repo.commitAll("sign the record off");

    // When - listing its re-stamps
    const listed = listStampsOf({ records: ["kb/a.md"] });

    // Then - the sign-off, beside the commit that added it
    expect(listed.stamps).toStrictEqual(
      new Map([["kb/a.md", ["add the record", "sign the record off"]]])
    );
  });

  test("agrees with okf diff on a moved record's sign-off", () => {
    // Given - a record signed off, edited, then moved with no change
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    const signed = CITING.replace(
      "sources:",
      "verified: [{ by: human:a, at: 2026-10-02T15:00:00Z }]\nsources:"
    );
    repo.write("kb/a.md", signed);
    repo.commitAll("sign the record off");
    repo.write("kb/a.md", `${signed}\nAn edit.\n`);
    repo.commitAll("edit the record");
    repo.git("mv", "kb/a.md", "kb/b.md");
    repo.commitAll("move the record");

    // When - listing its re-stamps, and reading okf diff's sign-off
    const listed = listStampsOf({ records: ["kb/b.md"] });
    const diff = readSignOffDiff({
      filePath: "kb/b.md",
      repoRoot: repo.root,
      text: repo.read("kb/b.md"),
      verifiedBy: "human:a",
    });

    // Then - okf diff's sign-off is the one okf check counts, not the move
    expect(diff).toMatchObject({ isOk: true, value: { kind: "diff" } });
    expect(listed.stamps).toStrictEqual(
      new Map([["kb/b.md", ["add the record", "sign the record off"]]])
    );
    expect(
      diff.isOk && diff.value.kind === "diff"
        ? readSubject(diff.value.shortHash)
        : undefined
    ).toBe("sign the record off");
  });

  test("doesn't count okf verify --revoke taking a sign-off out", () => {
    // Given - a record signed off, then its sign-off revoked as
    // `okf verify --revoke` writes it
    const signed = CITING.replace(
      "sources:",
      "status: stable\nverified: [{ by: human:a, at: 2026-10-02T15:00:00Z }]\nsources:"
    );
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", signed);
    repo.commitAll("add the record");
    const revoked = revokeRecord({ text: signed, verifiedBy: "human:a" });

    if (!revoked.isOk) {
      throw new Error(revoked.reason);
    }

    repo.write("kb/a.md", revoked.text);
    repo.commitAll("revoke the sign-off");

    // When - listing its re-stamps
    const listed = listStampsOf({ records: ["kb/a.md"] });

    // Then - only the commit that added it
    expect(repo.read("kb/a.md")).not.toContain("verified");
    expect(listed.stamps).toStrictEqual(
      new Map([["kb/a.md", ["add the record"]]])
    );
  });

  test.each([
    {
      description: "taking out the newer of a signer's two sign-offs",
      edited:
        "verified: [{ by: human:a, at: 2026-10-02T15:00:00Z }, { by: human:b, at: 2026-10-04T15:00:00Z }]",
      isCounted: false,
    },
    {
      description: "taking out one signer and keeping the other",
      edited: "verified: [{ by: human:b, at: 2026-10-04T15:00:00Z }]",
      isCounted: false,
    },
    {
      description: "renewing a sign-off",
      edited:
        "verified: [{ by: human:a, at: 2026-10-05T15:00:00Z }, { by: human:b, at: 2026-10-04T15:00:00Z }]",
      isCounted: true,
    },
    {
      description: "taking a sign-off out and adding another's",
      edited: "verified: [{ by: human:c, at: 2026-10-05T15:00:00Z }]",
      isCounted: true,
    },
  ])(
    "judges $description by the sign-offs it gains",
    ({ edited, isCounted }) => {
      // Given - a record signed off twice, then its verified edited
      const verified =
        "verified: [{ by: human:a, at: 2026-10-02T15:00:00Z }, { by: human:a, at: 2026-10-03T15:00:00Z }, { by: human:b, at: 2026-10-04T15:00:00Z }]";
      repo.write("src/a.ts", "a\n");
      repo.write(
        "kb/a.md",
        CITING.replace("sources:", `${verified}\nsources:`)
      );
      repo.commitAll("add the record");
      repo.write("kb/a.md", CITING.replace("sources:", `${edited}\nsources:`));
      repo.commitAll("edit the sign-offs");

      // When - listing its re-stamps
      const listed = listStampsOf({ records: ["kb/a.md"] });

      // Then - the edit only when it gained a sign-off
      expect(listed.stamps).toStrictEqual(
        new Map([
          [
            "kb/a.md",
            isCounted
              ? ["add the record", "edit the sign-offs"]
              : ["add the record"],
          ],
        ])
      );
    }
  );

  test("counts a re-stamp that also takes a sign-off out", () => {
    // Given - a record signed off, then re-stamped and its sign-off taken
    // out in one commit
    repo.write("src/a.ts", "a\n");
    repo.write(
      "kb/a.md",
      CITING.replace(
        "sources:",
        "verified: [{ by: human:a, at: 2026-10-02T15:00:00Z }]\nsources:"
      )
    );
    repo.commitAll("add the record");
    repo.write("kb/a.md", CITING.replace("2026-10-01", "2026-10-03"));
    repo.commitAll("re-stamp and revoke");

    // When - listing its re-stamps
    const listed = listStampsOf({ records: ["kb/a.md"] });

    // Then - the re-stamp counts
    expect(listed.stamps).toStrictEqual(
      new Map([["kb/a.md", ["add the record", "re-stamp and revoke"]]])
    );
  });

  test("doesn't count an uncommitted revocation as a re-stamp", () => {
    // Given - a record signed off, then its sign-off taken out, not
    // committed yet
    repo.write("src/a.ts", "a\n");
    repo.write(
      "kb/a.md",
      CITING.replace(
        "sources:",
        "verified: [{ by: human:a, at: 2026-10-02T15:00:00Z }]\nsources:"
      )
    );
    repo.commitAll("add the record");
    repo.write("kb/a.md", CITING);

    // When - listing its re-stamps
    const listed = listStampsOf({ records: ["kb/a.md"] });

    // Then - nothing uncommitted
    expect(listed.uncommitted).toStrictEqual([]);
  });

  test("doesn't count a merge that combined a revocation with a body edit", () => {
    // Given - a record signed off, its sign-off taken out on a side branch
    // while main changed its body, merged with both edits to the record
    const signed = CITING.replace(
      "sources:",
      "verified: [{ by: human:a, at: 2026-10-02T15:00:00Z }]\nsources:"
    );
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", signed);
    repo.commitAll("add the record");
    repo.git("switch", "--quiet", "-c", "side");
    repo.write("kb/a.md", CITING);
    repo.commitAll("revoke the sign-off");
    repo.git("switch", "--quiet", "main");
    repo.write("kb/a.md", `${signed}\nMore.\n`);
    repo.commitAll("edit the record's body");
    repo.git("merge", "--quiet", "--no-ff", "--no-edit", "side");

    // When - listing its re-stamps
    const listed = listStampsOf({ records: ["kb/a.md"] });

    // Then - only the commit that added it, since the merge gained no
    // sign-off against main
    expect(repo.read("kb/a.md")).toBe(`${CITING}\nMore.\n`);
    expect(listed.stamps).toStrictEqual(
      new Map([["kb/a.md", ["add the record"]]])
    );
  });

  test("doesn't count a merge that combined a record's edits", () => {
    // Given - a record re-stamped on a side branch, while main changed its
    // body, merged with both edits to the record
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    repo.git("switch", "--quiet", "-c", "side");
    const restamped = CITING.replace("2026-10-01", "2026-10-03");
    repo.write("kb/a.md", restamped);
    repo.commitAll("re-stamp the record");
    repo.git("switch", "--quiet", "main");
    repo.write("kb/a.md", `${CITING}\nMore.\n`);
    repo.commitAll("edit the record's body");
    repo.git("merge", "--quiet", "--no-ff", "--no-edit", "side");

    // When - listing its re-stamps
    const listed = listStampsOf({ records: ["kb/a.md"] });

    // Then - the side branch's re-stamp, since the merge only took it
    expect(repo.read("kb/a.md")).toBe(`${restamped}\nMore.\n`);
    expect(listed.stamps).toStrictEqual(
      new Map([["kb/a.md", ["add the record", "re-stamp the record"]]])
    );
  });

  test("doesn't count a merge that took a record's re-stamp", () => {
    // Given - a record re-stamped on a side branch, merged into main with
    // only the side's edit to the record
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    commitAt({ at: "2026-10-01T16:00:00Z", message: "add the record" });
    repo.git("switch", "--quiet", "-c", "side");
    repo.write("kb/a.md", CITING.replace("2026-10-01", "2026-10-03"));
    commitAt({ at: "2026-10-03T16:00:00Z", message: "re-stamp the record" });
    repo.git("switch", "--quiet", "main");
    repo.write("notes.txt", "main\n");
    commitAt({ at: "2026-10-02T15:00:00Z", message: "edit main" });
    repo.git("merge", "--quiet", "--no-ff", "--no-edit", "side");

    // When - listing its re-stamps
    const listed = listStampsOf({ records: ["kb/a.md"] });

    // Then - the side's own commit, not the merge
    expect(listed.stamps).toStrictEqual(
      new Map([["kb/a.md", ["add the record", "re-stamp the record"]]])
    );
  });

  test("counts an uncommitted merge that re-stamps a record", () => {
    // Given - a record re-stamped on a side branch, merged into main
    // uncommitted and re-stamped again
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    commitAt({ at: "2026-10-01T16:00:00Z", message: "add the record" });
    repo.git("switch", "--quiet", "-c", "side");
    repo.write("kb/a.md", CITING.replace("2026-10-01", "2026-10-03"));
    commitAt({ at: "2026-10-03T16:00:00Z", message: "re-stamp the record" });
    repo.git("switch", "--quiet", "main");
    repo.write("notes.txt", "main\n");
    commitAt({ at: "2026-10-02T15:00:00Z", message: "edit main" });
    repo.git("merge", "--quiet", "--no-ff", "--no-commit", "side");
    repo.write("kb/a.md", CITING.replace("2026-10-01", "2026-10-04"));

    // When - listing its re-stamps
    const listed = listStampsOf({ records: ["kb/a.md"] });

    // Then - an uncommitted re-stamp, against HEAD's last commit to it
    expect(listed).toStrictEqual({
      failures: [],
      stamps: new Map([["kb/a.md", ["add the record"]]]),
      uncommitted: ["kb/a.md"],
    });
  });

  test("counts adding a record again after a commit deleted it", () => {
    // Given - a record deleted and added again
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    rmSync(path.join(repo.root, "kb/a.md"));
    repo.commitAll("delete the record");
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record again");

    // When - listing its re-stamps
    const listed = listStampsOf({ records: ["kb/a.md"] });

    // Then - both adds, and not the delete
    expect(listed.stamps).toStrictEqual(
      new Map([["kb/a.md", ["add the record", "add the record again"]]])
    );
  });

  test("skips a record whose path has a line break, and lists the rest", () => {
    // Given - two records, one named with a line break
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.write("kb/b\nc.md", CITING);
    repo.commitAll("add the records");

    // When - listing their re-stamps
    const listed = listStampsOf({ records: ["kb/a.md", "kb/b\nc.md"] });

    // Then - why the one is skipped, and the other's re-stamps
    expect(listed).toStrictEqual({
      failures: [
        "Couldn't tell which commits re-stamped or signed off kb/b\nc.md: git cat-file can't read a path with a line break",
      ],
      stamps: new Map([["kb/a.md", ["add the records"]]]),
      uncommitted: [],
    });
  });

  test("counts an uncommitted record as re-stamped in a repo with no commits", () => {
    // Given - a record, uncommitted, on a branch with no commit
    repo.git("update-ref", "-d", "HEAD");
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);

    // When - listing its re-stamps
    const listed = listStampsOf({ hasHead: false, records: ["kb/a.md"] });

    // Then - no commit, and an uncommitted re-stamp
    expect(listed).toStrictEqual({
      failures: [],
      stamps: new Map([["kb/a.md", []]]),
      uncommitted: ["kb/a.md"],
    });
  });

  test.each([
    {
      committed: [GENERATED_LINE, ...ALIAS_BOMB],
      description: "re-stamped, though its stamp can't be read",
      edited: [
        GENERATED_LINE.replace("2026-10-01", "2026-10-03"),
        ...ALIAS_BOMB,
      ],
    },
    {
      committed: [GENERATED_LINE, ...ALIAS_BOMB],
      description: "edited, though its stamp can't be read",
      edited: [GENERATED_LINE, ...ALIAS_BOMB, "title: A"],
    },
    {
      committed: [GENERATED_LINE, "title: [A"],
      description: "repaired from frontmatter HEAD can't read",
      edited: [GENERATED_LINE, "title: A"],
    },
  ])(
    "doesn't count an uncommitted change to a record $description",
    ({ committed, edited }) => {
      // Given - a committed record whose stamp can't be read, then edited
      // and left uncommitted
      repo.write("src/a.ts", "export {};\n");
      repo.write(
        "kb/a.md",
        record([
          "type: Decision",
          "sources: [{ resource: ../src/a.ts }]",
          ...committed,
        ])
      );
      commitAt({ at: "2026-10-02T15:00:00Z", message: "add the record" });
      repo.write(
        "kb/a.md",
        record([
          "type: Decision",
          "sources: [{ resource: ../src/a.ts }]",
          ...edited,
        ])
      );

      // When - listing its re-stamps
      const listed = listStampsOf({ records: ["kb/a.md"] });

      // Then - neither the commit nor the working tree, since only a stamp
      // that can be read on both sides, and differs, is a re-stamp
      expect(listed).toStrictEqual({
        failures: [],
        stamps: new Map([["kb/a.md", []]]),
        uncommitted: [],
      });
    }
  );

  test("doesn't count an uncommitted record recreated after a commit deleted it", () => {
    // Given - a record committed, then deleted in a commit, then written
    // again with a later generated, left uncommitted
    repo.write("src/a.ts", "export {};\n");
    repo.write("kb/a.md", CITING);
    commitAt({ at: "2026-10-02T15:00:00Z", message: "add the record" });
    repo.git("rm", "--quiet", "--", "kb/a.md");
    commitAt({ at: "2026-10-02T16:00:00Z", message: "remove the record" });
    repo.write("kb/a.md", CITING.replace("2026-10-01", "2026-10-03"));

    // When - listing its re-stamps
    const listed = listStampsOf({ records: ["kb/a.md"] });

    // Then - no uncommitted re-stamp, since the deleting commit holds no
    // version to judge one against
    expect(listed).toStrictEqual({
      failures: [],
      stamps: new Map([["kb/a.md", ["add the record"]]]),
      uncommitted: [],
    });
  });
});
