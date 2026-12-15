import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";

import { useCli } from "#test/cli";

import { EXIT_CODES } from "./exit-codes.ts";

/** One bundle and one signer. */
const CONFIG = JSON.stringify({
  okf: { bundles: ["kb"], verifiedBy: "human:a" },
});

/** The current test's scratch repo, the lines each run prints, and `okf`. */
const { infos, repo, runOkf } = useCli(CONFIG);

/** Where the record was signed off. */
const OLD = "kb/a.md";

/** Where it ends up. */
const NEW = "kb/c.md";

/** Where `okf check` writes what the sign-off comment lists. */
const REVIEW_FILE = "review.json";

/** What a row adds to the record. */
const EDIT = "\nA new claim.\n";

/** A signed-off record that cites `src/x.ts`. */
function signed(title: string): string {
  return [
    "---",
    "type: Decision",
    `title: "${title}"`,
    `description: "About ${title}."`,
    "sources:",
    "  - { id: x, resource: ../src/x.ts, title: src/x.ts }",
    "status: stable",
    "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
    "verified: [{ by: human:a, at: 2026-10-02T13:30:00Z }]",
    `---\n\n# ${title}\n\nClaim ${title}.[^x]\n\n[^x]: \`src/x.ts\`.\n`,
  ].join("\n");
}

beforeEach(() => {
  repo.write("kb/index.md", '---\nokf_version: "0.3"\n---\n\n# KB\n');
  repo.write("src/x.ts", "export const x = 1;\n");
  repo.write(OLD, signed("A"));
  repo.write("kb/b.md", signed("B"));
  repo.commitAll("sign off a and b");
  repo.git("tag", "signed");
  repo.write("src/x.ts", "export const x = 2;\n");
  repo.commitAll("change x");
  repo.git("switch", "--quiet", "--create", "side");
});

/** Add to the record at its new path. */
function edit(): void {
  repo.write(NEW, `${repo.read(NEW)}${EDIT}`);
}

/** Run `okf mv` on the record, or on another. */
async function move(...flags: string[]): Promise<void> {
  await runOkf({ args: ["mv", OLD, NEW, ...flags] });
}

/** Run `okf`, and give what it printed. */
async function print(...args: string[]): Promise<string> {
  infos.length = 0;
  await runOkf({ args });

  return infos.join("\n");
}

/** Read what each command says of the record at its new path. */
async function readEveryReader(): Promise<{
  /** Whether `okf check` notes `T007` on it. @example true */
  check: boolean;

  /** The first line `okf diff` prints of it. @example "[okf] kb/c.md: …" */
  diff: string | undefined;

  /** Whether the sign-off comment asks for it. @example true */
  review: boolean;

  /** Whether `okf status` says a file it cites changed. @example true */
  status: boolean;
}> {
  const checked = await print("check", "--review-file", REVIEW_FILE);
  const review = repo.read(REVIEW_FILE);

  rmSync(path.join(repo.root, REVIEW_FILE));

  const diff = await print("diff", NEW);
  const status = await print("status");
  const [, renewals = ""] = status.split("Cited file changed since sign-off");

  return {
    check: checked.includes(`${NEW}:6: info T007`),
    diff: diff.split("\n")[0],
    review: review.includes('"T007"') && review.includes(NEW),
    status: (renewals.split("Settled")[0] ?? "").includes(`${NEW}: `),
  };
}

