import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";

import { useCli } from "#test/cli";
import { NON_CONCEPTS } from "#test/records";
import {
  draftRecord,
  EMPTY_PACKAGE_JSON,
  VERIFIED_BY,
  verifiedRecord,
} from "#test/repo";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli(EMPTY_PACKAGE_JSON);

beforeEach(() => {
  repo.write(
    "package.json",
    JSON.stringify({
      okf: { bundles: ["docs/decisions"], verifiedBy: VERIFIED_BY },
    })
  );

  repo.write("docs/decisions/a.md", draftRecord("A"));
  repo.commitAll("draft a");
});

/** Run `okf diff` from the repo root, or a directory in it. */
function runDiffIn(args: string[], directory = "."): Promise<number> {
  return runOkf({
    args: ["diff", ...args],
    cwd: path.join(repo.root, directory),
  });
}

/** Sign a off in a commit, and return its short hash. */
function signA(): string {
  repo.write(
    "docs/decisions/a.md",
    verifiedRecord({ by: VERIFIED_BY, title: "A" })
  );

  repo.commitAll("sign a");

  return repo.git("rev-parse", "--short", "HEAD").trim();
}

describe("okf diff", () => {
  test("prints each record's changes since its sign-off, prefixed", async () => {
    // Given - a signed, then edited, and a draft never signed
    const signOff = signA();

    repo.write(
      "docs/decisions/a.md",
      verifiedRecord({ by: VERIFIED_BY, title: "A" }).replace(
        "Body text.",
        "Edited."
      )
    );

    repo.write("docs/decisions/b.md", draftRecord("B"));

    // When - diffing both from the bundle
    const code = await runDiffIn(["a.md", "b.md"], "docs/decisions");

    // Then - a's diff, then b whole, every line under okf's prefix
    expect(code).toBe(0);
    expect(errors).toStrictEqual([]);

    expect(infos[0]).toContain(
      `[okf] docs/decisions/a.md: changes since ${VERIFIED_BY}'s sign-off in ${signOff}\n[okf]\n[okf] diff --git`
    );

    expect(infos[0]).toContain("[okf] -Body text.\n[okf] +Edited.");

    expect(infos[1]).toContain(
      `[okf] docs/decisions/b.md: never signed off by ${VERIFIED_BY}, so here is the whole record\n[okf]\n[okf] ---\n[okf] type: Decision`
    );
  });

  test("prints only the heading for a record unchanged since its sign-off", async () => {
    // Given - a signed record
    const signOff = signA();

    // When - diffing it
    const code = await runDiffIn(["docs/decisions/a.md"]);

    // Then - one line
    expect(code).toBe(0);

    expect(infos).toStrictEqual([
      `[okf] docs/decisions/a.md: unchanged since ${VERIFIED_BY}'s sign-off in ${signOff}`,
    ]);
  });

  test("diffs from another signer's sign-off with --by", async () => {
    // Given - a record signed by the default signer
    signA();

    // When - diffing from someone else's
    const code = await runDiffIn([
      "--by",
      "human:someone",
      "docs/decisions/a.md",
    ]);

    // Then - never signed by them
    expect(code).toBe(0);
    expect(infos[0]).toContain("never signed off by human:someone");
  });

  test("prints its usage for --help", async () => {
    // When - asking for help
    const code = await runDiffIn(["--help"]);

    // Then - the usage on stdout
    expect(code).toBe(0);
    expect(infos.join("\n")).toContain("[okf] usage: okf diff [options]");
  });

  test("lists diff among okf's commands", async () => {
    // When - asking okf for help
    await runOkf({
      args: ["--help"],
    });

    // Then - the command listed
    expect(infos.join("\n")).toContain("[okf]   diff    ");
  });

  test.each([
    {
      args: [],
      description: "no record",
      expected: "[okf] Name at least one record.",
    },
    {
      args: ["--yes", "docs/decisions/a.md"],
      description: "an unknown flag",
      expected: expect.stringContaining("--yes") as unknown,
    },
  ])("fails with its usage on $description", async ({ args, expected }) => {
    // When - running so
    const code = await runDiffIn(args);

    // Then - why, then the usage, on stderr
    expect(code).toBe(1);
    expect(errors[0]?.split("\n")[0]).toStrictEqual(expected);
    expect(errors.join("\n")).toContain("[okf] usage: okf diff [options]");
  });

  test.each([
    {
      args: ["--by", "nobody", "docs/decisions/a.md"],
      description: "a signer that isn't an actor",
      expected: /^\[okf\] "nobody" isn't an actor/u,
    },
    {
      args: ["docs/other/a.md"],
      description: "a path outside the bundles",
      expected:
        /^\[okf\] docs\/other\/a\.md isn't a record in docs\/decisions\.$/u,
    },
  ])("fails on $description", async ({ args, expected }) => {
    // When - running so
    const code = await runDiffIn(args);

    // Then - why
    expect(code).toBe(1);
    expect(errors[0]).toMatch(expected);
  });

  test.each([
    {
      description: "a file with no `type`",
      expected:
        "[okf] docs/decisions/no-type.md has no `type` in its frontmatter, or an empty one, so it isn't a record (§3.2).",
      filePath: "docs/decisions/no-type.md",
      isRecordPrinted: true,
    },
    {
      description: "a file under a dot-folder",
      expected:
        '[okf] docs/decisions/.drafts/hidden.md is under a name starting with ".", and OKF leaves those out of the bundle (§3.2).',
      filePath: "docs/decisions/.drafts/hidden.md",
      isRecordPrinted: false,
    },
  ])(
    "fails on $description",
    async ({ expected, filePath, isRecordPrinted }) => {
      // Given - the file, written as its fixture says
      repo.write(filePath, NON_CONCEPTS[filePath] ?? "");

      // When - diffing it beside a record
      const code = await runDiffIn([filePath, "docs/decisions/a.md"]);

      // Then - why it isn't a record, on stderr, and the record still printed
      // unless the path was refused before any was read
      expect(code).toBe(1);
      expect(errors).toStrictEqual([expected]);

      expect(
        infos.some((line) =>
          line.startsWith("[okf] docs/decisions/a.md: never signed off")
        )
      ).toBe(isRecordPrinted);
    }
  );

  test("fails on a record that isn't valid UTF-8, after printing the rest", async () => {
    // Given - a record whose bytes aren't UTF-8, beside a draft
    writeFileSync(
      path.join(repo.root, "docs/decisions/a.md"),
      Buffer.from([0xff, 0xfe])
    );

    repo.write("docs/decisions/b.md", draftRecord("B"));

    // When - diffing both
    const code = await runDiffIn([
      "docs/decisions/a.md",
      "docs/decisions/b.md",
    ]);

    // Then - why, and the draft still printed
    expect(code).toBe(1);

    expect(errors).toStrictEqual([
      "[okf] docs/decisions/a.md can't be read: it isn't valid UTF-8.",
    ]);

    expect(infos[0]).toContain("[okf] docs/decisions/b.md: never signed off");
  });

  test("fails when git can't read the record's history", async () => {
    // Given - a signed record, with git's index corrupt
    repo.write(
      "docs/decisions/a.md",
      verifiedRecord({ by: VERIFIED_BY, title: "A" })
    );

    writeFileSync(path.join(repo.root, ".git", "index"), "not an index");

    // When - diffing it
    const code = await runDiffIn(["docs/decisions/a.md"]);

    // Then - why
    expect(code).toBe(1);

    expect(errors[0]).toMatch(
      /^\[okf\] Couldn't read git status for docs\/decisions\/a\.md: /u
    );
  });

  test("says why when package.json can't be read, instead of throwing", async () => {
    // Given - a package.json that is a folder, which can't be read
    rmSync(path.join(repo.root, "package.json"));
    mkdirSync(path.join(repo.root, "package.json"));

    // When - diffing
    const code = await runDiffIn(["docs/decisions/a.md"]);

    // Then - the error, as a failure
    expect(code).toBe(1);

    expect(errors[0]).toMatch(/^\[okf\] package\.json can't be read: EISDIR/u);
  });
});
