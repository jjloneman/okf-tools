/*
 * `T006` after each okf command that edits a signed-off record: what okf-tools
 * writes itself never reads as an unstamped change.
 *
 * - Each record has two signers, since a command that signs off for one
 *   leaves the other's sign-off from the base branch still counting.
 */

import { appendFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { useCli } from "#test/cli";
import { commentRoutes, ONLY_A, useSignOff } from "#test/sign-off";

import { readCheckedFile } from "./check-file.ts";
import { toGitBlobId } from "./github-contents.ts";
import { readPath } from "./json.ts";
import { checkUnstampedChange } from "./unstamped-change.ts";

/** A bundle whose formatter fixes everything it can. */
const CONFIG = JSON.stringify({
  okf: {
    bundles: ["kb"],
    rules: { extends: "recommended" },
    verifiedBy: "human:a",
  },
});

/** The current test's scratch repo, the lines each run prints, and `okf`. */
const { infos, repo, runOkf } = useCli(CONFIG);

/** The fake GitHub `okf sign-off` runs against. */
const SIGN_OFF = useSignOff();

/** The module each record cites. */
const MODULE = "export function a(): number {\n  return 1;\n}\n";

/** One command, run on a branch. */
type Row = {
  /** The command and its flags. @example `["index"]` */
  args: readonly string[];

  /** What it does to the records. @example "okf index" */
  description: string;

  /** What the branch changes before it. @example `() => moveModule()` */
  prepare?: () => void;

  /** The record to check, `kb/a.md` when unset. @example "kb/sub/a.md" */
  target?: string;

  /** The version the bundle declares, 0.3 when unset. @example "0.2" */
  version?: string;
};

/** Rename the module the records cite. */
function moveModule(): void {
  repo.write("src/lib/a.ts", MODULE);
  repo.git("rm", "--quiet", "src/a.ts");
  repo.commitAll("move the module");
}

/** Run the check, and list each `T006` as `path: message`. */
async function readHits(): Promise<string[]> {
  infos.length = 0;
  await runOkf({ args: ["check", "--format", "json"] });

  const { findings } = JSON.parse(infos.join("\n")) as {
    /** The findings. @example `[{ code: "T006", … }]` */
    findings: readonly {
      /** The rule's code. @example "T006" */
      code: string;

      /** What it says. @example "the body changed …" */
      message: string;

      /** The file it's on. @example "kb/a.md" */
      path: string;
    }[];
  };

  return findings
    .filter(({ code }) => code === "T006")
    .map(({ message, path: filePath }) => `${filePath}: ${message}`);
}

/** Build a record signed off by a person and by a process. */
function signed(params: {
  /** Its body, after its heading. @example "Text." */
  body?: string;

  /** More frontmatter lines. @example `["superseded_by: b.md"]` */
  more?: readonly string[];

  /** Its title. @example "A" */
  title: string;
}): string {
  const { body = "Text.", more = [], title } = params;

  return [
    "---",
    "type: Decision",
    `title: ${title}`,
    `description: "About ${title}."`,
    "tags: [z, b]",
    ...more,
    "status: stable",
    "generated: { by: claude-code/1, at: 2026-01-01T00:00:00Z }",
    "verified:",
    "  - { by: human:a, at: 2026-01-02T00:00:00Z }",
    "  - { by: process:nightly, at: 2026-01-03T00:00:00Z }",
    `---\n\n# ${title}\n\n${body}\n`,
  ].join("\n");
}

/** Start a branch on a bundle of two signed-off records that cite others. */
function startBranch(version: string): void {
  // v0.3 reads a bare path from its own folder, and v0.2 from the root too.
  const bare = version === "0.2" ? "b.md" : "../b.md";
  const sources = [
    "sources:",
    "  - { id: z, resource: https://example.com/z }",
    '  - { id: s, resource: ../src/a.ts, title: "src/a.ts, counting" }',
  ];

  repo.write("src/a.ts", MODULE);

  repo.write(
    "kb/index.md",
    `---\nokf_version: "${version}"\n---\n\n# KB\n\nTags: b, z\n\n- [A](a.md) - Old.\n- [B](b.md) - Old.\n`
  );

  repo.write(
    "kb/a.md",
    signed({
      body: "See [B](b.md).[^s]\n\n[^s]: src/a.ts, counting",
      more: sources,
      title: "A",
    })
  );

  repo.write(
    "kb/b.md",
    signed({
      body: "See [A](a.md).",
      more: [
        "superseded_by: a.md",
        "sources:",
        "  - { id: a, resource: ./a.md, title: A }",
      ],
      title: "B",
    })
  );

  repo.write(
    "kb/old/c.md",
    signed({
      body: "See the other.",
      more: [`superseded_by: ${bare}`],
      title: "C",
    })
  );

  repo.write("kb/sub/d.md", signed({ title: "D" }));
  repo.commitAll("add the records");
  repo.git("switch", "--quiet", "--create", "branch");
}

describe("T006 after an okf command", () => {
  test("fails a description changed by hand, so a pass below means something", async () => {
    // Given - a signed-off record
    startBranch("0.3");

    // When - its description is edited, with no re-stamp
    repo.write("kb/a.md", repo.read("kb/a.md").replace("About A", "On A"));

    // Then - each signer's sign-off is said not to cover it
    expect(await readHits()).toStrictEqual([
      expect.stringContaining("human:a's sign-off"),
      expect.stringContaining("process:nightly's sign-off"),
    ]);
  });

  test.each<Row>([
    { args: ["format"], description: "okf format" },
    {
      args: ["format"],
      description: "okf format after a rename",
      prepare: moveModule,
    },
    { args: ["index"], description: "okf index" },
    {
      args: ["mv", "kb/a.md", "kb/sub/a.md"],
      description: "okf mv",
      target: "kb/sub/a.md",
    },
    {
      args: ["mv", "kb/a.md", "kb/sub/a.md", "--stub"],
      description: "okf mv --stub",
      target: "kb/sub/a.md",
    },
    {
      args: [
        "deprecate",
        "kb/a.md",
        "--by",
        "claude-code/2",
        "--superseded-by",
        "kb/b.md",
      ],
      description: "okf deprecate",
    },
    {
      args: ["touch", "kb/a.md", "--draft", "--by", "claude-code/2"],
      description: "okf touch, over a changed description",
      prepare: () => {
        repo.write("kb/a.md", repo.read("kb/a.md").replace("About A", "On A"));
      },
    },
    {
      args: ["verify", "--yes", "kb/a.md", "--by", "human:c"],
      description: "okf verify by another signer",
    },
    {
      args: [
        "verify",
        "--yes",
        "kb/a.md",
        "--by",
        "human:c",
        "--stale-in",
        "P90D",
      ],
      description: "okf verify --stale-in",
    },
    {
      args: ["verify", "--yes", "--revoke", "kb/a.md"],
      description: "okf verify --revoke",
    },
    {
      args: ["migrate", "--write"],
      description: "okf migrate from v0.2",
      target: "kb/old/c.md",
      version: "0.2",
    },
  ])("passes $description", async (row) => {
    // Given - the records signed off on the base branch
    const { args, prepare, target = "kb/a.md", version = "0.3" } = row;

    startBranch(version);
    const before = repo.read(version === "0.2" ? target : "kb/a.md");

    prepare?.();

    // When - the command runs, then its work is committed
    const code = await runOkf({ args: [...args] });

    expect(code).toBe(0);
    const uncommitted = await readHits();

    repo.git("add", "--all");
    repo.git("commit", "--quiet", "--allow-empty", "--message", "run it");

    // Then - no record reads as changed under its sign-offs, though the
    // command edited one, apart from okf index, which edits none
    expect(uncommitted).toStrictEqual([]);
    expect(await readHits()).toStrictEqual([]);
    expect(repo.read(target) === before).toBe(args[0] === "index");
  });

  test("passes the merge driver when only the stamps conflict", async () => {
    // Given - okf's merge driver, and a record re-stamped on both sides
    startBranch("0.3");
    const bin = path.join(import.meta.dirname, "okf-bin.ts");
    const stamp = "claude-code/1, at: 2026-01-01";
    const text = repo.read("kb/a.md");

    repo.git(
      "config",
      "merge.okf.driver",
      `node ${bin} merge-driver --marker-size=%L --base-label=%S --ours-label=%X --theirs-label=%Y -- %O %A %B %P`
    );

    appendFileSync(
      path.join(repo.root, ".git/info/attributes"),
      "kb/*.md merge=okf\n"
    );

    repo.write("kb/a.md", text.replace(stamp, "claude-code/2, at: 2026-02-01"));
    repo.commitAll("re-stamp ours");
    repo.git("switch", "--quiet", "main");
    repo.write("kb/a.md", text.replace(stamp, "claude-code/3, at: 2026-02-02"));
    repo.commitAll("re-stamp theirs");
    repo.git("switch", "--quiet", "branch");

    // When - main is merged in
    repo.git("merge", "--quiet", "--no-edit", "main");

    // Then - the merged record passes
    expect(await readHits()).toStrictEqual([]);
  });

  test("passes okf sign-off, which keeps another signer's sign-off", async () => {
    // Given - a draft a process signed off, on a pull request
    const draft = signed({ title: "A" })
      .replace("status: stable", "status: draft")
      .replace("  - { by: human:a, at: 2026-01-02T00:00:00Z }\n", "");

    // When - a person signs it off there
    await SIGN_OFF.run({
      event: ONLY_A,
      files: { "kb/a.md": draft },
      routes: commentRoutes({
        lines: [{ blob: toGitBlobId(Buffer.from(draft)), path: "kb/a.md" }],
      }),
    });

    // Then - the text it commits passes over the one it read
    const additions = readPath({
      keys: ["fileChanges", "additions"],
      value: SIGN_OFF.commits[0],
    });
    const [text = ""] = (Array.isArray(additions) ? additions : []).map(
      (addition) =>
        Buffer.from(
          String(readPath({ keys: ["contents"], value: addition })),
          "base64"
        ).toString("utf8")
    );

    expect(text).toContain("human:jj");
    expect(text).toContain("process:nightly");

    expect(
      checkUnstampedChange(
        readCheckedFile({
          baseText: draft,
          bundleDir: "kb",
          doesExist: () => true,
          filePath: "kb/a.md",
          text,
        })
      )
    ).toStrictEqual([]);
  });
});
