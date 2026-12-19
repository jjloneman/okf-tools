import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";

import { useCli } from "#test/cli";
import { DRIVER, LINES, MERGE_SET, OPTIONAL_OFF } from "#test/init";
import { EMPTY_PACKAGE_JSON, readGitConfig } from "#test/repo";

import { AGENT_BLOCK, BLOCK_END, BLOCK_START } from "./agent-block.ts";
import { EXIT_CODES } from "./exit-codes.ts";
import { SKILL_MARKER_PREFIX, skillFilePath, SKILLS } from "./skills.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli(EMPTY_PACKAGE_JSON);

/** The block as `okf init` writes it. */
const BLOCK = `${BLOCK_START}\n${AGENT_BLOCK}\n\n${BLOCK_END}`;

/**
 * Each skill's `SKILL.md`, from the repo root, in the order init writes them.
 */
const SKILL_PATHS = SKILLS.map(({ name }) => skillFilePath(name));

/** The record skill's `SKILL.md`, which the tests change alone. */
const RECORD_PATH = skillFilePath("okf-record");

/** What `okf init` says of a current `.gitattributes` and git config. */
const MERGE_CURRENT = [
  "[okf] .gitattributes's okf lines are up to date.",
  "[okf] This clone's merge.okf.driver is up to date.",
  "[okf] This clone's merge.okf.name is up to date.",
];

/** A block an older version wrote. */
const STALE_BLOCK = `${BLOCK_START}\n- an old rule\n${BLOCK_END}`;

beforeEach(() => {
  repo.write("docs/decisions/index.md", "# Decisions\n");
});

/** Write every skill as this version would, so a test can leave them out. */
function installSkills(): void {
  for (const { name, text } of SKILLS) {
    repo.write(skillFilePath(name), text);
  }
}

/** The scratch repo's `package.json`, parsed. */
function readManifest(): unknown {
  return JSON.parse(repo.read("package.json"));
}

/** The record skill, as this version writes it. */
function readRecordSkill(): string {
  const skill = SKILLS.find(({ name }) => name === "okf-record");

  if (skill === undefined) {
    throw new Error("No okf-record skill.");
  }

  return skill.text;
}

/** Run `okf init` from the repo root, or a directory in it. */
function runInit(args: readonly string[], directory = "."): Promise<number> {
  return runOkf({
    args: ["init", ...args],
    cwd: path.join(repo.root, directory),
  });
}

/**
 * Configure `docs/decisions`, and write its `.gitattributes` lines and the
 * clone's git config as this version would.
 */
function setUpMergeDriver(): void {
  repo.write("package.json", '{ "okf": { "bundles": ["docs/decisions"] } }\n');
  repo.write(".gitattributes", LINES);
  repo.git("config", "merge.okf.name", "okf sign-off stamps");
  repo.git("config", "merge.okf.driver", DRIVER);
}

