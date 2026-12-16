import {
  chmodSync,
  existsSync,
  mkdirSync,
  realpathSync,
  rmSync,
} from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";

import { useCli } from "#test/cli";
import { DRIVER, LINES, MERGE_SET, OPTIONAL_OFF } from "#test/init";
import {
  draftRecord,
  EMPTY_PACKAGE_JSON,
  OKF_BIN,
  readGitConfig,
  verifiedRecord,
} from "#test/repo";

import { EXIT_CODES } from "./exit-codes.ts";
import { checkGitattributes } from "./init-merge.ts";
import { runInit as runInitWith } from "./init.ts";
import { MERGE_DRIVER_ARGUMENTS, OKF_BIN_PATH } from "./merge-config.ts";
import { createOutput } from "./output.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli(EMPTY_PACKAGE_JSON);

/** The comment that opens the okf lines in `.gitattributes`. */
const INTRO =
  "# Written by `okf init` from @jjloneman/okf-tools, so git merges the records with `okf merge-driver`. Run it again to refresh these lines.";

/** What `okf init` says of the clone's current git config. */
const SETTINGS_CURRENT = [
  "[okf] This clone's merge.okf.driver is up to date.",
  "[okf] This clone's merge.okf.name is up to date.",
];

beforeEach(() => {
  repo.write("docs/decisions/index.md", "# Decisions\n");
});

/** Run `okf init` from the repo root. */
function runInit(args: readonly string[]): Promise<number> {
  return runOkf({
    args: ["init", ...args],
  });
}

/** Name `docs/decisions` as the bundle, in `package.json`. */
function setBundles(bundles: readonly string[] = ["docs/decisions"]): void {
  repo.write("package.json", `${JSON.stringify({ okf: { bundles } })}\n`);
}

/** Set the clone's git config as this version would. */
function setConfig(): void {
  repo.git("config", "merge.okf.name", "okf sign-off stamps");
  repo.git("config", "merge.okf.driver", DRIVER);
}

/** The driver `okf init` sets for the command that runs okf. */
function toDriver(command: string): string {
  return `if ${command} --version >/dev/null 2>&1; then ${command} ${MERGE_DRIVER_ARGUMENTS}; else git merge-file --marker-size=%L -L %X -L %S -L %Y %A %O %B; fi`;
}

