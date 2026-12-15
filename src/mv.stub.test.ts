import { existsSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";

import { useCli } from "#test/cli";
import { MOVE_FROM } from "#test/records";

import { EXIT_CODES } from "./exit-codes.ts";
import { readStubTarget } from "./mv-stub.ts";

/** One bundle, checked with every recommended rule. */
const CONFIG = JSON.stringify({
  okf: {
    bundles: ["docs/decisions"],
    rules: { extends: "recommended" },
    verifiedBy: "human:jjloneman",
  },
});

/** The current test's scratch repo, the lines each run prints, and `okf`. */
const { errors, infos, repo, runOkf } = useCli(CONFIG);

/** The bundle's root index. */
const ROOT_INDEX = "docs/decisions/index.md";

/** The root index's front, declared v0.3. */
const INDEX_HEAD = '---\nokf_version: "0.3"\n---\n\n# Decisions\n\n';

/** The index of the subfolder some tests move the record into. */
const SUB_INDEX = "docs/decisions/sub/index.md";

/** The line the stub of record A gets in an index of its own folder. */
const STUB_LINE =
  "- [A (moved)](a.md) - Moved; superseded_by names where it is now.\n";

/** A signed-off record, by its title, body and any more frontmatter. */
function signed(params: {
  /** Its body, after the frontmatter. @example `"\n# A\n"` */
  body?: string;

  /** More frontmatter lines. @example ["sources:"] */
  more?: readonly string[];

  /** Its title. @example "A" */
  title: string;
}): string {
  const { body, more = [], title } = params;

  return [
    "---",
    "type: Decision",
    `title: "${title}"`,
    `description: "About ${title}."`,
    ...more,
    "status: stable",
    'generated: { by: "claude-code/2.1.316", at: "2026-10-01T15:00:00Z" }',
    "verified:",
    '  - { by: "human:jjloneman", at: "2026-10-02T13:30:00Z" }',
    `---\n${body ?? `\n# ${title}\n`}`,
  ].join("\n");
}

beforeEach(() => {
  repo.write(
    ROOT_INDEX,
    `${INDEX_HEAD}- [A](a.md) - About A.\n- [B](b.md) - About B.\n`
  );

  repo.write(MOVE_FROM, signed({ title: "A" }));

  repo.write(
    "docs/decisions/b.md",
    signed({ body: "\n# B\n\nSee [A](a.md).\n", title: "B" })
  );
});

/** Run `okf check --strict`, and give its lines that name a rule. */
async function check(): Promise<string[]> {
  errors.length = 0;
  infos.length = 0;
  await runOkf({ args: ["check", "--strict"] });

  return [...errors, ...infos].filter((line) =>
    / (?:error|info|warning) /u.test(line)
  );
}

/** A signed-off computation that passes `okf check --strict`. */
const COMPUTATION = [
  "---",
  "type: Attested Computation",
  'title: "A"',
  'description: "About A."',
  "status: stable",
  "runtime: bigquery",
  "attester:",
  "  resource: https://example.com/attester.py",
  'generated: { by: "claude-code/2.1.316", at: "2026-10-01T15:00:00Z" }',
  "verified:",
  '  - { by: "human:jjloneman", at: "2026-10-02T13:30:00Z" }',
  "---",
  "",
  "# Computation",
  "",
  "```sql",
  "SELECT 1",
  "```",
  "",
].join("\n");

/** Commit the records on `main`, then start a branch to move them on. */
function commitOnMain(): void {
  repo.commitAll("add the records");
  repo.git("switch", "--quiet", "--create", "side");
}

/** Run `okf mv --stub` on record A. */
function moveWithStub(to: string, ...flags: string[]): Promise<number> {
  return runOkf({ args: ["mv", MOVE_FROM, to, "--stub", ...flags] });
}

describe("okf mv --stub", () => {
  test("leaves a computation's stub that okf check --strict passes", async () => {
    // Given - an Attested Computation no check finds anything in
    repo.write(MOVE_FROM, COMPUTATION);
    commitOnMain();

    await expect(check()).resolves.toStrictEqual([]);

    // When - moving it, leaving a stub
    const code = await moveWithStub("docs/decisions/c.md");

    // Then - the stub and the computation both pass
    expect(code).toBe(EXIT_CODES.ok);
    expect(repo.read(MOVE_FROM)).toContain("type: Reference\n");
    expect(repo.read("docs/decisions/c.md")).toBe(COMPUTATION);
    await expect(check()).resolves.toStrictEqual([]);

    // When - moving the computation on
    repo.commitAll("move it");

    await runOkf({
      args: ["mv", "docs/decisions/c.md", "docs/decisions/d.md"],
    });

    // Then - its stub follows it, recognized by what it holds, not its type
    expect(readStubTarget(repo.read(MOVE_FROM))).toBe("/d.md");
    await expect(check()).resolves.toStrictEqual([]);
  });

  test("leaves a staged stub that names the new path, in the same index", async () => {
    // Given - a tracked record, linked from outside the bundle too
    repo.write("README.md", "See [A](docs/decisions/a.md).\n");
    commitOnMain();

    // When - renaming it in its folder
    const code = await moveWithStub("docs/decisions/c.md");

    // Then - the stub at its old path, both listed, every link moved
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);

    expect(infos).toStrictEqual([
      "[okf] Moved docs/decisions/a.md to docs/decisions/c.md, and left a stub at docs/decisions/a.md.",
      "[okf] README.md:1 links to docs/decisions/a.md, which the stub keeps working; point it at docs/decisions/c.md when you can.",
      "[okf] Rewrote docs/decisions/b.md.",
      "[okf] Rewrote docs/decisions/index.md.",
    ]);

    expect(readStubTarget(repo.read(MOVE_FROM))).toBe("/c.md");
    expect(repo.read("docs/decisions/c.md")).toBe(signed({ title: "A" }));
    expect(repo.read("docs/decisions/b.md")).toContain("[A](c.md)");

    expect(repo.read(ROOT_INDEX)).toBe(
      `${INDEX_HEAD}- [A](c.md) - About A.\n${STUB_LINE}- [B](b.md) - About B.\n`
    );

    expect(repo.git("diff", "--cached", "--name-only").split("\n")).toContain(
      MOVE_FROM
    );

    expect(repo.git("diff", "--", MOVE_FROM)).toBe("");
    await expect(check()).resolves.toStrictEqual([]);
  });

  test.each([
    {
      description: "drops a plain line to the record",
      expected: `${STUB_LINE}- [B](b.md) - About B.\n`,
      lines: "- [A](a.md) - About A.\n- [B](b.md) - About B.\n",
    },
    {
      description: "keeps a line with a note, naming the new path",
      expected: `- [A](sub/a.md) - About A.\n  - A note.\n${STUB_LINE}- [B](b.md) - About B.\n`,
      lines: "- [A](a.md) - About A.\n  - A note.\n- [B](b.md) - About B.\n",
    },
  ])(
    "lists the stub in the old index, which $description",
    async ({ expected, lines }) => {
      // Given - a subfolder with an index of its own
      repo.write(ROOT_INDEX, `${INDEX_HEAD}${lines}`);
      repo.write(SUB_INDEX, "# Sub\n");
      commitOnMain();

      // When - moving the record there
      const code = await moveWithStub("docs/decisions/sub/a.md");

      // Then - the old index lists the stub, and the new one the record
      expect(code).toBe(EXIT_CODES.ok);
      expect(readStubTarget(repo.read(MOVE_FROM))).toBe("/sub/a.md");
      expect(repo.read(ROOT_INDEX)).toBe(`${INDEX_HEAD}${expected}`);
      expect(repo.read(SUB_INDEX)).toBe("# Sub\n\n- [A](a.md) - About A.\n");
      await expect(check()).resolves.toStrictEqual([]);
    }
  );

  test("lists the stub when it was the old index's only record", async () => {
    // Given - an index listing one record, and a subfolder with its own
    repo.write("docs/decisions/one/index.md", "# One\n\n- [C](c.md)\n");
    repo.write("docs/decisions/one/c.md", signed({ title: "C" }));
    repo.write(SUB_INDEX, "# Sub\n");
    commitOnMain();

    // When - moving it to the other index
    const code = await runOkf({
      args: [
        "mv",
        "docs/decisions/one/c.md",
        "docs/decisions/sub/c.md",
        "--stub",
      ],
    });

    // Then - the old index lists the stub alone
    expect(code).toBe(EXIT_CODES.ok);

    expect(repo.read("docs/decisions/one/index.md")).toBe(
      "# One\n\n- [C (moved)](c.md) - Moved; superseded_by names where it is now.\n\n"
    );

    await expect(check()).resolves.toStrictEqual([]);
  });

  test("leaves the stub of an untracked record untracked", async () => {
    // When - moving a record git doesn't track
    const code = await moveWithStub("docs/decisions/c.md");

    // Then - the stub, with nothing staged
    expect(code).toBe(EXIT_CODES.ok);
    expect(readStubTarget(repo.read(MOVE_FROM))).toBe("/c.md");
    expect(repo.git("diff", "--cached", "--name-only")).toBe("");
  });

  test("--dry-run prints the stub as a new file and writes nothing", async () => {
    // Given - a tracked record
    commitOnMain();

    // When - previewing the move
    const code = await moveWithStub("docs/decisions/c.md", "--dry-run");

    // Then - the stub's diff first, and the repo as it was
    expect(code).toBe(EXIT_CODES.ok);
    expect(infos[0]).toContain("docs/decisions/a.md");
    expect(infos.join("\n")).toContain("+superseded_by: /c.md");

    expect(infos).toContain(
      "[okf] Would move docs/decisions/a.md to docs/decisions/c.md, and leave a stub at docs/decisions/a.md."
    );

    expect(repo.git("status", "--porcelain")).toBe("");
  });

  test("refuses an old path git ignores, writing nothing", async () => {
    // Given - a record whose path a later rule ignores
    repo.write(".gitignore", "a.md\n");
    commitOnMain();
    repo.git("add", "--force", MOVE_FROM);
    repo.commitAll("track it anyway");

    // When - moving it with a stub
    const code = await moveWithStub("docs/decisions/c.md");

    // Then - why, and nothing moved
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      "[okf] git ignores docs/decisions/a.md, so a clone would never get a stub there; run okf mv without --stub.",
      "[okf] Nothing was written.",
    ]);

    expect(repo.git("status", "--porcelain")).toBe("");
  });

  test("points the first stub at the record when it moves again", async () => {
    // Given - a record moved once, its stub left
    commitOnMain();
    await moveWithStub("docs/decisions/c.md");
    repo.commitAll("move it");

    // When - moving it again, leaving a second stub
    const code = await runOkf({
      args: ["mv", "docs/decisions/c.md", "docs/decisions/d.md", "--stub"],
    });

    // Then - both stubs name where it is now
    expect(code).toBe(EXIT_CODES.ok);
    expect(readStubTarget(repo.read(MOVE_FROM))).toBe("/d.md");
    expect(readStubTarget(repo.read("docs/decisions/c.md"))).toBe("/d.md");
    await expect(check()).resolves.toStrictEqual([]);
  });

  test.each([
    { body: "\n# A\n", description: "with a body" },
    { body: "", description: "with no body, as the stub has" },
  ])(
    "keeps a sign-off until the moved record is edited, $description",
    async ({ body }) => {
      // Given - a signed-off record on main, moved with a stub on a branch
      repo.write(MOVE_FROM, signed({ body, title: "A" }));
      commitOnMain();
      await moveWithStub("docs/decisions/c.md");
      repo.commitAll("move it");

      await expect(check()).resolves.toStrictEqual([]);

      // When - changing what it says, with no re-stamp
      repo.write(
        "docs/decisions/c.md",
        `${repo.read("docs/decisions/c.md")}\nA new claim.\n`
      );

      // Then - the sign-off no longer covers it
      const unstamped = expect.stringMatching(
        /docs\/decisions\/c\.md:\d+: error T006 /u
      ) as unknown;

      await expect(check()).resolves.toStrictEqual([unstamped]);

      // When - signing the stub off too
      await runOkf({ args: ["verify", "--yes", MOVE_FROM] });

      // Then - the moved record still fails
      await expect(check()).resolves.toStrictEqual([unstamped]);
    }
  );

  test.each([
    { description: "with no stub", flags: [] },
    { description: "past a committed stub", flags: ["--stub"] },
  ])(
    "keeps the notice of a cited file changed before the move, $description",
    async ({ flags }) => {
      // Given - a signed-off record whose cited file changed since
      const more = [
        "sources:",
        "  - id: x",
        "    resource: ../../src/x.ts",
        "    title: src/x.ts",
      ];
      const body = "\n# A\n\nA claim.[^x]\n\n[^x]: `src/x.ts`.\n";

      repo.write("src/x.ts", "export const x = 1;\n");
      repo.write(MOVE_FROM, signed({ body, more, title: "A" }));
      repo.commitAll("add the records");
      repo.write("src/x.ts", "export const x = 2;\n");
      commitOnMain();

      const noted = expect.stringContaining("info T007") as unknown;

      await expect(check()).resolves.toStrictEqual([noted]);

      // When - moving it, and committing the move
      await runOkf({
        args: ["mv", MOVE_FROM, "docs/decisions/c.md", ...flags],
      });

      repo.commitAll("move it");

      // Then - the change is still noted
      await expect(check()).resolves.toStrictEqual([noted]);
    }
  );

  test("leaves nothing at the old path without --stub", async () => {
    // Given - a tracked record
    commitOnMain();

    // When - moving it without the flag
    await runOkf({ args: ["mv", MOVE_FROM, "docs/decisions/c.md"] });

    // Then - no file there
    expect(existsSync(path.join(repo.root, MOVE_FROM))).toBe(false);
  });
});
