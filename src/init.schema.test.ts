import { beforeEach, describe, expect, test, vi } from "vitest";

import { useCli } from "#test/cli";
import { EMPTY_PACKAGE_JSON } from "#test/repo";
import { NO_STAMP } from "#test/workflows";

import type { Outcome } from "./outcome.ts";
import type { ReleaseStamp } from "./release-stamp.ts";

import { EXIT_CODES } from "./exit-codes.ts";

/** The stamp each run reads, set by each test. */
const { readStamp } = vi.hoisted(() => ({
  readStamp: vi.fn<() => Outcome<ReleaseStamp>>(),
}));

vi.mock(import("./release-stamp.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  readReleaseStamp: readStamp,
}));

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli(EMPTY_PACKAGE_JSON);

/** Where okf-tools' schema is published, up to the version. */
const CDN = "https://cdn.jsdelivr.net/npm/@jjloneman/okf-tools@";

/** A build that isn't a published release. */
const UNSTAMPED: Outcome<ReleaseStamp> = { isOk: false, reason: NO_STAMP };

/** The line `--check` prints for a `$schema` on the running release. */
const UP_TO_DATE = "[okf] okf.config.json's `$schema` is up to date.";

/** The lines of a run that name `$schema`. */
function listSchemaLines(): string[] {
  return [...errors, ...infos].filter((line) => line.includes("$schema"));
}

/** A published release's stamp, fabricated, for a version. */
function release(version: string): Outcome<ReleaseStamp> {
  return { isOk: true, value: { commit: "a".repeat(40), version } };
}

/**
 * A commented `okf.config.json` whose first members are the given lines,
 * each a whole `$schema` member as the file spells it.
 */
function renderConfig(members: readonly string[]): string {
  return [
    "// okf-tools' settings.",
    "{",
    ...members.map((member) => `  ${member}, // for the editor`),
    "  // The decisions.",
    '  "bundles": ["docs/decisions"],',
    '  "verifiedBy": "human:jj",',
    "}",
    "",
  ].join("\n");
}

/** Run `okf init` from the repo root with these flags and no git config. */
function runInit(...args: readonly string[]): Promise<number> {
  return runOkf({ args: ["init", "--no-git-config", ...args], cwd: repo.root });
}

beforeEach(() => {
  repo.write("docs/decisions/index.md", "# Decisions\n");
});