describe("okf init", () => {
  test("writes the config and creates AGENTS.md in a fresh repo", async () => {
    // Given - a repo with a bundle folder and an empty package.json

    // When - initializing it
    const code = await runInit([
      "--bundle",
      "docs/decisions",
      "--by",
      "human:jjloneman",
    ]);

    // Then - the config and the block are written, and nothing else
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);

    expect(readManifest()).toStrictEqual({
      okf: { bundles: ["docs/decisions"], verifiedBy: "human:jjloneman" },
    });

    expect(repo.read("AGENTS.md")).toBe(`${BLOCK}\n`);
    expect(existsSync(path.join(repo.root, ".github"))).toBe(false);

    expect(infos).toStrictEqual([
      "[okf] Updated package.json.",
      "[okf] Created AGENTS.md.",
      ...SKILL_PATHS.map((filePath) => `[okf] Created ${filePath}.`),
      "[okf] Created .gitattributes.",
      ...MERGE_SET,
      OPTIONAL_OFF,
    ]);

    for (const { name, text } of SKILLS) {
      expect(repo.read(skillFilePath(name))).toBe(text);
    }
    expect(repo.read(".gitattributes")).toBe(LINES);

    expect(readGitConfig({ key: "merge.okf.name", repo })).toBe(
      "okf sign-off stamps"
    );

    expect(readGitConfig({ key: "merge.okf.driver", repo })).toBe(DRIVER);
  });

  test("keeps every other key, the layout, and the file's own rules", async () => {
    // Given - a tab-indented CRLF package.json, and an AGENTS.md of its own
    repo.write(
      "package.json",
      '{\r\n\t"name": "x",\r\n\t"okf": {\r\n\t\t"exclude": ["**/README.md"]\r\n\t},\r\n\t"private": true\r\n}\r\n'
    );

    repo.write("AGENTS.md", "# Agents\n\n- a repo rule\n");

    // When - initializing it
    const code = await runInit(["--bundle", "docs/decisions"]);

    // Then - the new keys join the block in place, and the rules are kept
    expect(code).toBe(EXIT_CODES.ok);

    expect(repo.read("package.json")).toBe(
      '{\r\n\t"name": "x",\r\n\t"okf": {\r\n\t\t"exclude": ["**/README.md"],\r\n\t\t"bundles": ["docs/decisions"]\r\n\t},\r\n\t"private": true\r\n}\r\n'
    );

    expect(repo.read("AGENTS.md")).toBe(
      `# Agents\n\n- a repo rule\n\n${BLOCK}\n`
    );
  });

  test("keeps a one-line package.json on one line", async () => {
    // Given - a package.json on one line, with no final line break
    repo.write(
      "package.json",
      '{"name":"x\\u00e9","okf": {"bundles": ["docs/decisions"]},"n":1.0}'
    );

    // When - setting the actor
    const code = await runInit(["--by", "human:jjloneman"]);

    // Then - only the okf value changes, compact like the rest
    expect(code).toBe(EXIT_CODES.ok);

    expect(repo.read("package.json")).toBe(
      '{"name":"x\\u00e9","okf": {"bundles":["docs/decisions"],"verifiedBy":"human:jjloneman"},"n":1.0}'
    );
  });

  test("reads --bundle from where it's run, and stores it from the root", async () => {
    // Given - a run from inside docs
    // When - naming the bundle relative to docs
    const code = await runInit(["--bundle", "decisions"], "docs");

    // Then - stored from the repo root
    expect(code).toBe(EXIT_CODES.ok);

    expect(readManifest()).toStrictEqual({
      okf: { bundles: ["docs/decisions"] },
    });
  });

  test("changes nothing on a second run", async () => {
    // Given - a repo already initialized
    await runInit(["--bundle", "docs/decisions", "--by", "human:jjloneman"]);
    const packageJson = repo.read("package.json");
    infos.length = 0;

    // When - running it again with no flags
    const code = await runInit([]);

    // Then - both files are reported current and left as they were
    expect(code).toBe(EXIT_CODES.ok);
    expect(repo.read("package.json")).toBe(packageJson);
    expect(repo.read("AGENTS.md")).toBe(`${BLOCK}\n`);

    expect(infos).toStrictEqual([
      "[okf] package.json's okf config is up to date.",
      "[okf] AGENTS.md's okf block is up to date.",
      ...SKILL_PATHS.map((filePath) => `[okf] ${filePath} is up to date.`),
      ...MERGE_CURRENT,
      OPTIONAL_OFF,
    ]);
  });

  test("refreshes a stale block in place", async () => {
    // Given - a configured repo whose block an older version wrote
    repo.write(
      "package.json",
      JSON.stringify({
        okf: { bundles: ["docs/decisions"], verifiedBy: "human:x" },
      })
    );

    repo.write("AGENTS.md", `# A\n\n${STALE_BLOCK}\n\n# B\n`);
    installSkills();

    // When - running it
    const code = await runInit([]);

    // Then - only the text between the markers changes
    expect(code).toBe(EXIT_CODES.ok);
    expect(repo.read("AGENTS.md")).toBe(`# A\n\n${BLOCK}\n\n# B\n`);

    expect(infos).toStrictEqual([
      "[okf] package.json's okf config is up to date.",
      ...SKILL_PATHS.map((filePath) => `[okf] ${filePath} is up to date.`),
      "[okf] Updated AGENTS.md.",
      "[okf] Created .gitattributes.",
      ...MERGE_SET,
      OPTIONAL_OFF,
    ]);
  });

  test("says how to name an actor when none is set", async () => {
    // When - initializing with a bundle alone
    const code = await runInit(["--bundle", "docs/decisions"]);

    // Then - it works, and says okf verify will need --by
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos[0]).toBe(
      "[okf] `okf.verifiedBy` in package.json isn't set, so okf verify will need --by <actor>; pass --by to okf init to set it."
    );
  });

  test("writes the Copilot file under --copilot, then keeps it current", async () => {
    // Given - a repo initialized with --copilot
    await runInit(["--bundle", "docs/decisions", "--copilot"]);
    expect(repo.read(".github/copilot-instructions.md")).toBe(`${BLOCK}\n`);

    // When - the block goes stale, and init runs without the flag
    repo.write(".github/copilot-instructions.md", `${STALE_BLOCK}\n`);
    infos.length = 0;
    const code = await runInit([]);

    // Then - the file that holds a block is refreshed anyway
    expect(code).toBe(EXIT_CODES.ok);
    expect(repo.read(".github/copilot-instructions.md")).toBe(`${BLOCK}\n`);
    expect(infos).toContain("[okf] Updated .github/copilot-instructions.md.");
  });

  test("leaves a Copilot file with no block alone without --copilot", async () => {
    // Given - a Copilot file of the repo's own
    repo.write(".github/copilot-instructions.md", "# Copilot\n");

    // When - initializing without --copilot
    const code = await runInit(["--bundle", "docs/decisions"]);

    // Then - it's untouched
    expect(code).toBe(EXIT_CODES.ok);
    expect(repo.read(".github/copilot-instructions.md")).toBe("# Copilot\n");
  });

  const prefix = String.raw`^\[okf\] No bundles: pass --bundle <dir>,`;
  const setting = String.raw` or set `;
  const bundles = "`okf\\.bundles`";
  const location = String.raw` in .*package\.json\.$`;

  test.each([
    {
      args: [],
      description: "no bundles anywhere",
      error: new RegExp(
        String.raw`${prefix}${setting}${bundles}${location}`,
        "u"
      ),
    },
    {
      args: ["--bundle", "docs/missing"],
      description: "a bundle that doesn't exist",
      error: /^\[okf\] No bundle directory at .*docs\/missing\.$/u,
    },
    {
      args: ["--bundle", "docs/decisions", "--by", "jj"],
      description: "an actor a record can't hold",
      error: /^\[okf\] "jj" isn't an actor a record can hold/u,
    },
    {
      args: ["--bundle", "docs/decisions", "--by", "human:ana (Ana Lima)"],
      description: "an actor written with a name",
      error: /^\[okf\] "human:ana \(Ana Lima\)" writes a name after/u,
    },
  ])("refuses $description and writes nothing", async ({ args, error }) => {
    // When - initializing with it
    const code = await runInit(args);

    // Then - a refusal, and neither file is touched
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toStrictEqual([expect.stringMatching(error)]);
    expect(repo.read("package.json")).toBe("{}\n");
    expect(existsSync(path.join(repo.root, "AGENTS.md"))).toBe(false);
  });

  test.each([
    {
      description: "isn't valid JSON",
      error: /^\[okf\] package\.json isn't valid JSON/u,
      text: "{",
    },
    {
      description: "holds an array",
      error: /^\[okf\] package\.json must hold a JSON object\.$/u,
      text: "[]",
    },
    {
      description: "has a bad okf block",
      error: /^\[okf\] `okf` in package\.json must be an object\.$/u,
      text: '{"okf": 1}',
    },
  ])("refuses a package.json that $description", async ({ error, text }) => {
    // Given - the package.json
    repo.write("package.json", text);

    // When - initializing
    const code = await runInit(["--bundle", "docs/decisions"]);

    // Then - a refusal
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toStrictEqual([expect.stringMatching(error)]);
    expect(existsSync(path.join(repo.root, "AGENTS.md"))).toBe(false);
  });

  test("refreshes a skill an earlier version wrote", async () => {
    // Given - a configured repo, with one skill an older version wrote
    repo.write(
      "package.json",
      JSON.stringify({ okf: { bundles: ["docs/decisions"] } })
    );

    repo.write("AGENTS.md", `${BLOCK}\n`);
    installSkills();

    repo.write(
      RECORD_PATH,
      `---\nname: old\n---\r\n\r\n${SKILL_MARKER_PREFIX} -->\r\n`
    );

    // When - running it
    const code = await runInit([]);

    // Then - that skill is rewritten whole, and the others are kept
    expect(code).toBe(EXIT_CODES.ok);
    expect(repo.read(RECORD_PATH)).toBe(readRecordSkill());
    expect(infos).toContain(`[okf] Updated ${RECORD_PATH}.`);

    expect(infos).toContain(
      `[okf] ${skillFilePath("okf-review")} is up to date.`
    );
  });

  test("refuses a skill it didn't write, writing nothing", async () => {
    // Given - a repo's own skill under an okf skill's name
    repo.write(RECORD_PATH, "---\nname: okf-record\n---\n\nOurs.\n");

    // When - initializing
    const code = await runInit(["--bundle", "docs/decisions"]);

    // Then - a refusal, and nothing is written
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      `[okf] ${RECORD_PATH} wasn't written by okf init, so it's left alone; move it, then run okf init to install the skill. Nothing was written.`,
    ]);

    expect(repo.read(RECORD_PATH)).toBe(
      "---\nname: okf-record\n---\n\nOurs.\n"
    );

    expect(repo.read("package.json")).toBe("{}\n");
    expect(existsSync(path.join(repo.root, "AGENTS.md"))).toBe(false);
  });

  test("refuses a skills folder that's a file, writing nothing", async () => {
    // Given - a file where the skills folder goes
    repo.write(".claude/skills", "not a folder\n");

    // When - initializing
    const code = await runInit(["--bundle", "docs/decisions"]);

    // Then - a refusal, before anything is written
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      `[okf] .claude/skills isn't a folder, so ${skillFilePath("okf-architecture")} can't be written.`,
    ]);

    expect(existsSync(path.join(repo.root, "AGENTS.md"))).toBe(false);
  });

  test("refuses a configured actor a record can't hold", async () => {
    // Given - a config whose actor okf verify would reject
    repo.write(
      "package.json",
      JSON.stringify({ okf: { bundles: ["docs/decisions"], verifiedBy: "jj" } })
    );

    // When - initializing with no flags
    const code = await runInit([]);

    // Then - a refusal, and no AGENTS.md
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      expect.stringMatching(/^\[okf\] "jj" isn't an actor a record can hold/u),
    ]);

    expect(existsSync(path.join(repo.root, "AGENTS.md"))).toBe(false);
  });

  test("keeps a configured actor written with a name, until it moves", async () => {
    // Given - a config whose signer is in the old form
    const config = {
      okf: {
        bundles: ["docs/decisions"],
        verifiedBy: "human:ana (Ana Lima)",
      },
    };

    repo.write("package.json", JSON.stringify(config));

    // When - initializing with no flags
    const code = await runInit([]);

    // Then - it passes, the signer as it was
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);

    expect(JSON.parse(repo.read("package.json"))).toMatchObject(config);
  });

  test("refuses malformed markers and writes nothing", async () => {
    // Given - an AGENTS.md with a start marker and no end
    repo.write("AGENTS.md", `${BLOCK_START}\n`);

    // When - initializing
    const code = await runInit(["--bundle", "docs/decisions"]);

    // Then - a refusal, with package.json untouched too
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      "[okf] AGENTS.md has an okf:start marker but no okf:end; fix the markers by hand, then run okf init again. Nothing was written.",
    ]);

    expect(repo.read("package.json")).toBe("{}\n");
  });

  test("refuses an AGENTS.md that's a folder", async () => {
    // Given - a folder named AGENTS.md
    mkdirSync(path.join(repo.root, "AGENTS.md"));

    // When - initializing
    const code = await runInit(["--bundle", "docs/decisions"]);

    // Then - a refusal
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toStrictEqual(["[okf] AGENTS.md isn't a file."]);
  });

  test("refuses an instruction file linked from outside the repo", async () => {
    // Given - .github linked to a folder outside the repo
    const outside = realpathSync(mkdtempSync(path.join(tmpdir(), "okf-out-")));
    symlinkSync(outside, path.join(repo.root, ".github"));

    try {
      // When - writing the Copilot file
      const code = await runInit(["--bundle", "docs/decisions", "--copilot"]);

      // Then - a refusal, and nothing written outside
      expect(code).toBe(EXIT_CODES.failure);

      expect(errors).toStrictEqual([
        `[okf] .github/copilot-instructions.md leads through a symlink to ${outside}, outside the repo; okf writes only inside it.`,
      ]);

      expect(existsSync(path.join(outside, "copilot-instructions.md"))).toBe(
        false
      );
    } finally {
      rmSync(outside, { force: true, recursive: true });
    }
  });

  test("refuses an AGENTS.md that's a broken symlink", async () => {
    // Given - AGENTS.md linked to a file that doesn't exist
    symlinkSync(
      path.join(tmpdir(), "okf-missing", "AGENTS.md"),
      path.join(repo.root, "AGENTS.md")
    );

    // When - initializing
    const code = await runInit(["--bundle", "docs/decisions"]);

    // Then - a refusal, rather than a write through the link
    expect(code).toBe(EXIT_CODES.failure);

    const prefix = String.raw`^\[okf\] Couldn't follow AGENTS\.md,`;
    const cause = String.raw` a broken symlink or one that can't be read:`;
    const errorCode = String.raw` ENOENT`;

    expect(errors).toStrictEqual([
      expect.stringMatching(
        new RegExp(String.raw`${prefix}${cause}${errorCode}`, "u")
      ),
    ]);
  });

  test("refuses a package.json linked from outside the repo", async () => {
    // Given - package.json linked to a file outside the repo
    const outside = realpathSync(mkdtempSync(path.join(tmpdir(), "okf-out-")));
    writeFileSync(path.join(outside, "package.json"), "{}\n");
    rmSync(path.join(repo.root, "package.json"));

    symlinkSync(
      path.join(outside, "package.json"),
      path.join(repo.root, "package.json")
    );

    try {
      // When - initializing
      const code = await runInit(["--bundle", "docs/decisions"]);

      // Then - a refusal, and the outside file is untouched
      expect(code).toBe(EXIT_CODES.failure);

      expect(errors).toStrictEqual([
        `[okf] package.json leads through a symlink to ${outside}/package.json, outside the repo; okf writes only inside it.`,
      ]);

      expect(readFileSync(path.join(outside, "package.json"), "utf8")).toBe(
        "{}\n"
      );
    } finally {
      rmSync(outside, { force: true, recursive: true });
    }
  });

  test("writes through a link to a folder in the repo named with dots", async () => {
    // Given - AGENTS.md linked into a folder whose name starts with ..
    repo.write("..shared/AGENTS.md", "# Shared\n");

    symlinkSync(
      path.join(repo.root, "..shared", "AGENTS.md"),
      path.join(repo.root, "AGENTS.md")
    );

    // When - initializing
    const code = await runInit(["--bundle", "docs/decisions"]);

    // Then - the linked file gets the block
    expect(code).toBe(EXIT_CODES.ok);
    expect(repo.read("..shared/AGENTS.md")).toBe(`# Shared\n\n${BLOCK}\n`);
  });

  test("refuses --copilot when .github is a file, writing nothing", async () => {
    // Given - a file named .github
    repo.write(".github", "not a folder\n");

    // When - asking for the Copilot file
    const code = await runInit(["--bundle", "docs/decisions", "--copilot"]);

    // Then - a refusal before any write
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      "[okf] .github isn't a folder, so .github/copilot-instructions.md can't be written.",
    ]);

    expect(repo.read("package.json")).toBe("{}\n");
    expect(existsSync(path.join(repo.root, "AGENTS.md"))).toBe(false);
  });

  test("skips a Copilot file it can't read when it isn't asked for", async () => {
    // Given - a folder where the Copilot file would be
    mkdirSync(path.join(repo.root, ".github/copilot-instructions.md"), {
      recursive: true,
    });

    // When - initializing without --copilot
    const code = await runInit(["--bundle", "docs/decisions"]);

    // Then - AGENTS.md is written, and the folder is left alone
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);
    expect(repo.read("AGENTS.md")).toBe(`${BLOCK}\n`);
  });

  test("reports an AGENTS.md it can't read", async () => {
    // Given - an AGENTS.md no one may read
    repo.write("AGENTS.md", "# Agents\n");
    chmodSync(path.join(repo.root, "AGENTS.md"), 0o000);

    // When - initializing
    const code = await runInit(["--bundle", "docs/decisions"]);

    // Then - the error, and nothing written
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toStrictEqual([expect.stringMatching(/^\[okf\] EACCES/u)]);
    expect(repo.read("package.json")).toBe("{}\n");
  });

  test("says which files were written when a later write fails", async () => {
    // Given - a stale block in a read-only AGENTS.md
    repo.write("AGENTS.md", `${STALE_BLOCK}\n`);
    chmodSync(path.join(repo.root, "AGENTS.md"), 0o444);

    // When - initializing
    const code = await runInit(["--bundle", "docs/decisions"]);

    // Then - package.json was written first, and the failure says so
    expect(code).toBe(EXIT_CODES.failure);

    const prefix = String.raw`^\[okf\] Couldn't write AGENTS\.md:`;
    const failure = String.raw` .*EACCES.*`;
    const written = String.raw` Written before it: package\.json\.$`;

    expect(errors).toStrictEqual([
      expect.stringMatching(
        new RegExp(String.raw`${prefix}${failure}${written}`, "u")
      ),
    ]);
  });

  test("says nothing was written when the first write fails", async () => {
    // Given - a current config, and a stale block in a read-only AGENTS.md
    repo.write(
      "package.json",
      JSON.stringify({ okf: { bundles: ["docs/decisions"] } })
    );

    repo.write("AGENTS.md", `${STALE_BLOCK}\n`);
    chmodSync(path.join(repo.root, "AGENTS.md"), 0o444);

    // When - initializing
    const code = await runInit([]);

    // Then - the failure says nothing was written
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      expect.stringMatching(/Written before it: nothing\.$/u),
    ]);
  });

  test("refuses to run outside a repo", async () => {
    // Given - a folder in no repo
    const outside = realpathSync(mkdtempSync(path.join(tmpdir(), "okf-out-")));

    try {
      // When - initializing there
      const code = await runOkf({ args: ["init"], cwd: outside });

      // Then - git's reason
      expect(code).toBe(EXIT_CODES.failure);

      expect(errors).toStrictEqual([
        expect.stringMatching(/^\[okf\] Couldn't find the repo root/u),
      ]);
    } finally {
      rmSync(outside, { force: true, recursive: true });
    }
  });

  test("prints its usage for --help", async () => {
    // When - asking for help
    const code = await runInit(["--help"]);

    // Then - the usage, and no error
    expect(code).toBe(EXIT_CODES.ok);
    expect(infos[0]).toMatch(/^\[okf\] usage: okf init \[options\]/u);
  });

  test("prints why and its usage for a usage error", async () => {
    // When - passing an unknown flag
    const code = await runInit(["--yes"]);

    // Then - the reason, then the usage
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors[0]).toMatch(/^\[okf\] Unknown option '--yes'/u);
    expect(errors[0]).toMatch(/\[okf\] usage: okf init \[options\]/u);
  });
});

