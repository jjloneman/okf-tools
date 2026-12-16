import { beforeEach, describe, expect, test } from "vitest";

import { COMMAND, DRIVER, LINES } from "#test/init";
import { LISTED_CONFIG, readPart } from "#test/list";
import { useTestRepo } from "#test/repo";

import { AGENT_BLOCK, BLOCK_END, BLOCK_START } from "./agent-block.ts";
import { COPILOT_PATH } from "./init-list-files.ts";
import { SKILL_MARKER_PREFIX, skillFilePath, SKILLS } from "./skills.ts";

/** The current test's scratch repo, with one bundle configured. */
const { repo } = useTestRepo(LISTED_CONFIG);

/** The plain command that writes every default part. */
const INIT = "npx --no -- okf init";

/** A current block. */
const BLOCK = `${BLOCK_START}\n${AGENT_BLOCK}\n\n${BLOCK_END}\n`;

/** A block an older version wrote. */
const STALE_BLOCK = `${BLOCK_START}\n- an old rule\n${BLOCK_END}\n`;

/** Claude Code's settings. */
const SETTINGS = ".claude/settings.json";

beforeEach(() => {
  repo.write("docs/decisions/index.md", "# Decisions\n");
});

/** Claude Code's settings with one hook command. */
function renderSettings(command: string): string {
  return JSON.stringify({
    hooks: {
      PostToolUse: [
        {
          hooks: [{ command, timeout: 30, type: "command" }],
          matcher: "Edit|Write",
        },
      ],
    },
  });
}

describe("the agent rules part", () => {
  test.each([
    {
      description: "a missing file",
      detail: "no AGENTS.md",
      next: [INIT],
      state: "missing",
      text: undefined,
    },
    {
      description: "a file with no block",
      detail: "no okf block in AGENTS.md",
      next: [INIT],
      state: "missing",
      text: "# Agents\n",
    },
    {
      description: "a current block",
      detail: "AGENTS.md",
      next: [],
      state: "in-use",
      text: BLOCK,
    },
    {
      description: "an old block",
      detail: "AGENTS.md's okf block is out of date",
      next: [INIT],
      state: "outdated",
      text: STALE_BLOCK,
    },
    {
      description: "broken markers",
      detail: "AGENTS.md has an okf:end marker but no okf:start",
      next: ["fix the markers in AGENTS.md by hand", INIT],
      state: "outdated",
      text: `${BLOCK_END}\n`,
    },
  ])("reads $description", ({ detail, next, state, text }) => {
    // Given - the file
    if (text !== undefined) {
      repo.write("AGENTS.md", text);
    }

    // When/Then - the row says how it stands
    expect(readPart({ name: "agent-block", repo })).toStrictEqual({
      detail,
      next,
      state,
    });
  });

  test("says why a path that isn't a file can't be read", () => {
    // Given - a folder by that name
    repo.write("AGENTS.md/a.txt", "");

    // When/Then - the reason
    expect(readPart({ name: "agent-block", repo })).toStrictEqual({
      detail: "AGENTS.md isn't a file.",
      next: [],
      state: "outdated",
    });
  });
});

describe("the Copilot part", () => {
  test("isn't applicable without Copilot's file", () => {
    // Given - a repo that doesn't use Copilot

    // When/Then - nothing to do
    expect(readPart({ name: "copilot", repo })).toStrictEqual({
      detail: `no ${COPILOT_PATH}`,
      next: [],
      state: "not-applicable",
    });
  });

  test("is missing from Copilot's file until it's asked for", () => {
    // Given - Copilot's file, with the repo's own rules
    repo.write(COPILOT_PATH, "# Rules\n");

    // When/Then - the step passes the flag
    expect(readPart({ name: "copilot", repo })).toStrictEqual({
      detail: `no okf block in ${COPILOT_PATH}`,
      next: [`${INIT} --copilot`],
      state: "missing",
    });
  });
});