describe("okf init's merge driver", () => {
  test("keeps the repo's own lines, refreshing the okf lines in place", async () => {
    // Given - a .gitattributes with stale okf lines between its own
    repo.write(
      ".gitattributes",
      "*.png binary\n# okf:start\ndocs/*.md merge=okf\n# okf:end\n*.sh text\n"
    );

    // When - initializing
    const code = await runInit(["--bundle", "docs/decisions"]);

    // Then - only the lines between the markers change
    expect(code).toBe(EXIT_CODES.ok);

    expect(repo.read(".gitattributes")).toBe(
      `*.png binary\n${LINES}*.sh text\n`
    );

    expect(infos).toContain("[okf] Updated .gitattributes.");
  });

  test("names each bundle once, sorted, quoting a path with a space", async () => {
    // Given - two bundles, one with a space in its path
    repo.write("my docs/index.md", "# Docs\n");
    repo.write(".gitattributes", "*.png binary");

    // When - initializing with both, the second named twice
    const code = await runInit([
      "--bundle",
      "my docs",
      "--bundle",
      "docs/decisions",
      "--bundle",
      "my docs/",
    ]);

    // Then - a blank line, then one line each, git's quoting where needed
    expect(code).toBe(EXIT_CODES.ok);

    expect(repo.read(".gitattributes")).toBe(
      [
        "*.png binary",
        "",
        "# okf:start",
        INTRO,
        "docs/decisions/**/*.md merge=okf",
        '"my docs/**/*.md" merge=okf',
        "# okf:end",
        "",
      ].join("\n")
    );

    expect(repo.git("check-attr", "merge", "--", "my docs/a/b.md").trim()).toBe(
      "my docs/a/b.md: merge: okf"
    );
  });

  test("names every Markdown file for a bundle at the root", async () => {
    // When - initializing with the repo root as the bundle
    const code = await runInit(["--bundle", "."]);

    // Then - one pattern for every Markdown file
    expect(code).toBe(EXIT_CODES.ok);
    expect(repo.read(".gitattributes")).toContain("\n*.md merge=okf\n");
  });

  test("keeps a line outside the okf lines that already names okf", async () => {
    // Given - the line the README once said to add by hand
    repo.write(".gitattributes", "docs/decisions/*.md merge=okf\n");

    // When - initializing
    const code = await runInit(["--bundle", "docs/decisions"]);

    // Then - the line stays, and the okf lines follow it
    expect(code).toBe(EXIT_CODES.ok);

    expect(repo.read(".gitattributes")).toBe(
      `docs/decisions/*.md merge=okf\n\n${LINES}`
    );
  });

  test.each([
    {
      description: "another driver for the same records",
      line: "docs/decisions/*.md merge=union",
      pattern: "docs/decisions/*.md",
    },
    {
      description: "merge unset for the quoted pattern",
      line: '  "docs/decisions/**/*.md"  -merge',
      pattern: "docs/decisions/**/*.md",
    },
    {
      description: "merge set from the root",
      line: "/docs/decisions/*.md text merge",
      pattern: "/docs/decisions/*.md",
    },
  ])("refuses $description, writing nothing", async ({ line, pattern }) => {
    // Given - the line, after a comment and a blank line
    repo.write(".gitattributes", `# ours\n\n${line}\n`);

    // When - initializing
    const code = await runInit(["--bundle", "docs/decisions"]);

    // Then - a refusal naming the line, and nothing written
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      `[okf] .gitattributes sets merge for ${pattern} on line 3, outside the okf lines; take that line out, so git merges the records with okf merge-driver, then run okf init again. Nothing was written.`,
    ]);

    expect(existsSync(path.join(repo.root, "AGENTS.md"))).toBe(false);
    expect(readGitConfig({ key: "merge.okf.driver", repo })).toBeUndefined();
  });

  test("ignores merge lines for other patterns and inside the okf lines", async () => {
    // Given - another pattern's driver, and an escaped quote in a pattern
    repo.write(
      ".gitattributes",
      '"docs/a\\"b.md" merge=union\n"docs/unclosed merge=union\n*.lock merge=binary\n'
    );

    // When - initializing twice
    await runInit(["--bundle", "docs/decisions"]);
    const code = await runInit([]);

    // Then - both runs pass, the second finding the lines current
    expect(code).toBe(EXIT_CODES.ok);
    expect(infos).toContain("[okf] .gitattributes's okf lines are up to date.");
  });

  test.each([
    {
      bundle: "docs/[x]",
      description: "a wildcard",
      line: String.raw`"docs/\\[x]/**/*.md" merge=okf`,
    },
    {
      bundle: "!docs",
      description: "a leading !",
      line: String.raw`"\\!docs/**/*.md" merge=okf`,
    },
    {
      bundle: 'a"b\tc',
      description: "a quote and a tab",
      line: String.raw`"a\"b\tc/**/*.md" merge=okf`,
    },
    {
      bundle: "a\u0001b",
      description: "a control character",
      line: String.raw`"a\001b/**/*.md" merge=okf`,
    },
    {
      bundle: "#notes",
      description: "a leading #",
      line: '"#notes/**/*.md" merge=okf',
    },
  ])(
    "escapes a bundle whose path holds $description, as git reads it",
    async ({ bundle, line }) => {
      // Given - the bundle folder
      repo.write(`${bundle}/index.md`, "# Odd\n");

      // When - initializing with it
      const code = await runInit(["--bundle", bundle]);

      // Then - the line names its records, and only them
      expect(code).toBe(EXIT_CODES.ok);
      expect(repo.read(".gitattributes")).toContain(`\n${line}\n`);

      expect(
        repo.git("check-attr", "-z", "merge", "--", `${bundle}/a.md`)
      ).toBe(`${bundle}/a.md\0merge\0okf\0`);
    }
  );

  test("refuses malformed markers, writing nothing", async () => {
    // Given - an end marker alone
    repo.write(".gitattributes", "# okf:end\n");

    // When - initializing
    const code = await runInit(["--bundle", "docs/decisions"]);

    // Then - a refusal naming the markers
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      "[okf] .gitattributes has an okf:end marker but no okf:start; fix the markers by hand, then run okf init again. Nothing was written.",
    ]);
  });

  test("refuses a .gitattributes that isn't a file", async () => {
    // Given - a folder in its place
    mkdirSync(path.join(repo.root, ".gitattributes"));

    // When - initializing
    const code = await runInit(["--bundle", "docs/decisions"]);

    // Then - a refusal
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      "[okf] .gitattributes isn't a file. Nothing was written.",
    ]);
  });

  test("replaces an out-of-date driver, keeping a current name", async () => {
    // Given - the name set, and the driver the README once named
    repo.git("config", "merge.okf.name", "okf sign-off stamps");
    repo.git("config", "merge.okf.driver", "pnpm exec okf merge-driver %A");

    // When - initializing
    const code = await runInit(["--bundle", "docs/decisions"]);

    // Then - only the driver is set
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos.slice(-3)).toStrictEqual([
      "[okf] Set merge.okf.driver in this clone's git config.",
      "[okf] This clone's merge.okf.name is up to date.",
      OPTIONAL_OFF,
    ]);

    expect(readGitConfig({ key: "merge.okf.driver", repo })).toBe(DRIVER);
  });

  test("leaves the git config alone under --no-git-config", async () => {
    // When - initializing without the git config
    const code = await runInit([
      "--bundle",
      "docs/decisions",
      "--no-git-config",
    ]);

    // Then - the lines are written, and the git config isn't
    expect(code).toBe(EXIT_CODES.ok);
    expect(repo.read(".gitattributes")).toBe(LINES);
    expect(readGitConfig({ key: "merge.okf.name", repo })).toBeUndefined();

    expect(infos.slice(-2)).toStrictEqual([
      "[okf] Created .gitattributes.",
      OPTIONAL_OFF,
    ]);
  });

  test("counts no optional part when git can't set the config", async () => {
    // Given - a lock git leaves while another process writes the config
    repo.write(".git/config.lock", "");

    // When - initializing
    const code = await runInit(["--bundle", "docs/decisions"]);

    // Then - the run fails, and ends on the files it wrote
    expect(code).toBe(EXIT_CODES.failure);
    expect(infos.at(-1)).toBe("[okf] Created .gitattributes.");
  });

  test("sets only the git config under --git-config-only", async () => {
    // When - setting it twice, in a repo with no okf config
    const first = await runInit(["--git-config-only"]);
    const firstInfos = [...infos];
    infos.length = 0;
    const second = await runInit(["--git-config-only"]);

    // Then - set, then current, and no file written
    expect([first, second]).toStrictEqual([EXIT_CODES.ok, EXIT_CODES.ok]);
    expect(firstInfos).toStrictEqual(MERGE_SET);
    expect(infos).toStrictEqual(SETTINGS_CURRENT);
    expect(existsSync(path.join(repo.root, "AGENTS.md"))).toBe(false);
    expect(existsSync(path.join(repo.root, ".gitattributes"))).toBe(false);
  });

  test("fails when git can't set the config", async () => {
    // Given - a lock git leaves while another process writes the config
    repo.write(".git/config.lock", "");

    // When - setting it
    const code = await runInit(["--git-config-only"]);

    // Then - git's reason
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      expect.stringMatching(/^\[okf\] Couldn't set merge\.okf\.driver: \S/u),
    ]);

    expect(readGitConfig({ key: "merge.okf.name", repo })).toBeUndefined();
  });

  test.each([
    {
      description: "the entry in the repo",
      driver: toDriver("node src/okf-bin.ts"),
      entry: "src/okf-bin.ts",
    },
    {
      description: "an entry whose path needs quotes",
      driver: toDriver(String.raw`node 'my '\''tools/okf-bin.ts'`),
      entry: "my 'tools/okf-bin.ts",
    },
    {
      description: "the package's bin for an installed entry",
      driver: DRIVER,
      entry: "node_modules/@jjloneman/okf-tools/dist/okf-bin.js",
    },
    {
      description: "the package's bin for an entry outside the repo",
      driver: DRIVER,
      entry: "../okf-bin.js",
    },
  ])("runs okf through $description", ({ driver, entry }) => {
    // Given - the entry okf is running from
    const binPath = path.join(realpathSync.native(repo.root), entry);

    // When - setting the git config
    const code = runInitWith({
      args: ["--git-config-only"],
      binPath,
      cwd: repo.root,
      output: createOutput("okf"),
    });

    // Then - the driver runs okf through it
    expect(code).toBe(EXIT_CODES.ok);
    expect(readGitConfig({ key: "merge.okf.driver", repo })).toBe(driver);
  });

  test("names this module's sibling entry by default", () => {
    // When/Then - the entry beside merge-config.ts, which exists
    expect(OKF_BIN_PATH).toBe(OKF_BIN);
  });
});

