import {
  chmodSync,
  existsSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { useCli } from "#test/cli";
import { LINES, OPTIONAL_OFF } from "#test/init";
import { EMPTY_PACKAGE_JSON, readGitConfig } from "#test/repo";
import { CHECK_PATH, FAKE_STAMP, SIGN_OFF_PATH } from "#test/workflows";

import { EXIT_CODES } from "./exit-codes.ts";
import { INIT_PARTS } from "./init-parts.ts";
import { skillFilePath, SKILLS } from "./skills.ts";

vi.mock(import("./release-stamp.ts"), async (importOriginal) => {
  const { FAKE_STAMP: stamp } = await import("#test/workflows");

  return {
    ...(await importOriginal()),
    readReleaseStamp: () => ({ isOk: true, value: stamp }),
  };
});

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli(EMPTY_PACKAGE_JSON);

/** The flags that skip every part. */
const SKIP_ALL = INIT_PARTS.flatMap(({ name }) => ["--skip", name]);

/** What a run that skips every part says. */
const SKIPPED_ALL =
  "[okf] Skipped, as `okf.skip` in package.json says: agent-block (AGENTS.md), merge-driver (.gitattributes and git config), skills (.claude/skills).";

/** How an install's run on a config it can't read ends its error. */
const LEFT_ALONE =
  "Left this clone's git config alone; fix the okf config, then run okf init --git-config-only.";

/** Each part, with a file only it writes. */
const PART_FILES = [
  {
    description: "leaves the agent block out",
    filePath: "AGENTS.md",
    part: "agent-block",
  },
  {
    description: "leaves the merge driver out",
    filePath: ".gitattributes",
    part: "merge-driver",
  },
  {
    description: "leaves the skills out",
    filePath: skillFilePath("okf-record"),
    part: "skills",
  },
] as const;

beforeEach(() => {
  repo.write("docs/decisions/index.md", "# Decisions\n");
});

/** Whether a file is in the scratch repo. */
function isWritten(filePath: string): boolean {
  return existsSync(path.join(repo.root, filePath));
}

/** The scratch repo's `okf.skip`, as its `package.json` holds it. */
function readSkip(): unknown {
  const manifest = JSON.parse(repo.read("package.json")) as {
    /** The `okf` block. @example `{ skip: ["skills"] }` */
    okf?: {
      /** The parts left out. @example ["skills"] */
      skip?: unknown;
    };
  };

  return manifest.okf?.skip;
}

/** Run `okf init` with the bundle named, from the repo root. */
function runFirst(args: readonly string[]): Promise<number> {
  return runInit(["--bundle", "docs/decisions", ...args]);
}

/** Run `okf init` from the repo root. */
function runInit(args: readonly string[]): Promise<number> {
  return runOkf({ args: ["init", ...args] });
}

describe("okf init --skip", () => {
  test("covers every part in the table", () => {
    // When/Then - a file to look for, for each
    expect(PART_FILES.map(({ part }) => part)).toStrictEqual(
      INIT_PARTS.map(({ name }) => name)
    );
  });

  test.each(PART_FILES)(
    "$description, keeps it out, and passes --check",
    async ({ part }) => {
      // Given - a fresh repo set up without the part
      const first = await runFirst(["--skip", part]);

      // When - checking it, then refreshing it with no flag
      const check = await runInit(["--check"]);
      const again = await runInit([]);

      // Then - every run works, and only the part is missing
      expect([first, check, again]).toStrictEqual([0, 0, 0]);
      expect(errors).toStrictEqual([]);
      expect(readSkip()).toStrictEqual([part]);

      for (const other of PART_FILES) {
        expect(isWritten(other.filePath)).toBe(other.part !== part);
      }

      expect(readGitConfig({ key: "merge.okf.name", repo })).toBe(
        part === "merge-driver" ? undefined : "okf sign-off stamps"
      );
    }
  );

  test("writes only the config when every part is skipped", async () => {
    // When - setting a fresh repo up with nothing but the config
    const code = await runFirst(SKIP_ALL);

    // Then - one line names the parts, and only package.json is written
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos).toStrictEqual([
      expect.stringMatching(/`okf\.verifiedBy` in package\.json isn't set/u),
      "[okf] Updated package.json.",
      SKIPPED_ALL,
      OPTIONAL_OFF,
    ]);

    expect(repo.git("status", "--porcelain").trim().split("\n")).toHaveLength(
      2
    );
  });

  test("brings back a part the flag no longer names", async () => {
    // Given - a repo that skips every part
    await runFirst(SKIP_ALL);

    // When - skipping the skills alone
    const code = await runInit(["--skip", "skills"]);

    // Then - the list is replaced, and the other parts are written
    expect(code).toBe(EXIT_CODES.ok);
    expect(readSkip()).toStrictEqual(["skills"]);
    expect(isWritten("AGENTS.md")).toBe(true);
    expect(isWritten(".gitattributes")).toBe(true);
  });

  test("refuses a part it doesn't know, writing nothing", async () => {
    // When - skipping a part by a name that isn't one
    const code = await runFirst(["--skip", "bogus"]);

    // Then - the valid names, and nothing written
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors[0]).toContain("agent-block, merge-driver, skills");
    expect(repo.read("package.json")).toBe("{}\n");
    expect(isWritten("AGENTS.md")).toBe(false);
  });

  test.each([
    { args: ["--check"], description: "checking" },
    {
      args: ["--git-config-only", "--check"],
      description: "checking the git config",
    },
    { args: [], description: "refreshing" },
  ])(
    "refuses an okf.skip that names an unknown part, when $description",
    async ({ args }) => {
      // Given - a part no release knows, and a bundle
      const text =
        '{ "okf": { "bundles": ["docs/decisions"], "skip": ["bogus"] } }\n';
      repo.write("package.json", text);

      // When - running it
      const code = await runInit(args);

      // Then - the valid names, and nothing written
      expect(code).toBe(EXIT_CODES.failure);

      expect(errors).toStrictEqual([
        expect.stringContaining("agent-block, merge-driver, skills"),
      ]);

      expect(repo.read("package.json")).toBe(text);
      expect(isWritten("AGENTS.md")).toBe(false);
      expect(readGitConfig({ key: "merge.okf.name", repo })).toBeUndefined();
    }
  );

  test.each([
    {
      description: "an okf.skip that names an unknown part",
      files: {
        "package.json":
          '{ "okf": { "bundles": ["docs/decisions"], "skip": ["bogus"] } }\n',
      },
      reason: "agent-block, merge-driver, skills",
    },
    {
      description: "settings in both files",
      files: {
        "okf.config.json": '{ "bundles": ["docs/decisions"] }\n',
        "package.json": '{ "okf": { "bundles": ["docs/decisions"] } }\n',
      },
      reason: "Both okf.config.json and the `okf` key of package.json",
    },
  ])(
    "says why but passes an install on $description, leaving the git config alone",
    async ({ files, reason }) => {
      // Given - a config the install can't read
      for (const [filePath, text] of Object.entries(files)) {
        repo.write(filePath, text);
      }

      // When - running it as an install does
      const code = await runInit(["--git-config-only"]);

      // Then - why, and how to retry, but a pass, with nothing set
      expect(code).toBe(EXIT_CODES.ok);

      expect(errors).toStrictEqual([expect.stringContaining(reason)]);

      expect(errors[0]?.endsWith(LEFT_ALONE)).toBe(true);

      expect(readGitConfig({ key: "merge.okf.name", repo })).toBeUndefined();
    }
  );

  test.each([
    { args: ["--check", "--no-git-config"], description: "checking" },
    { args: [], description: "refreshing" },
    { args: SKIP_ALL, description: "skipping every part" },
  ])(
    "still refuses another key it can't read, when $description",
    async ({ args }) => {
      // Given - a style no release knows, beside a good okf.skip
      const text =
        '{ "okf": { "bundles": ["docs/decisions"], "skip": ["skills"], "style": 1 } }\n';
      repo.write("package.json", text);
      repo.write("AGENTS.md", "# Agents\n");

      // When - running it
      const code = await runInit(args);

      // Then - the key's own refusal, and nothing written
      expect(code).toBe(EXIT_CODES.failure);
      expect(errors).toContainEqual(expect.stringContaining("`okf.style`"));
      expect(repo.read("package.json")).toBe(text);
      expect(repo.read("AGENTS.md")).toBe("# Agents\n");
    }
  );

  test("doesn't say it skipped the parts of a run it refuses", async () => {
    // When - skipping a part with no bundle to set up
    const code = await runInit(["--skip", "skills"]);

    // Then - only the refusal, since the list isn't saved
    expect(code).toBe(EXIT_CODES.failure);
    expect(infos).toStrictEqual([]);
    expect(readSkip()).toBeUndefined();
  });

  test("doesn't say it skipped the parts when it can't save them", async () => {
    // Given - a package.json nothing can write
    chmodSync(path.join(repo.root, "package.json"), 0o444);

    // When - skipping a part
    const code = await runFirst(["--skip", "skills"]);

    // Then - only the failure, since the list isn't saved
    expect(code).toBe(EXIT_CODES.failure);
    expect(infos).not.toContainEqual(expect.stringContaining("Skipped"));
    expect(readSkip()).toBeUndefined();
  });

  test("says what it skipped when it saves the list, then fails", async () => {
    // Given - an AGENTS.md nothing can write
    repo.write("AGENTS.md", "# Agents\n");
    chmodSync(path.join(repo.root, "AGENTS.md"), 0o444);

    // When - skipping another part
    const code = await runFirst(["--skip", "skills"]);

    // Then - the list is saved, and the run says so
    expect(code).toBe(EXIT_CODES.failure);
    expect(infos).toContainEqual(expect.stringContaining("Skipped"));
    expect(readSkip()).toStrictEqual(["skills"]);
  });

  test("refuses to save the parts in a package.json outside the repo", async () => {
    // Given - package.json linked to a file outside the repo
    const outside = realpathSync(mkdtempSync(path.join(tmpdir(), "okf-out-")));
    const target = path.join(outside, "package.json");
    writeFileSync(target, "{}\n");
    rmSync(path.join(repo.root, "package.json"));
    symlinkSync(target, path.join(repo.root, "package.json"));

    try {
      // When - skipping every part
      const code = await runFirst(SKIP_ALL);

      // Then - a refusal, and the outside file is untouched
      expect(code).toBe(EXIT_CODES.failure);
      expect(errors).toStrictEqual([expect.stringContaining("outside the")]);
      expect(repo.read("package.json")).toBe("{}\n");
    } finally {
      rmSync(outside, { recursive: true });
    }
  });

  test("names each copy of a skipped part still there, and passes", async () => {
    // Given - a repo set up whole, with one skill that's someone else's
    await runFirst([]);
    repo.write(skillFilePath("okf-review"), "---\nname: okf-review\n---\n");
    const before = repo.read("AGENTS.md");
    infos.length = 0;

    // When - skipping every part, then checking
    const code = await runInit(SKIP_ALL);
    const written = [...infos];
    infos.length = 0;
    const check = await runInit(["--check"]);

    // Then - each file okf init wrote is named and kept, the other isn't
    const left = [
      "[okf] AGENTS.md still holds the okf block, which okf init no longer refreshes; delete the okf block, or take agent-block out of `okf.skip` in package.json.",
      "[okf] .gitattributes still holds the okf lines, which okf init no longer refreshes; delete the okf lines, or take merge-driver out of `okf.skip` in package.json.",
      ...["okf-architecture", "okf-record"].map(
        (name) =>
          `[okf] ${skillFilePath(name)} still holds the okf skill, which okf init no longer refreshes; delete the okf skill, or take skills out of \`okf.skip\` in package.json.`
      ),
    ];

    expect([code, check]).toStrictEqual([EXIT_CODES.ok, EXIT_CODES.ok]);
    expect(written).toStrictEqual(expect.arrayContaining(left));
    expect(infos).toStrictEqual([SKIPPED_ALL, ...left]);
    expect(errors).toStrictEqual([]);
    expect(repo.read("AGENTS.md")).toBe(before);
    expect(repo.read(".gitattributes")).toBe(LINES);
  });

  test("leaves alone files of a skipped part that it can't read", async () => {
    // Given - .claude linked from outside the repo, and a locked AGENTS.md
    const outside = realpathSync(mkdtempSync(path.join(tmpdir(), "okf-out-")));
    symlinkSync(outside, path.join(repo.root, ".claude"));
    repo.write("AGENTS.md", "# Agents\n");
    chmodSync(path.join(repo.root, "AGENTS.md"), 0o000);

    try {
      // When - skipping both
      const code = await runFirst([
        "--skip",
        "agent-block",
        "--skip",
        "skills",
      ]);

      // Then - neither stops the run
      expect(code).toBe(EXIT_CODES.ok);
      expect(errors).toStrictEqual([]);
    } finally {
      rmSync(outside, { recursive: true });
    }
  });

  test("still writes and refreshes the Copilot file with agent-block skipped", async () => {
    // Given - the Copilot file asked for by name
    await runFirst(["--skip", "agent-block", "--copilot"]);
    const copilotPath = ".github/copilot-instructions.md";
    const block = repo.read(copilotPath);

    // When - its block goes stale, and it's checked, then refreshed
    repo.write(copilotPath, block.replace("## OKF", "## Old OKF"));
    const check = await runInit(["--check"]);
    const code = await runInit([]);

    // Then - the check fails, the refresh restores it, and AGENTS.md is absent
    expect([check, code]).toStrictEqual([EXIT_CODES.failure, EXIT_CODES.ok]);
    expect(repo.read(copilotPath)).toBe(block);
    expect(isWritten("AGENTS.md")).toBe(false);
  });
});

