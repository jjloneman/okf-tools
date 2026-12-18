import { log, text } from "@clack/prompts";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";

import { CANCEL } from "#test/clack";
import { useTestRepo } from "#test/repo";

import { chooseDisplayName } from "./display-name-ask.ts";
import { GH_MISSING, type GhRun } from "./gh.ts";

vi.mock(import("@clack/prompts"), async (importOriginal) =>
  (await import("#test/clack")).mockClack(importOriginal)
);

/** The current test's scratch repo. */
const { repo } = useTestRepo();

/** The actor who signs in these tests. */
const ACTOR = "human:TrazomGnagflow1756";

/** A display name the signer types. */
const NAME = "Wolfgang Amadeus Mozart";

/** The okf config these tests keep in package.json. */
const PACKAGE_JSON = `${JSON.stringify(
  { name: "app", okf: { bundles: ["docs/decisions"], verifiedBy: ACTOR } },
  undefined,
  2
)}\n`;

/** The okf config these tests keep in okf.config.json. */
const CONFIG_FILE = `{\n  "bundles": ["docs/decisions"],\n  "verifiedBy": "${ACTOR}"\n}\n`;

/** How the warning opens when the run doesn't ask. */
const NOT_ASKING =
  "Not asking for a display name, since it couldn't be saved: ";

/** A `gh` that isn't installed, so git's name is suggested. */
const MISSING_GH: GhRun = () =>
  Promise.resolve({ isOk: false, reason: GH_MISSING });

/** `CONFIG_FILE` with one more member, as JSON text, such as `"style": 1`. */
function withMember(member: string): string {
  return CONFIG_FILE.replace("\n}", `,\n  ${member}\n}`);
}

afterEach(() => {
  vi.clearAllMocks();
});

/** Ask in the scratch repo, as a committing run that should ask. */
async function choose(
  overrides: Partial<Parameters<typeof chooseDisplayName>[0]["context"]> = {}
): ReturnType<typeof chooseDisplayName> {
  return chooseDisplayName({
    context: {
      displayName: undefined,
      repoRoot: repo.root,
      shouldAskDisplayName: true,
      shouldCommit: true,
      verifiedBy: ACTOR,
      ...overrides,
    },
    gh: MISSING_GH,
  });
}

/** Commit the config given in the file given. */
function commitConfig(params: {
  /** The file. @example "package.json" */
  fileName: string;

  /** Its text. @example `"[]"` */
  text: string;
}): void {
  repo.write(params.fileName, params.text);
  repo.commitAll("add config");
}

/** Read the `validate` the question was asked with. */
function readValidate(): (value: string | undefined) => unknown {
  const validate = vi.mocked(text).mock.calls[0]?.[0].validate;

  if (typeof validate !== "function") {
    throw new TypeError("The question was asked with no validate.");
  }

  return validate;
}

/** Read the first warning the run printed. */
function readWarning(): string {
  return String(vi.mocked(log.warn).mock.calls[0]?.[0]);
}