describe("okf init --check's merge driver", () => {
  test("passes when the lines and the git config are current", async () => {
    // Given - an initialized repo
    await runInit(["--bundle", "docs/decisions"]);
    infos.length = 0;

    // When - checking
    const code = await runInit(["--check"]);

    // Then - the lines and both settings are current
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos.slice(-3)).toStrictEqual([
      "[okf] .gitattributes's okf lines are up to date.",
      ...SETTINGS_CURRENT,
    ]);
  });

  test("fails on a clone missing only the git config", async () => {
    // Given - an initialized repo whose clone has no git config
    await runInit(["--bundle", "docs/decisions", "--no-git-config"]);

    // When - checking
    const code = await runInit(["--check"]);

    // Then - each missing setting fails
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      "[okf] This clone has no merge.okf.driver, so git can't run okf merge-driver; run okf init to set it.",
      "[okf] This clone has no merge.okf.name, so git can't run okf merge-driver; run okf init to set it.",
    ]);
  });

  test("passes a clone with no git config under --no-git-config", async () => {
    // Given - an initialized repo whose clone has no git config
    await runInit(["--bundle", "docs/decisions", "--no-git-config"]);

    // When - checking without the git config
    const code = await runInit(["--check", "--no-git-config"]);

    // Then - it passes
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);
  });

  test("fails on an out-of-date driver under --git-config-only", async () => {
    // Given - the name current, and an old driver
    setConfig();
    repo.git("config", "merge.okf.driver", "pnpm exec okf merge-driver %A");

    // When - checking only the git config
    const code = await runInit(["--check", "--git-config-only"]);

    // Then - the driver fails, and the name passes
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      "[okf] This clone's merge.okf.driver is out of date; run okf init to set it.",
    ]);

    expect(infos).toStrictEqual([
      "[okf] This clone's merge.okf.name is up to date.",
    ]);
  });

  test.each([
    {
      description: "a missing .gitattributes",
      error: ".gitattributes doesn't exist; run okf init to write it.",
      text: undefined,
    },
    {
      description: "one with no okf lines",
      error: ".gitattributes has no okf lines; run okf init to add them.",
      text: "*.png binary\n",
    },
    {
      description: "stale okf lines",
      error:
        ".gitattributes has out-of-date okf lines; run okf init to refresh them.",
      text: "# okf:start\n# okf:end\n",
    },
    {
      description: "another driver for the records",
      error:
        ".gitattributes sets merge for docs/decisions/**/*.md on line 5, outside the okf lines; take that line out, so git merges the records with okf merge-driver.",
      text: `${LINES}docs/decisions/**/*.md merge=union\n`,
    },
  ])("fails on $description", async ({ error, text }) => {
    // Given - the bundle and the git config, and the file
    setBundles();
    setConfig();
    if (text !== undefined) {
      repo.write(".gitattributes", text);
    }

    // When - checking
    const code = await runInit(["--check"]);

    // Then - it fails on the lines
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toContain(`[okf] ${error}`);

    expect(
      errors.filter((line) => line.includes(".gitattributes"))
    ).toHaveLength(1);
  });

  const prefix = String.raw`^\[okf\] \.gitattributes can't be checked,`;
  const cause = String.raw` since package\.json sets no `;
  const bundles = "`okf\\.bundles`";
  const advice = String.raw`; run okf init --bundle <dir> to set them\.$`;

  test.each([
    {
      description: "no okf.bundles",
      error: new RegExp(String.raw`${prefix}${cause}${bundles}${advice}`, "u"),
      packageJson: "{}\n",
    },
    {
      description: "a package.json that isn't JSON",
      error: /^\[okf\] package\.json isn't valid JSON: /u,
      packageJson: "{",
    },
  ])("fails on $description", async ({ error, packageJson }) => {
    // Given - the package.json, and the git config
    repo.write("package.json", packageJson);
    setConfig();

    // When - checking
    const code = await runInit(["--check"]);

    // Then - it can't judge the lines
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toContainEqual(expect.stringMatching(error));
  });

  test("reads the configured bundles as okf init resolves them", async () => {
    // Given - a bundle spelled the long way, and an initialized repo
    setBundles(["./docs/../docs/decisions/"]);
    await runInit([]);

    // When - checking
    const code = await runInit(["--check"]);

    // Then - the lines okf init wrote are current
    expect(code).toBe(EXIT_CODES.ok);
    expect(repo.read(".gitattributes")).toBe(LINES);
  });

  test("fails on a configured bundle that doesn't exist", async () => {
    // Given - a bundle with no folder
    setBundles(["docs/missing"]);
    setConfig();

    // When - checking
    const code = await runInit(["--check"]);

    // Then - it says so
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toContainEqual(
      expect.stringMatching(
        /^\[okf\] No bundle directory at .*docs\/missing\.$/u
      )
    );
  });

  test("fails on a package.json it can't read", async () => {
    // Given - a folder in its place
    rmSync(path.join(repo.root, "package.json"));
    mkdirSync(path.join(repo.root, "package.json"));

    // When - checking
    const code = await runInit(["--check"]);

    // Then - a refusal
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toContain("[okf] package.json isn't a file.");
  });

  test("fails the lines on their own for a package.json it can't read", () => {
    // Given - a folder in its place
    rmSync(path.join(repo.root, "package.json"));
    mkdirSync(path.join(repo.root, "package.json"));

    // When - checking only .gitattributes
    const isCurrent = checkGitattributes({
      output: createOutput("okf"),
      repoRoot: repo.root,
    });

    // Then - a refusal
    expect(isCurrent).toBe(false);
    expect(errors).toStrictEqual(["[okf] package.json isn't a file."]);
  });

  test("fails on a .gitattributes it can't read", async () => {
    // Given - a folder in its place
    setBundles();
    mkdirSync(path.join(repo.root, ".gitattributes"));

    // When - checking
    const code = await runInit(["--check"]);

    // Then - a refusal
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toContain("[okf] .gitattributes isn't a file.");
  });
});