describe("okf init with a $schema in okf.config.json", () => {
  test.each([
    {
      description: "an earlier minor version",
      lines: { held: "0.8", running: "0.9" },
      members: [`"$schema": "${CDN}0.8/schema.json"`],
      moved: [`"$schema": "${CDN}0.9/schema.json"`],
      version: "0.9.3",
    },
    {
      description: "0.9 under 0.10, compared as numbers",
      lines: { held: "0.9", running: "0.10" },
      members: [`"$schema": "${CDN}0.9/schema.json"`],
      moved: [`"$schema": "${CDN}0.10/schema.json"`],
      version: "0.10.0",
    },
    {
      description: "an earlier major version",
      lines: { held: "9.12", running: "10.0" },
      members: [`"$schema": "${CDN}9.12/schema.json"`],
      moved: [`"$schema": "${CDN}10.0/schema.json"`],
      version: "10.0.1",
    },
    {
      description: "an earlier one with escaped slashes",
      lines: { held: "0.8", running: "0.9" },
      members: [
        String.raw`"$schema": "https:\/\/cdn.jsdelivr.net\/npm\/@jjloneman\/okf-tools@0.8\/schema.json"`,
      ],
      moved: [`"$schema": "${CDN}0.9/schema.json"`],
      version: "0.9.3",
    },
    {
      description: "an earlier one given last of two",
      lines: { held: "0.8", running: "0.9" },
      members: [
        '"$schema": "./local.json"',
        `"$schema": "${CDN}0.8/schema.json"`,
      ],
      moved: [
        '"$schema": "./local.json"',
        `"$schema": "${CDN}0.9/schema.json"`,
      ],
      version: "0.9.3",
    },
  ])(
    "moves $description to the running release, keeping the rest",
    async ({ lines, members, moved, version }) => {
      const problem = `names okf-tools ${lines.held}'s schema, and okf-tools ${lines.running} is running`;
      const moving = `okf.config.json's \`$schema\` ${problem}; updating okf.config.json moves it.`;

      // Given - a repo set up by a build with no stamp, then the release
      repo.write("okf.config.json", renderConfig(members));
      readStamp.mockReturnValue(UNSTAMPED);
      await runInit();
      readStamp.mockReturnValue(release(version));

      // When - checking, refreshing, then checking again
      const stale = await runInit("--check");
      const problems = [...errors];
      infos.length = 0;
      const code = await runInit();
      const moveLines = infos.filter((line) => line.includes("$schema"));
      infos.length = 0;
      const current = await runInit("--check");

      // Then - the check fails until okf init moves that one value
      expect(stale).toBe(EXIT_CODES.failure);

      expect(problems).toStrictEqual([
        `[okf] okf.config.json's \`$schema\` ${problem}; run okf init to move it.`,
      ]);

      expect(code).toBe(EXIT_CODES.ok);
      expect(moveLines).toStrictEqual([`[okf] ${moving}`]);
      expect(repo.read("okf.config.json")).toBe(renderConfig(moved));
      expect(current).toBe(EXIT_CODES.ok);
      expect(infos).toContain(UP_TO_DATE);
    }
  );

  test.each([
    {
      description: "the running release's",
      lines: [UP_TO_DATE],
      members: [`"$schema": "${CDN}0.9/schema.json"`],
    },
    {
      description: "a later minor version's, compared as numbers",
      members: [`"$schema": "${CDN}0.10/schema.json"`],
    },
    {
      description: "a later major version's",
      members: [`"$schema": "${CDN}1.0/schema.json"`],
    },
    {
      description: "an exact version's, which the owner chose",
      members: [`"$schema": "${CDN}0.8.0/schema.json"`],
    },
    {
      description: "one with a leading zero",
      members: [`"$schema": "${CDN}0.08/schema.json"`],
    },
    {
      description: "a tag's",
      members: [`"$schema": "${CDN}latest/schema.json"`],
    },
    {
      description: "a major version's alone",
      members: [`"$schema": "${CDN}0/schema.json"`],
    },
    {
      description: "one with a query",
      members: [`"$schema": "${CDN}0.8/schema.json?v=1"`],
    },
    {
      description: "one over plain HTTP",
      members: [
        '"$schema": "http://cdn.jsdelivr.net/npm/@jjloneman/okf-tools@0.8/schema.json"',
      ],
    },
    {
      description: "another host's",
      members: [
        '"$schema": "https://unpkg.com/@jjloneman/okf-tools@0.8/schema.json"',
      ],
    },
    {
      description: "a local path",
      members: ['"$schema": "./node_modules/@jjloneman/okf-tools/schema.json"'],
    },
    {
      description: "one that isn't text",
      members: ['"$schema": 8'],
    },
    {
      description: "none",
      members: [],
    },
    {
      description: "an earlier one, under a prerelease",
      members: [`"$schema": "${CDN}0.8/schema.json"`],
      stamp: release("1.0.0-rc.1"),
    },
    {
      description: "an earlier one, under a build with no stamp",
      members: [`"$schema": "${CDN}0.8/schema.json"`],
      stamp: UNSTAMPED,
    },
  ])(
    "leaves $description alone, and the check passes",
    async ({ lines = [], members, stamp = release("0.9.3") }) => {
      // Given - a repo set up by a build with no stamp, then the release
      const text = renderConfig(members);

      repo.write("okf.config.json", text);
      readStamp.mockReturnValue(UNSTAMPED);
      await runInit();
      readStamp.mockReturnValue(stamp);
      infos.length = 0;

      // When - checking, then refreshing
      const checked = await runInit("--check");
      const checkLines = listSchemaLines();
      infos.length = 0;
      const code = await runInit();

      // Then - a pass, every byte kept, and a line only for a current one
      expect(checked).toBe(EXIT_CODES.ok);
      expect(checkLines).toStrictEqual(lines);
      expect(code).toBe(EXIT_CODES.ok);
      expect(listSchemaLines()).toStrictEqual([]);
      expect(repo.read("okf.config.json")).toBe(text);

      expect(infos).toContain(
        "[okf] okf.config.json's okf config is up to date."
      );
    }
  );

  test("moves it in the same write as a flag's setting", async () => {
    // Given - an earlier release's schema, and no signer
    repo.write(
      "okf.config.json",
      [
        "{",
        `  "$schema": "${CDN}0.8/schema.json",`,
        '  "bundles": ["docs/decisions"]',
        "}",
        "",
      ].join("\n")
    );

    readStamp.mockReturnValue(release("0.9.3"));

    // When - setting a signer
    const code = await runInit("--by", "human:jj");

    // Then - both, in one update, after the line that says why
    expect(code).toBe(EXIT_CODES.ok);

    expect(
      infos.filter((line) => line.includes("okf.config.json"))
    ).toStrictEqual([
      "[okf] okf.config.json's `$schema` names okf-tools 0.8's schema, and okf-tools 0.9 is running; updating okf.config.json moves it.",
      "[okf] Updated okf.config.json.",
    ]);

    expect(repo.read("okf.config.json")).toBe(
      [
        "{",
        `  "$schema": "${CDN}0.9/schema.json",`,
        '  "bundles": ["docs/decisions"],',
        '  "verifiedBy": "human:jj"',
        "}",
        "",
      ].join("\n")
    );
  });

  test("checks nothing of a config kept in package.json", async () => {
    // Given - the settings under package.json's okf key
    repo.write(
      "package.json",
      '{ "okf": { "bundles": ["docs/decisions"], "verifiedBy": "human:jj" } }\n'
    );

    readStamp.mockReturnValue(release("0.9.3"));
    await runInit();
    infos.length = 0;

    // When - checking
    const code = await runInit("--check");

    // Then - a pass, with no line for a schema
    expect(code).toBe(EXIT_CODES.ok);
    expect(listSchemaLines()).toStrictEqual([]);
  });
});