describe("every reader of a moved record's history", () => {
  test.each([
    {
      change: async (): Promise<void> => {
        await move();
        repo.commitAll("move");
      },
      description: "moved whole",
      says: "unchanged",
    },
    {
      change: async (): Promise<void> => {
        await move();
        edit();
        repo.commitAll("move and edit");
      },
      description: "moved and edited in one commit",
      says: "changes",
    },
    {
      change: async (): Promise<void> => {
        await move();
        edit();
      },
      description: "moved and edited, not committed",
      says: "changes",
    },
    {
      change: async (): Promise<void> => {
        await move("--stub");
      },
      description: "moved with a stub, not committed",
      says: "unchanged",
    },
    {
      change: async (): Promise<void> => {
        await move("--stub");
        repo.commitAll("move with a stub");
      },
      description: "moved with a stub in one commit",
      says: "unchanged",
    },
    {
      change: async (): Promise<void> => {
        await move("--stub");
        edit();
        repo.commitAll("move with a stub and edit");
      },
      description: "moved with a stub and edited in one commit",
      says: "changes",
    },
    {
      change: async (): Promise<void> => {
        await move("--stub");
        const stub = repo.read(OLD);
        repo.git("rm", "--quiet", "--force", OLD);
        repo.commitAll("move");
        repo.write(OLD, stub);
        repo.commitAll("add the stub");
      },
      description: "moved, its stub added in a later commit",
      says: "unchanged",
    },
    {
      change: async (): Promise<void> => {
        await runOkf({ args: ["mv", OLD, "kb/d.md", "--stub"] });
        repo.commitAll("move once");
        await runOkf({ args: ["mv", "kb/d.md", NEW, "--stub"] });
        repo.commitAll("move twice");
      },
      description: "moved twice, each with a stub",
      says: "unchanged",
    },
    {
      change: async (): Promise<void> => {
        await runOkf({ args: ["mv", OLD, "kb/d.md", "--stub"] });
        await runOkf({ args: ["mv", "kb/d.md", NEW, "--stub"] });
        repo.commitAll("move twice at once");
      },
      description: "moved twice with a stub in one commit",
      says: "unchanged",
    },
    {
      change: async (): Promise<void> => {
        await move("--stub");
        edit();
        await runOkf({ args: ["mv", "kb/b.md", "kb/e.md", "--stub"] });
        repo.write("kb/e.md", `${repo.read("kb/e.md")}${EDIT}`);
        repo.commitAll("move both");
      },
      description: "moved and edited with another signed off with it",
      says: "changes",
    },
  ])("agrees on a record $description", async ({ change, says }) => {
    // Given - a signed-off record whose cited file changed, then the move
    await change();

    // When - reading it with each
    const read = await readEveryReader();

    // Then - the sign-off at its old path, with the cited file's change noted
    const signOff = repo.git("rev-parse", "--short", "signed").trim();

    expect(read).toStrictEqual({
      check: true,
      diff: `[okf] ${NEW}: ${says} since human:a's sign-off in ${signOff}, at ${OLD}`,
      review: true,
      status: true,
    });
  });

  test("verifies a record moved past its stub again, as any it notes", async () => {
    // Given - a record moved with a stub, whose cited file changed since
    await move("--stub");
    repo.commitAll("move with a stub");

    // When - signing it off again
    const code = await runOkf({ args: ["verify", "--yes", NEW] });

    // Then - okf verify takes it, and the change is noted no more
    expect(code).toBe(EXIT_CODES.ok);

    await expect(readEveryReader()).resolves.toMatchObject({
      check: false,
      review: false,
      status: false,
    });
  });

  test("credits no record deprecated in place with one that replaced it", async () => {
    // Given - the record deprecated, naming a new one signed off by itself
    repo.write(
      NEW,
      signed("C")
        .replace("2026-10-01T15:00:00Z", "2026-11-01T15:00:00Z")
        .replace("2026-10-02T13:30:00Z", "2026-11-02T13:30:00Z")
    );

    repo.write(
      OLD,
      repo
        .read(OLD)
        .replace("status: stable", "status: deprecated\nsuperseded_by: /c.md")
    );

    repo.commitAll("replace a with c");
    const signOff = repo.git("rev-parse", "--short", "HEAD").trim();

    // When - reading the new one with each
    const read = await readEveryReader();

    // Then - its own sign-off, with no change to its file since
    expect(read).toStrictEqual({
      check: false,
      diff: `[okf] ${NEW}: unchanged since human:a's sign-off in ${signOff}`,
      review: false,
      status: false,
    });
  });

  test("follows a record moved onto another's path and edited", async () => {
    // Given - a record signed off at another time, then replaced by the moved
    // one in one commit, with its own edit
    repo.write(NEW, signed("C").replace("10-02T13:30:00Z", "10-03T13:30:00Z"));
    repo.commitAll("sign off c");
    repo.write(NEW, `${repo.read(OLD)}${EDIT}`);
    repo.git("rm", "--quiet", OLD);
    repo.commitAll("move a over c");

    // When - reading it with each
    const read = await readEveryReader();

    // Then - the moved record's sign-off, never the one it replaced
    const signOff = repo.git("rev-parse", "--short", "signed").trim();

    expect(read).toStrictEqual({
      check: true,
      diff: `[okf] ${NEW}: changes since human:a's sign-off in ${signOff}, at ${OLD}`,
      review: true,
      status: true,
    });
  });

  test("follows a record moved back once its stub is gone", async () => {
    // Given - moved with a stub, then the stub deleted as it moves back
    await move("--stub");
    repo.commitAll("move");
    edit();
    repo.git("rm", "--quiet", OLD);
    repo.git("mv", NEW, OLD);
    repo.commitAll("move back and edit");

    // When - reading its diff
    const diff = await print("diff", OLD);

    // Then - from its first sign-off, its edit shown
    const signOff = repo.git("rev-parse", "--short", "signed").trim();

    expect(diff.split("\n")[0]).toBe(
      `[okf] ${OLD}: changes since human:a's sign-off in ${signOff}`
    );

    expect(diff).toContain("+A new claim.");
  });

  test("follows an uncommitted move back onto its stub's path", async () => {
    // Given - moved with a stub, then moved back over it, not committed
    await move("--stub");
    repo.commitAll("move");
    repo.git("rm", "--quiet", OLD);
    await runOkf({ args: ["mv", NEW, OLD] });
    repo.git("add", "--all");

    // When - checking it, then again once committed
    const uncommitted = await print("check");
    repo.commitAll("move back");
    const committed = await print("check");

    // Then - its cited file's change is noted both times
    expect(uncommitted).toContain(`${OLD}:6: info T007`);
    expect(committed).toContain(`${OLD}:6: info T007`);
  });

  test("follows a record moved to another folder, its links and sources rewritten", async () => {
    // Given - a move that rewrites its `sources`, and renames what it cites
    repo.git("mv", "src/x.ts", "src/y.ts");
    repo.write(OLD, repo.read(OLD).replaceAll("src/x.ts", "src/y.ts"));
    mkdirSync(path.join(repo.root, "kb/sub"));
    await runOkf({ args: ["mv", OLD, "kb/sub/c.md"] });
    repo.commitAll("move both");

    // When - reading its diff
    const diff = await print("diff", "kb/sub/c.md");

    // Then - the rewritten paths, from its sign-off
    const signOff = repo.git("rev-parse", "--short", "signed").trim();

    expect(diff.split("\n")[0]).toBe(
      `[okf] kb/sub/c.md: changes since human:a's sign-off in ${signOff}, at ${OLD}`
    );

    expect(diff).toContain("../../src/y.ts");
  });
});