describe("chooseDisplayName", () => {
  test("asks nothing when the run says not to, and keeps its name", async () => {
    // Given - a run that has a name already
    const choice = await chooseDisplayName({
      context: {
        displayName: NAME,
        repoRoot: repo.root,
        shouldCommit: true,
        verifiedBy: ACTOR,
      },
      gh: MISSING_GH,
    });

    // Then - no question, and the run's name
    expect(text).not.toHaveBeenCalled();

    expect(choice).toStrictEqual({
      configEdit: undefined,
      messageLine: undefined,
      name: NAME,
    });
  });

  test("asks with git's name filled in, and saves the answer to package.json", async () => {
    // Given - the config in package.json, and an answer
    commitConfig({ fileName: "package.json", text: PACKAGE_JSON });
    vi.mocked(text).mockResolvedValue(`  ${NAME} `);

    // When - the signer is asked
    const choice = await choose();

    // Then - the question names the actor and the setting, prefilled
    expect(vi.mocked(text).mock.calls[0]?.[0]).toMatchObject({
      initialValue: "Test",
      message: `Your display name, shown beside ${ACTOR} in the records you verify and saved to \`okf.displayNames\` in package.json. Leave it empty to show ${ACTOR} only.`,
    });

    // Then - the trimmed name, saved in package.json's okf member
    expect(choice?.name).toBe(NAME);

    expect(choice?.messageLine).toBe(
      `- Show ${ACTOR} (${NAME}) in \`okf.displayNames\` in package.json`
    );

    expect(choice?.configEdit?.filePath).toBe("package.json");
    expect(choice?.configEdit?.originalText).toBe(PACKAGE_JSON);

    expect(JSON.parse(choice?.configEdit?.text ?? "")).toStrictEqual({
      name: "app",
      okf: {
        bundles: ["docs/decisions"],
        displayNames: { [ACTOR]: NAME },
        verifiedBy: ACTOR,
      },
    });
  });

  test("saves an empty answer to okf.config.json as username only", async () => {
    // Given - the config in okf.config.json, and an empty answer
    commitConfig({ fileName: "okf.config.json", text: CONFIG_FILE });
    vi.mocked(text).mockResolvedValue("   ");

    // When - the signer is asked
    const choice = await choose();

    // Then - no name, and null saved as a member of its own
    expect(choice?.name).toBeUndefined();

    expect(choice?.messageLine).toBe(
      `- Show ${ACTOR} by username only in \`displayNames\` in okf.config.json`
    );

    expect(choice?.configEdit?.text).toBe(
      `{\n  "bundles": ["docs/decisions"],\n  "verifiedBy": "${ACTOR}",\n  "displayNames": {\n    "${ACTOR}": null\n  }\n}\n`
    );
  });

  test("composes an answer typed decomposed", async () => {
    // Given - an answer with its accent typed as two characters
    commitConfig({ fileName: "okf.config.json", text: CONFIG_FILE });
    vi.mocked(text).mockResolvedValue("José");

    // When - the signer is asked
    const choice = await choose();

    // Then - the name is composed
    expect(choice?.name).toBe("José");
  });

  test("refuses an answer a record can't hold, and accepts an empty one", async () => {
    // Given - the question asked
    commitConfig({ fileName: "okf.config.json", text: CONFIG_FILE });
    vi.mocked(text).mockResolvedValue(NAME);
    await choose();

    // When - its validate reads some answers
    const validate = readValidate();

    // Then - only the one with a control character is refused
    expect(validate("Mo\u0007zart")).toBe(
      "A display name can't do that: it holds a character a name can't, such as a line break."
    );

    expect(validate(` ${NAME} `)).toBeUndefined();
    expect(validate("")).toBeUndefined();
    expect(validate(undefined)).toBeUndefined();
  });

  test("returns nothing when the signer cancels", async () => {
    // Given - a cancel at the question
    commitConfig({ fileName: "okf.config.json", text: CONFIG_FILE });
    vi.mocked(text).mockResolvedValue(CANCEL);

    // When - the signer is asked
    const choice = await choose();

    // Then - the run cancels
    expect(choice).toBeUndefined();
  });

  test.each([
    {
      answer: NAME,
      description: "a name",
      hint: `okf config displayNames set '${NAME}' --actor '${ACTOR}'`,
      name: NAME,
      verifiedBy: ACTOR,
    },
    {
      answer: "Ca$h `Mozart`",
      description: "a name a shell would expand",
      hint: `okf config displayNames set 'Ca$h \`Mozart\`' --actor '${ACTOR}'`,
      name: "Ca$h `Mozart`",
      verifiedBy: ACTOR,
    },
    {
      answer: "",
      description: "username only",
      hint: `okf config displayNames set --none --actor '${ACTOR}'`,
      name: undefined,
      verifiedBy: ACTOR,
    },
    {
      answer: NAME,
      description: "a name for a signer other than verifiedBy",
      hint: `okf config displayNames set '${NAME}' --actor 'human:someone-else'`,
      name: NAME,
      verifiedBy: "human:someone-else",
    },
  ])(
    "signs with $description but doesn't save it to a config with other changes",
    async ({ answer, hint, name, verifiedBy }) => {
      // Given - a committed config with another change not committed
      commitConfig({ fileName: "okf.config.json", text: CONFIG_FILE });
      repo.write("okf.config.json", withMember('"style": "block"'));
      vi.mocked(text).mockResolvedValue(answer);

      // When - the signer is asked
      const choice = await choose({ verifiedBy });

      // Then - the name signs, the config is left alone, and the fix is named
      expect(choice).toStrictEqual({
        configEdit: undefined,
        messageLine: undefined,
        name,
      });

      expect(log.warn).toHaveBeenCalledWith(
        `okf.config.json has other uncommitted changes, so the name isn't saved. To save it, run ${hint}`
      );
    }
  );

  test("doesn't ask when package.json is a symlink", async () => {
    // Given - package.json linking to a committed file beside it
    commitConfig({ fileName: "real.json", text: PACKAGE_JSON });
    rmSync(path.join(repo.root, "package.json"));
    symlinkSync("real.json", path.join(repo.root, "package.json"));

    // When - the run would ask
    const choice = await choose();

    // Then - no question, and a warning naming the link
    expect(text).not.toHaveBeenCalled();

    expect(readWarning()).toContain(
      `${NOT_ASKING}package.json is a symlink to `
    );

    expect(choice?.configEdit).toBeUndefined();
  });

  test("leaves an untracked config out of the commit too", async () => {
    // Given - a config git doesn't track yet
    repo.write("okf.config.json", CONFIG_FILE);
    vi.mocked(text).mockResolvedValue(NAME);

    // When - the signer is asked
    const choice = await choose();

    // Then - nothing is saved
    expect(choice?.configEdit).toBeUndefined();
    expect(choice?.name).toBe(NAME);
  });

  test("saves into a config with other changes when the run doesn't commit", async () => {
    // Given - an untracked config, and a run that commits nothing
    repo.write("okf.config.json", CONFIG_FILE);
    vi.mocked(text).mockResolvedValue(NAME);

    // When - the signer is asked
    const choice = await choose({ shouldCommit: false });

    // Then - the config is edited, for writing beside the records
    expect(choice?.configEdit?.filePath).toBe("okf.config.json");
  });

  test("plans no edit when the config already holds the answer", async () => {
    // Given - a config that gained the entry since the run read it
    commitConfig({
      fileName: "okf.config.json",
      text: withMember(`"displayNames": { "${ACTOR}": "${NAME}" }`),
    });

    vi.mocked(text).mockResolvedValue(NAME);

    // When - the signer is asked
    const choice = await choose();

    // Then - the name signs, and there's nothing to save
    expect(choice).toStrictEqual({
      configEdit: undefined,
      messageLine: undefined,
      name: NAME,
    });
  });

  test("doesn't ask, and warns, when there's no config to save to", async () => {
    // Given - no okf config at all

    // When - the run would ask
    const choice = await choose();

    // Then - no question, a warning, and no name
    expect(text).not.toHaveBeenCalled();

    expect(readWarning()).toContain(`${NOT_ASKING}No okf config yet`);

    expect(choice?.name).toBeUndefined();
  });

  test("doesn't ask when git won't stage the config", async () => {
    // Given - a config git ignores
    commitConfig({ fileName: ".gitignore", text: "okf.config.json\n" });
    repo.write("okf.config.json", CONFIG_FILE);

    // When - the run would ask
    const choice = await choose();

    // Then - no question, and a warning naming git's refusal
    expect(text).not.toHaveBeenCalled();

    expect(readWarning()).toContain(NOT_ASKING);
    expect(readWarning()).toContain("okf.config.json");

    expect(choice?.configEdit).toBeUndefined();
  });

  test("doesn't ask when git can't say whether the config changed", async () => {
    // Given - a config in a folder git doesn't track
    const folder = mkdtempSync(path.join(tmpdir(), "okf-tools-no-git-"));

    writeFileSync(path.join(folder, "okf.config.json"), CONFIG_FILE);

    try {
      // When - the run would ask there
      const choice = await choose({ repoRoot: folder });

      // Then - no question, and a warning naming git's failure
      expect(text).not.toHaveBeenCalled();

      expect(readWarning()).toContain(
        `${NOT_ASKING}Couldn't read git status for okf.config.json`
      );

      expect(choice?.name).toBeUndefined();
    } finally {
      rmSync(folder, { force: true, recursive: true });
    }
  });
});
