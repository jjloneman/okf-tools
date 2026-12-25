import { mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { useCli } from "#test/cli";
import { record } from "#test/repo";

import { EXIT_CODES } from "../exit-codes.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli();

describe("run as okf check", () => {
  /** A valid root `index.md`. */
  const rootIndex = '---\nokf_version: "0.3"\n---\n# Index\n';

  beforeEach(() => {
    vi.stubEnv("GITHUB_ACTIONS", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  /** Run `okf check` from the repo root. */
  function runCheck(args: string[]): Promise<number> {
    return runOkf({ args: ["check", ...args] });
  }

  test("prints its usage for --help", async () => {
    // When - asking for help
    const code = await runCheck(["--help"]);

    // Then - its own usage on stdout
    expect(code).toBe(EXIT_CODES.ok);
    expect(infos.join("\n")).toContain("[okf] usage: okf check [options]");
    expect(errors).toStrictEqual([]);
  });

  test("prints why and its usage for a usage error", async () => {
    // When - passing a verify flag
    const code = await runCheck(["--yes"]);

    // Then - a usage error, with the usage
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toMatch(/--yes[\s\S]*usage: okf check/u);
  });

  test("checks the configured bundles", async () => {
    // Given - two clean bundles
    repo.write("docs/decisions/index.md", rootIndex);
    repo.write("docs/decisions/a.md", record(["type: Decision", 'title: "A"']));
    repo.write("docs/references/index.md", rootIndex);

    // When - checking them strictly
    const code = await runCheck(["--strict"]);

    // Then - the totals alone
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);

    expect(infos).toStrictEqual([
      "[okf] 3 files checked: 0 errors, 0 warnings, 0 info.",
    ]);
  });

  test("writes --review-file from where it was run", async () => {
    // Given - a draft record
    repo.write("docs/decisions/index.md", rootIndex);

    repo.write(
      "docs/decisions/a.md",
      record(["type: Decision", "status: draft"])
    );

    repo.write("docs/references/index.md", rootIndex);

    // When - checking with a review file
    const code = await runCheck(["--review-file", "drafts.json"]);

    // Then - the draft in the file at the repo root
    expect(code).toBe(EXIT_CODES.ok);

    expect(readFileSync(path.join(repo.root, "drafts.json"), "utf8")).toContain(
      '"code": "T001"'
    );
  });

  test("runs the house rules okf.rules turns on", async () => {
    // Given - a bundle whose record's tags are out of order, and the rule on
    repo.write(
      "package.json",
      `${JSON.stringify({
        okf: { bundles: ["kb"], rules: { "tags-sorted": "error" } },
      })}\n`
    );

    repo.write("kb/index.md", rootIndex);
    repo.write("kb/a.md", record(["type: Decision", "tags: [b, a]"]));

    // When - checking
    const code = await runCheck([]);

    // Then - the house rule's error
    expect(code).toBe(EXIT_CODES.failure);

    expect(infos).toStrictEqual([
      '[okf] kb/a.md:3: error H002 tags-sorted: tags aren\'t sorted: "a" comes after "b"',
      "[okf] 2 files checked: 1 error, 0 warnings, 0 info.",
    ]);
  });

  test.each([
    { args: ["check", "--fix"], description: "okf check --fix" },
    { args: ["format"], description: "okf format" },
  ])("fixes what it can under $description", async ({ args }) => {
    // Given - a record whose tags are out of order, and the rule on
    repo.write(
      "package.json",
      `${JSON.stringify({
        okf: { bundles: ["kb"], rules: { "tags-sorted": "error" } },
      })}\n`
    );

    repo.write("kb/index.md", rootIndex);
    repo.write("kb/a.md", record(["type: Decision", "tags: [b, a]"]));

    // When - fixing
    const code = await runOkf({ args });

    // Then - fixed, and nothing left
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos).toStrictEqual([
      "[okf] Fixed kb/a.md.",
      "[okf] 2 files checked: 0 errors, 0 warnings, 0 info.",
    ]);

    expect(repo.read("kb/a.md")).toBe(
      record(["type: Decision", "tags: [a, b]"])
    );
  });

  test.each([
    { args: ["--help"], channel: "info", code: EXIT_CODES.ok },
    { args: ["--yes"], channel: "error", code: EXIT_CODES.failure },
    { args: ["kb/a.md"], channel: "error", code: EXIT_CODES.failure },
  ])("prints okf format's usage for $args", async ({ args, channel, code }) => {
    // When - asking okf format for help, or passing a verify flag
    const exitCode = await runOkf({ args: ["format", ...args] });

    // Then - its own usage
    expect(exitCode).toBe(code);

    expect((channel === "info" ? infos : errors).join("\n")).toContain(
      "usage: okf format [options]"
    );
  });

  test("prints annotations in GitHub Actions", async () => {
    // Given - a bundle named with --bundle, with a bad log heading
    repo.write("notes/index.md", rootIndex);
    repo.write("notes/log.md", "## May 1\n");
    vi.stubEnv("GITHUB_ACTIONS", "true");

    // When - checking it
    const code = await runCheck(["--bundle", "notes"]);

    // Then - the annotation, unprefixed, and a failure
    expect(code).toBe(EXIT_CODES.failure);

    expect(infos).toStrictEqual([
      '::error file=notes/log.md,line=1,title=E005 log-date-heading::a log.md date heading must be YYYY-MM-DD (§9); found "May 1"',
      '[okf] notes/log.md:1: error E005 log-date-heading: a log.md date heading must be YYYY-MM-DD (§9); found "May 1"',
      "[okf] 2 files checked: 1 error, 0 warnings, 0 info.",
    ]);
  });

  test.each([
    {
      closest: ["`rules`", "`verifiedBy`"],
      description: "okf.config.json",
      file: "okf.config.json",
      place: "",
      write: (settings: string) => {
        repo.write("package.json", "{}\n");
        repo.write("okf.config.json", `{\n  "$schema": "s",\n${settings}\n}\n`);
      },
    },
    {
      closest: ["`okf.rules`", "`okf.verifiedBy`"],
      description: "package.json's okf key",
      file: "package.json",
      place: " in the `okf` key",
      write: (settings: string) => {
        repo.write("package.json", `{\n  "okf": {\n${settings}\n}\n}\n`);
      },
    },
  ])(
    "warns about a key $description holds that isn't a setting, and fails --strict",
    async ({ closest, file, place, write }) => {
      // Given - the bundle named, and two misspelled settings
      write(
        '"bundles": ["kb"],\n"rulez": "recommended",\n"verifiedby": "human:o"'
      );

      repo.write("kb/index.md", rootIndex);

      // When - checking, then checking strictly
      const code = await runCheck([]);
      const lines = [...infos];
      const strictCode = await runCheck(["--strict"]);

      // Then - a warning for each on its line, which only --strict fails on
      expect(code).toBe(EXIT_CODES.ok);
      expect(strictCode).toBe(EXIT_CODES.failure);
      expect(errors).toStrictEqual([]);

      expect(lines).toStrictEqual([
        `[okf] ${file}:4: warning C001 unknown-setting: "rulez"${place} isn't an okf setting, so okf-tools ignores it. The closest setting is ${String(closest[0])}.`,
        `[okf] ${file}:5: warning C001 unknown-setting: "verifiedby"${place} isn't an okf setting, so okf-tools ignores it. The closest setting is ${String(closest[1])}.`,
        "[okf] 1 file checked: 0 errors, 2 warnings, 0 info.",
      ]);
    }
  );

  test("warns about the config before the bundles, under --changed and --fix, in JSON too", async () => {
    // Given - a stray key, committed, and a record the fix sorts
    repo.write(
      "package.json",
      `${JSON.stringify({
        okf: { bundles: ["kb"], extra: 1, rules: { "tags-sorted": "warn" } },
      })}\n`
    );

    repo.write("kb/index.md", rootIndex);
    repo.commitAll("add the config");
    repo.write("kb/a.md", record(["type: Decision", "tags: [b, a]"]));

    // When - checking what changed as JSON, then fixing
    const code = await runCheck(["--changed", "--format", "json"]);
    const report = JSON.parse(infos.join("\n")) as {
      /**
       * How many findings there are at each severity.
       *
       * @example `{ error: 0 }`
       */
      counts: unknown;

      /** How many Markdown files were checked. @example 1 */
      filesChecked: number;

      /** Every finding's code and path. @example [] */
      findings: {
        /** The rule's code. @example "C001" */
        code: string;

        /** The file's path. @example "package.json" */
        path: string;
      }[];
    };

    infos.length = 0;

    const fixCode = await runCheck(["--fix", "--strict"]);

    // Then - the config's finding first and counted, and left by the fix
    expect(code).toBe(EXIT_CODES.ok);
    expect(report.counts).toStrictEqual({ error: 0, info: 0, warning: 2 });
    expect(report.filesChecked).toBe(1);

    expect(
      report.findings.map((finding) => [finding.code, finding.path])
    ).toStrictEqual([
      ["C001", "package.json"],
      ["H002", "kb/a.md"],
    ]);

    expect(fixCode).toBe(EXIT_CODES.failure);

    expect(infos).toStrictEqual([
      "[okf] Fixed kb/a.md.",
      '[okf] package.json:1: warning C001 unknown-setting: "extra" in the `okf` key isn\'t an okf setting, so okf-tools ignores it.',
      "[okf] 2 files checked: 0 errors, 1 warning, 0 info.",
    ]);
  });

  test("annotates the config's key in GitHub Actions", async () => {
    // Given - a stray key on the config's second line
    repo.write("package.json", "{}\n");
    repo.write("okf.config.json", '{\n  "foo": 1,\n  "bundles": ["kb"]\n}\n');
    repo.write("kb/index.md", rootIndex);
    vi.stubEnv("GITHUB_ACTIONS", "true");

    // When - checking
    const code = await runCheck([]);

    // Then - a warning annotation on that line of the config
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos[0]).toBe(
      '::warning file=okf.config.json,line=2,title=C001 unknown-setting::"foo" isn\'t an okf setting, so okf-tools ignores it.'
    );
  });

  test.each([
    {
      args: ["check"],
      description: "okf check, which takes --bundle",
      opening: "No bundles: pass --bundle <dir>, or set `okf.bundles` in ",
    },
    {
      args: ["migrate-names"],
      description: "okf migrate-names, which doesn't",
      opening: "No bundles: set `okf.bundles` in ",
    },
    {
      args: ["status"],
      description: "okf status, which reads its own settings",
      opening: "No bundles: pass --bundle <dir>, or set `okf.bundles` in ",
    },
  ])(
    "names each key that isn't a setting when the config names no bundle, for $description",
    async ({ args, opening }) => {
      // Given - `bundles` misspelled twice, one too far to name a setting
      repo.write(
        "package.json",
        '{ "okf": { "bundle": ["kb"], "bundels": ["kb"] } }\n'
      );

      repo.write("kb/index.md", rootIndex);

      // When - running the command
      const code = await runOkf({ args });

      // Then - the refusal, then both keys
      expect(code).toBe(EXIT_CODES.failure);
      expect(infos).toStrictEqual([]);
      expect(errors.join("\n")).toContain(opening);

      expect(errors.join("\n")).toContain(
        'package.json. "bundle" in the `okf` key isn\'t an okf setting, so okf-tools ignores it. The closest setting is `okf.bundles`. "bundels" in the `okf` key isn\'t an okf setting, so okf-tools ignores it.'
      );
    }
  );

  test("fails when no bundles are configured", async () => {
    // Given - a config naming no bundles
    repo.write("package.json", "{}\n");

    // When - checking
    const code = await runCheck([]);

    // Then - why, and exit 1
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toContain("package.json");
    expect(infos).toStrictEqual([]);
  });

  test("reports an unexpected error instead of throwing", async () => {
    // Given - a package.json that's a folder, so reading it throws
    rmSync(path.join(repo.root, "package.json"));
    mkdirSync(path.join(repo.root, "package.json"));

    // When - checking
    const code = await runCheck([]);

    // Then - the error, and exit 1
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toContain("EISDIR");
  });
});
