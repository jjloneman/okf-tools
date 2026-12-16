import { format, type Options } from "prettier";
import { beforeEach, describe, expect, test } from "vitest";

import { useCli } from "#test/cli";
import { EMPTY_PACKAGE_JSON } from "#test/repo";

import { EXIT_CODES } from "./exit-codes.ts";
import { AGENTS_PATH } from "./init-parts.ts";
import { skillFilePath, SKILLS } from "./skills.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli(EMPTY_PACKAGE_JSON);

/** Every Markdown file `okf init` keeps current, from the repo root. */
const FILE_PATHS = [
  AGENTS_PATH,
  ...SKILLS.map(({ name }) => skillFilePath(name)),
];

beforeEach(async () => {
  repo.write("docs/decisions/index.md", "# Decisions\n");
  repo.write(AGENTS_PATH, "# Agents\n\n- A rule of the repo's own.\n");
  await runInit(["--bundle", "docs/decisions"]);
  infos.length = 0;
});

/** Format each file with Prettier, as a repo's own format script would. */
async function formatFiles(options: Options): Promise<string[]> {
  for (const filePath of FILE_PATHS) {
    const text = await format(repo.read(filePath), {
      ...options,
      parser: "markdown",
    });

    repo.write(filePath, text);
  }

  return readFiles();
}

/** Each file's text as it stands. */
function readFiles(): string[] {
  return FILE_PATHS.map((filePath) => repo.read(filePath));
}

/** Run `okf init` from the repo root. */
function runInit(args: readonly string[]): Promise<number> {
  return runOkf({ args: ["init", ...args], cwd: repo.root });
}

describe("okf init after Prettier", () => {
  test.each<{
    /** How Prettier rewraps the files. @example "wrapped at 80 columns" */
    description: string;

    /** Prettier's options. @example `{ proseWrap: "always" }` */
    options: Options;
  }>([
    {
      description: "wrapped at 80 columns",
      options: { proseWrap: "always" },
    },
    {
      description: "wrapped at 40 columns with tabs",
      options: { printWidth: 40, proseWrap: "always", useTabs: true },
    },
    {
      description: "unwrapped",
      options: { proseWrap: "never" },
    },
    {
      description: "wrapped with CRLF line breaks and single quotes",
      options: { endOfLine: "crlf", proseWrap: "always", singleQuote: true },
    },
  ])(
    "counts files $description as current, and leaves them",
    async ({ options }) => {
      // Given - the files okf init wrote, rewrapped
      const before = readFiles();
      const formatted = await formatFiles(options);
      expect(formatted).not.toStrictEqual(before);

      // When - checking them, then running okf init again
      const checkCode = await runInit(["--check"]);
      const initCode = await runInit([]);

      // Then - both pass, and no file changes
      expect(errors).toStrictEqual([]);
      expect(checkCode).toBe(EXIT_CODES.ok);
      expect(initCode).toBe(EXIT_CODES.ok);
      expect(readFiles()).toStrictEqual(formatted);
    }
  );

  test("fails a rewrapped file with a changed word, then refreshes it", async () => {
    // Given - the rewrapped files, each with one word changed
    const before = readFiles();
    await formatFiles({ proseWrap: "never" });

    for (const filePath of FILE_PATHS) {
      repo.write(filePath, repo.read(filePath).replace("Knowledge", "Data"));
    }

    // When - checking them, then running okf init again
    const checkCode = await runInit(["--check"]);
    const checkErrors = [...errors];
    const initCode = await runInit([]);

    // Then - the check names each, and okf init writes them as they were
    expect(checkCode).toBe(EXIT_CODES.failure);

    expect(checkErrors).toStrictEqual([
      "[okf] AGENTS.md has an out-of-date okf block; run okf init to refresh it.",
      ...SKILLS.map(
        ({ name }) =>
          `[okf] ${skillFilePath(name)} is out of date; run okf init to refresh it.`
      ),
    ]);

    expect(initCode).toBe(EXIT_CODES.ok);
    expect(readFiles()).toStrictEqual(before);
  });
});