describe("okf init --check", () => {
  test("passes when every block is current", async () => {
    // Given - an initialized repo, with the Copilot file too
    await runInit(["--bundle", "docs/decisions", "--copilot"]);
    infos.length = 0;

    // When - checking
    const code = await runInit(["--check"]);

    // Then - both blocks and every skill are current
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos).toStrictEqual([
      "[okf] AGENTS.md's okf block is up to date.",
      "[okf] .github/copilot-instructions.md's okf block is up to date.",
      ...SKILL_PATHS.map((filePath) => `[okf] ${filePath} is up to date.`),
      ...MERGE_CURRENT,
    ]);
  });

  test.each([
    {
      description: "a missing AGENTS.md",
      error: "[okf] AGENTS.md doesn't exist; run okf init to write it.",
      text: undefined,
    },
    {
      description: "an AGENTS.md with no block",
      error: "[okf] AGENTS.md has no okf block; run okf init to add it.",
      text: "# Agents\n",
    },
    {
      description: "a stale block",
      error:
        "[okf] AGENTS.md has an out-of-date okf block; run okf init to refresh it.",
      text: `${STALE_BLOCK}\n`,
    },
    {
      description: "malformed markers",
      error:
        "[okf] AGENTS.md has an okf:end marker but no okf:start; fix the markers by hand.",
      text: `${BLOCK_END}\n`,
    },
  ])("fails on $description, writing nothing", async ({ error, text }) => {
    // Given - the AGENTS.md, and current skills and merge setup
    installSkills();
    setUpMergeDriver();
    if (text !== undefined) {
      repo.write("AGENTS.md", text);
    }

    // When - checking
    const code = await runInit(["--check"]);

    // Then - it fails, saying why, and the file is as it was
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toStrictEqual([error]);

    expect(
      text === undefined
        ? existsSync(path.join(repo.root, "AGENTS.md"))
        : repo.read("AGENTS.md")
    ).toBe(text ?? false);
  });

  test("fails on a missing Copilot file under --copilot", async () => {
    // Given - a current AGENTS.md, skills and merge setup, no Copilot file
    repo.write("AGENTS.md", `${BLOCK}\n`);
    installSkills();
    setUpMergeDriver();

    // When - checking with --copilot
    const code = await runInit(["--check", "--copilot"]);

    // Then - AGENTS.md passes, and the missing Copilot file fails
    expect(code).toBe(EXIT_CODES.failure);

    expect(infos).toStrictEqual([
      "[okf] AGENTS.md's okf block is up to date.",
      ...SKILL_PATHS.map((filePath) => `[okf] ${filePath} is up to date.`),
      ...MERGE_CURRENT,
    ]);

    expect(errors).toStrictEqual([
      "[okf] .github/copilot-instructions.md doesn't exist; run okf init to write it.",
    ]);
  });

  test.each([
    {
      description: "a missing skill",
      error: "doesn't exist; run okf init to write it.",
      text: undefined,
    },
    {
      description: "a skill an earlier version wrote",
      error: "is out of date; run okf init to refresh it.",
      text: `${SKILL_MARKER_PREFIX} -->\n`,
    },
    {
      description: "a skill it didn't write",
      error:
        "wasn't written by okf init, so it's left alone; move it, then run okf init to install the skill.",
      text: "# Ours\n",
    },
  ])("fails on $description, writing nothing", async ({ error, text }) => {
    // Given - a current block and merge setup, every skill but the record's
    repo.write("AGENTS.md", `${BLOCK}\n`);
    installSkills();
    setUpMergeDriver();
    const filePath = RECORD_PATH;
    rmSync(path.join(repo.root, filePath));
    if (text !== undefined) {
      repo.write(filePath, text);
    }

    // When - checking
    const code = await runInit(["--check"]);

    // Then - it fails on that skill alone, and leaves it as it was
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toStrictEqual([`[okf] ${filePath} ${error}`]);

    expect(
      text === undefined
        ? existsSync(path.join(repo.root, filePath))
        : repo.read(filePath)
    ).toBe(text ?? false);
  });

  test("refuses a target it can't read", async () => {
    // Given - a folder named AGENTS.md
    mkdirSync(path.join(repo.root, "AGENTS.md"));

    // When - checking
    const code = await runInit(["--check"]);

    // Then - a refusal
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toStrictEqual(["[okf] AGENTS.md isn't a file."]);
  });
});