describe("okf init's merge driver under git", () => {
  test.each([
    { description: "no package bin", shim: undefined },
    { description: "a package bin that fails", shim: "#!/bin/sh\nexit 1\n" },
  ])("falls back to git's own markers with $description", async ({ shim }) => {
    // Given - the bin, if any, then okf init and two sign-offs of one draft
    if (shim !== undefined) {
      repo.write(".gitignore", "node_modules\n");
      repo.write("node_modules/.bin/okf", shim);
      chmodSync(path.join(repo.root, "node_modules/.bin/okf"), 0o755);
    }
    expect(await runInit(["--bundle", "docs/decisions"])).toBe(EXIT_CODES.ok);
    const record = "docs/decisions/a.md";
    repo.write(record, draftRecord("A"));
    repo.commitAll("add the draft");
    repo.git("switch", "--quiet", "--create", "side");
    repo.write(record, verifiedRecord({ by: "human:b", title: "A" }));
    repo.commitAll("theirs");
    repo.git("switch", "--quiet", "main");
    repo.write(record, verifiedRecord({ by: "human:a", title: "A" }));
    repo.commitAll("ours");

    // When - merging the branch
    const merge = (): string => repo.git("merge", "--no-edit", "side");

    // Then - the merge stops, with both sides between git's markers
    expect(merge).toThrow();
    const merged = repo.read(record);

    expect(merged).toContain("<<<<<<< ");
    expect(merged).toContain("human:a");
    expect(merged).toContain("human:b");
  });

  test("merges two sign-offs of one record with no markers", async () => {
    // Given - the package's bin, as a shim that runs this checkout's okf
    repo.write(".gitignore", "node_modules\n");

    repo.write(
      "node_modules/.bin/okf",
      `#!/bin/sh\nexec node ${JSON.stringify(OKF_BIN)} "$@"\n`
    );

    chmodSync(path.join(repo.root, "node_modules/.bin/okf"), 0o755);

    // Given - okf init, then a draft both branches sign off
    expect(await runInit(["--bundle", "docs/decisions"])).toBe(EXIT_CODES.ok);
    const record = "docs/decisions/a.md";
    repo.write(record, draftRecord("A"));
    repo.commitAll("add the draft");
    repo.git("switch", "--quiet", "--create", "side");
    repo.write(record, verifiedRecord({ by: "human:b", title: "A" }));
    repo.commitAll("theirs");
    repo.git("switch", "--quiet", "main");
    repo.write(record, verifiedRecord({ by: "human:a", title: "A" }));
    repo.commitAll("ours");

    // When - merging the branch
    repo.git("merge", "--no-edit", "side");

    // Then - merged with no markers, our sign-off kept, theirs after it
    const merged = repo.read(record);

    expect(merged).toBe(
      verifiedRecord({ by: "human:a", title: "A" }).replace(
        "verified: { by: human:a, at: 2026-10-02T13:30:00Z }",
        [
          "verified:",
          "  - { by: human:a, at: 2026-10-02T13:30:00Z }",
          '  - { by: "human:b", at: "2026-10-02T13:30:00Z" }',
        ].join("\n")
      )
    );
  });
});