describe("okf init --git-config-only with merge-driver skipped", () => {
  test.each([
    { args: [], description: "setting it" },
    { args: ["--check"], description: "checking it" },
  ])("does nothing, and says so, when $description", async ({ args }) => {
    // Given - a repo that skips the merge driver
    repo.write("package.json", '{ "okf": { "skip": ["merge-driver"] } }\n');

    // When - running only the git config's half
    const code = await runInit(["--git-config-only", ...args]);

    // Then - one line, and no git config
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);

    expect(infos).toStrictEqual([
      "[okf] Left this clone's git config alone, since `okf.skip` in package.json names merge-driver.",
    ]);

    expect(readGitConfig({ key: "merge.okf.driver", repo })).toBeUndefined();
  });

  test.each([
    {
      description: "a key this version can't read",
      text: '{ "okf": { "skip": ["skills"], "style": 1 } }\n',
    },
    { description: "no package.json", text: undefined },
  ])("still sets it with $description", async ({ text }) => {
    // Given - the manifest
    if (text === undefined) {
      rmSync(path.join(repo.root, "package.json"));
    } else {
      repo.write("package.json", text);
    }

    // When - setting only the git config
    const code = await runInit(["--git-config-only"]);

    // Then - it's set
    expect(code).toBe(EXIT_CODES.ok);

    expect(readGitConfig({ key: "merge.okf.name", repo })).toBe(
      "okf sign-off stamps"
    );
  });

  test("still sets it when package.json is linked from outside the repo", async () => {
    // Given - a manifest that okf init wouldn't write through
    const outside = realpathSync(mkdtempSync(path.join(tmpdir(), "okf-out-")));
    const target = path.join(outside, "package.json");
    writeFileSync(target, "{}\n");
    rmSync(path.join(repo.root, "package.json"));
    symlinkSync(target, path.join(repo.root, "package.json"));

    try {
      // When - setting only the git config
      const code = await runInit(["--git-config-only"]);

      // Then - it's set
      expect(code).toBe(EXIT_CODES.ok);
      expect(errors).toStrictEqual([]);
    } finally {
      rmSync(outside, { recursive: true });
    }
  });
});

describe("okf init with every part skipped and both callers", () => {
  test("checks only the callers, failing a stale pin", async () => {
    // Given - the callers alone
    const first = await runFirst([
      ...SKIP_ALL,
      "--sign-off-environment",
      "okf-sign-off",
    ]);

    // When - checking them current, then with the check caller's pin moved
    const current = await runInit(["--check"]);

    repo.write(
      CHECK_PATH,
      repo.read(CHECK_PATH).replace(FAKE_STAMP.commit, "f".repeat(40))
    );

    const stale = await runInit(["--check"]);

    // Then - only the stale pin fails
    expect([first, current, stale]).toStrictEqual([
      EXIT_CODES.ok,
      EXIT_CODES.ok,
      EXIT_CODES.failure,
    ]);

    expect(errors).toStrictEqual([
      expect.stringContaining(`${CHECK_PATH} isn't pinned`),
    ]);

    expect(isWritten(SIGN_OFF_PATH)).toBe(true);

    expect(SKILLS.some(({ name }) => isWritten(skillFilePath(name)))).toBe(
      false
    );
  });
});