describe("the skills part", () => {
  /** Write every skill as this version would. */
  function installSkills(): void {
    for (const { name, text } of SKILLS) {
      repo.write(skillFilePath(name), text);
    }
  }

  test("is missing with none installed", () => {
    // Given - no skills

    // When/Then - okf init writes them
    expect(readPart({ name: "skills", repo })).toStrictEqual({
      detail: "none in .claude/skills",
      next: [INIT],
      state: "missing",
    });
  });

  test("is in use with every one current", () => {
    // Given - the skills this version writes
    installSkills();

    // When/Then - counted
    expect(readPart({ name: "skills", repo })).toStrictEqual({
      detail: "3 in .claude/skills",
      next: [],
      state: "in-use",
    });
  });

  test("is outdated with one old", () => {
    // Given - one an earlier version wrote
    installSkills();
    repo.write(skillFilePath("okf-record"), `${SKILL_MARKER_PREFIX} -->\n`);

    // When/Then - okf init refreshes it
    expect(readPart({ name: "skills", repo })).toStrictEqual({
      detail: "1 of 3 in .claude/skills missing or out of date",
      next: [INIT],
      state: "outdated",
    });
  });

  test("says to move one okf init didn't write", () => {
    // Given - the repo's own skill by an okf skill's name
    const filePath = skillFilePath("okf-record");
    repo.write(filePath, "# Mine\n");

    // When/Then - moving it comes first
    expect(readPart({ name: "skills", repo })).toStrictEqual({
      detail: `okf init didn't write ${filePath}`,
      next: [`move ${filePath}`, INIT],
      state: "outdated",
    });
  });

  test("says why one can't be read", () => {
    // Given - a folder where a skill's file goes
    const filePath = skillFilePath("okf-record");
    repo.write(`${filePath}/a.txt`, "");

    // When/Then - the reason
    expect(readPart({ name: "skills", repo })).toStrictEqual({
      detail: `${filePath} isn't a file.`,
      next: [],
      state: "outdated",
    });
  });
});

describe("the merge driver part", () => {
  test.each([
    {
      description: "no .gitattributes",
      detail: "no okf lines in .gitattributes",
      state: "missing",
      text: undefined,
    },
    {
      description: "old lines",
      detail: ".gitattributes's okf lines are out of date",
      state: "outdated",
      text: LINES.replace("docs/decisions", "docs/old"),
    },
    {
      description: "a line of the repo's own for the same records",
      detail: expect.stringMatching(
        /^\.gitattributes sets merge for /u
      ) as unknown,
      state: "outdated",
      text: "docs/decisions/**/*.md merge=union\n",
    },
  ])("reads $description", ({ detail, state, text }) => {
    // Given - the file
    if (text !== undefined) {
      repo.write(".gitattributes", text);
    }

    // When/Then - okf init writes the lines
    expect(readPart({ name: "merge-driver", repo })).toStrictEqual({
      detail,
      next: [INIT],
      state,
    });
  });

  test("tells a clone that hasn't set the driver from a repo without it", () => {
    // Given - current lines, and a fresh clone's git config
    repo.write(".gitattributes", LINES);

    // When/Then - the step sets only the config
    expect(readPart({ name: "merge-driver", repo })).toStrictEqual({
      detail: "this clone's git config isn't set, or is out of date",
      next: [`${INIT} --git-config-only`],
      state: "outdated",
    });
  });

  test("is in use with the lines and the config", () => {
    // Given - both, as okf init leaves them
    repo.write(".gitattributes", LINES);
    repo.git("config", "merge.okf.driver", DRIVER);
    repo.git("config", "merge.okf.name", "okf sign-off stamps");

    // When/Then - nothing to do
    expect(readPart({ name: "merge-driver", repo })).toStrictEqual({
      detail: ".gitattributes and this clone's git config",
      next: [],
      state: "in-use",
    });
  });

  test("says why .gitattributes can't be read", () => {
    // Given - a folder by that name
    repo.write(".gitattributes/a.txt", "");

    // When/Then - the reason
    expect(readPart({ name: "merge-driver", repo })).toStrictEqual({
      detail: ".gitattributes isn't a file.",
      next: [],
      state: "outdated",
    });
  });

  test("says why bundles that can't be used weren't read", () => {
    // Given - a config that names a folder that isn't there
    repo.write("package.json", '{ "okf": { "bundles": ["gone"] } }');

    // When/Then - the reason
    expect(readPart({ name: "merge-driver", repo }).detail).toBe(
      `No bundle directory at ${repo.root}/gone.`
    );
  });
});

describe("the Claude Code hook part", () => {
  test.each([
    {
      description: "no settings",
      detail: `no okf hook in ${SETTINGS}`,
      next: [`${INIT} --claude-hook`],
      state: "missing",
      text: undefined,
    },
    {
      description: "the current hook",
      detail: SETTINGS,
      next: [],
      state: "in-use",
      text: renderSettings(COMMAND),
    },
    {
      description: "an old hook",
      detail: `${SETTINGS}'s okf hook is out of date or repeated`,
      next: [INIT],
      state: "outdated",
      text: renderSettings("okf hook # okf init --claude-hook"),
    },
    {
      description: "settings that aren't JSON",
      detail: expect.stringMatching(
        /^\.claude\/settings\.json isn't valid JSON \(.*\)$/u
      ) as unknown,
      next: [`fix ${SETTINGS} by hand`, `${INIT} --claude-hook`],
      state: "missing",
      text: "{ hooks",
    },
  ])("reads $description", ({ detail, next, state, text }) => {
    // Given - the settings
    if (text !== undefined) {
      repo.write(SETTINGS, text);
    }

    // When/Then - the row says how the hook stands
    expect(readPart({ name: "claude-hook", repo })).toStrictEqual({
      detail,
      next,
      state,
    });
  });
});
