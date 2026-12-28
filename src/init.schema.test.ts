import { beforeEach, describe, expect, test, vi } from "vitest";

import { useCli } from "#test/cli";
import { EMPTY_PACKAGE_JSON } from "#test/repo";
import { NO_STAMP } from "#test/workflows";

import type { ListedPart, PartsReport } from "./init-list-types.ts";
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

/** How `--list` opens a row on a `$schema` okf-tools wrote. */
const NAMES = "okf.config.json names okf-tools";

/** What `--list` says of a `$schema` the owner chose, or left out. */
const CHOSEN_ROW = {
  detail: "no `$schema` in okf.config.json that okf init keeps current",
  state: "not-applicable",
};

/** What `--list` says from a build that can't judge a `$schema`. */
const UNRELEASED_ROW = {
  detail: "not checked, since this okf-tools isn't a published release",
  state: "not-applicable",
};

/** The line `--check` prints for a `$schema` on the running release. */
const UP_TO_DATE = "[okf] okf.config.json's `$schema` is up to date.";

/** The lines of a run that name `$schema`. */
function listSchemaLines(): string[] {
  return [...errors, ...infos].filter((line) => line.includes("$schema"));
}

/** Run `okf init --list` as JSON, and take its row on the `$schema`. */
async function readSchemaRow(): Promise<ListedPart | undefined> {
  infos.length = 0;
  await runOkf({ args: ["init", "--list", "--format", "json"] });
  const { parts } = JSON.parse(String(infos[0])) as PartsReport;

  return parts.find(({ name }) => name === "config-schema");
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
      const staleRow = await readSchemaRow();
      infos.length = 0;
      const code = await runInit();
      const moveLines = infos.filter((line) => line.includes("$schema"));
      const currentRow = await readSchemaRow();
      infos.length = 0;
      const current = await runInit("--check");

      // Then - the check fails until okf init moves that one value
      expect(stale).toBe(EXIT_CODES.failure);

      expect(problems).toStrictEqual([
        `[okf] okf.config.json's \`$schema\` ${problem}; run okf init to move it.`,
      ]);

      // And - --list shows the same gap, until the same run closes it
      expect(staleRow).toStrictEqual({
        detail: `okf.config.json names okf-tools ${lines.held}'s schema, older than ${lines.running}`,
        name: "config-schema",
        next: ["npx --no -- okf init"],
        state: "outdated",
        title: "Config schema",
      });

      expect(currentRow).toMatchObject({
        detail: `okf.config.json names okf-tools ${lines.running}'s schema`,
        next: [],
        state: "in-use",
      });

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
      listed: { detail: `${NAMES} 0.9's schema`, state: "in-use" },
      members: [`"$schema": "${CDN}0.9/schema.json"`],
    },
    {
      description: "a later minor version's, compared as numbers",
      listed: {
        detail: `${NAMES} 0.10's schema, newer than the 0.9 reporting`,
        state: "in-use",
      },
      members: [`"$schema": "${CDN}0.10/schema.json"`],
    },
    {
      description: "a later major version's",
      listed: {
        detail: `${NAMES} 1.0's schema, newer than the 0.9 reporting`,
        state: "in-use",
      },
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
      listed: UNRELEASED_ROW,
      members: [`"$schema": "${CDN}0.8/schema.json"`],
      stamp: release("1.0.0-rc.1"),
    },
    {
      description: "an earlier one, under a build with no stamp",
      listed: UNRELEASED_ROW,
      members: [`"$schema": "${CDN}0.8/schema.json"`],
      stamp: UNSTAMPED,
    },
  ])(
    "leaves $description alone, and the check passes",
    async ({
      lines = [],
      listed = CHOSEN_ROW,
      members,
      stamp = release("0.9.3"),
    }) => {
      // Given - a repo set up by a build with no stamp, then the release
      const text = renderConfig(members);

      repo.write("okf.config.json", text);
      readStamp.mockReturnValue(UNSTAMPED);
      await runInit();
      readStamp.mockReturnValue(stamp);
      infos.length = 0;

      // When - checking, listing, then refreshing
      const checked = await runInit("--check");
      const checkLines = listSchemaLines();
      const row = await readSchemaRow();
      infos.length = 0;
      const code = await runInit();

      // Then - a pass, every byte kept, and a line only for a current one
      expect(checked).toBe(EXIT_CODES.ok);
      expect(checkLines).toStrictEqual(lines);
      expect(row).toMatchObject({ next: [], ...listed });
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

    // When - checking, then listing
    const code = await runInit("--check");
    const checkLines = listSchemaLines();
    const row = await readSchemaRow();

    // Then - a pass, with no line for a schema, and nothing to do
    expect(code).toBe(EXIT_CODES.ok);
    expect(checkLines).toStrictEqual([]);

    expect(row).toMatchObject({
      detail: "no okf.config.json",
      next: [],
      state: "not-applicable",
    });
  });

  test("lists nothing to do in a repo with no okf config", async () => {
    // Given - a package.json that holds no settings
    readStamp.mockReturnValue(release("0.9.3"));

    // When/Then - there's no config file to name a schema
    expect(await readSchemaRow()).toMatchObject({
      detail: "no okf.config.json",
      next: [],
      state: "not-applicable",
    });
  });

  test("shows the gap and its step in the text report", async () => {
    // Given - an earlier release's schema
    repo.write(
      "okf.config.json",
      renderConfig([`"$schema": "${CDN}0.8/schema.json"`])
    );

    readStamp.mockReturnValue(release("0.9.3"));

    // When - listing as text
    await runOkf({ args: ["init", "--list"] });

    // Then - the row, with okf init beneath it
    const lines = infos.join("\n").split("\n");
    const index = lines.findIndex((line) => line.includes("Config schema"));

    expect(lines[index]).toMatch(/^\[okf\] outdated +Config schema +/u);
    expect(lines[index]).toContain(`${NAMES} 0.8's schema, older than 0.9`);
    expect(lines[index + 1]).toMatch(/^\[okf\] +→ npx --no -- okf init$/u);
  });

  test.each([
    {
      description: "an earlier release's",
      isBehind: true,
      schema: `${CDN}0.8/schema.json`,
    },
    {
      description: "the owner's own",
      isBehind: false,
      schema: "./local.json",
    },
  ])(
    "agrees with the check on $description in a config with a bad setting",
    async ({ isBehind, schema }) => {
      // Given - a setting that's refused, and no merge driver to read it for
      repo.write(
        "okf.config.json",
        JSON.stringify({
          $schema: schema,
          bundles: ["docs/decisions"],
          drafts: "bogus",
          skip: ["merge-driver"],
        })
      );

      readStamp.mockReturnValue(release("0.9.3"));

      // When - checking, then listing
      await runInit("--check");
      const checkLines = listSchemaLines();
      const row = await readSchemaRow();

      // Then - a gap in the row exactly when the check names one
      expect(checkLines).toHaveLength(isBehind ? 1 : 0);
      expect(row?.state).toBe(isBehind ? "outdated" : "not-applicable");

      expect(row?.detail).toBe(
        isBehind
          ? `${NAMES} 0.8's schema, older than 0.9`
          : "no `$schema` to judge while the okf config can't be read"
      );
    }
  );

  test("still shows the gap where the check stops at a bad skip", async () => {
    // Given - an earlier release's schema, and a skip that's refused
    repo.write(
      "okf.config.json",
      renderConfig([`"$schema": "${CDN}0.8/schema.json"`, '"skip": "skills"'])
    );

    readStamp.mockReturnValue(release("0.9.3"));

    // When - checking, then listing
    const code = await runInit("--check");
    const checkLines = listSchemaLines();
    const row = await readSchemaRow();

    // Then - the check fails before it names the schema, and the row names it
    expect(code).toBe(EXIT_CODES.failure);
    expect(checkLines).toStrictEqual([]);
    expect(row?.state).toBe("outdated");
  });
});
