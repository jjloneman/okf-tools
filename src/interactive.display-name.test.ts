import { cancel, confirm, note, outro, text } from "@clack/prompts";
import { describe, expect, test, vi } from "vitest";

import { CANCEL } from "#test/clack";
import { useInteractiveRepo } from "#test/interactive";
import { VERIFIED_BY } from "#test/repo";

import { runInteractive } from "./interactive.ts";

vi.mock(import("@clack/prompts"), async (importOriginal) =>
  (await import("#test/clack")).mockClack(importOriginal)
);

// The real `gh` may be signed in on the test machine; these never run it.
vi.mock(import("./gh.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  createGhRunner: () => () =>
    Promise.resolve({ isOk: false, reason: "gh isn't installed." }),
}));

/** The scratch repo, and the context for both bundles in it. */
const { context, repo } = useInteractiveRepo();

/** The display name the signer types. */
const NAME = "Wolfgang Amadeus Mozart";

/** The okf config, in package.json, with no `displayNames` yet. */
const PACKAGE_JSON = `${JSON.stringify(
  {
    name: "app",
    okf: {
      bundles: ["docs/decisions", "docs/references"],
      verifiedBy: VERIFIED_BY,
    },
  },
  undefined,
  2
)}\n`;

/**
 * Commit the okf config, then answer the question with `answer`, or with
 * `CANCEL`, which is typed to fit any answer.
 */
function setUp(answer: string): void {
  repo.write("package.json", PACKAGE_JSON);
  repo.commitAll("add the okf config");
  vi.mocked(text).mockResolvedValue(answer);
}

describe("runInteractive's display name question", () => {
  test("asks, signs with the answer, and commits it with the records", async () => {
    // Given - a signer the config has no key for
    setUp(NAME);

    // When - running and accepting every prompt
    const code = await runInteractive(context({ shouldAskDisplayName: true }));

    // Then - the note listed the config, its line in the commit message
    expect(code).toBe(0);

    expect(note).toHaveBeenCalledWith(
      expect.stringContaining(
        `docs/decisions/a.md\ndocs/references/c.md\npackage.json\n\ndocs(okf):`
      ),
      "Files and commit message"
    );

    expect(repo.git("log", "-1", "--format=%B")).toContain(
      `- Show ${VERIFIED_BY} (${NAME}) in \`okf.displayNames\` in package.json`
    );

    // Then - one commit with the records and the config, counting records
    expect(
      repo.git("show", "--name-only", "--format=", "HEAD").trim().split("\n")
    ).toStrictEqual([
      "docs/decisions/a.md",
      "docs/references/c.md",
      "package.json",
    ]);

    expect(outro).toHaveBeenCalledWith(
      expect.stringMatching(/^Verified 2, committed [0-9a-f]+\.$/u)
    );

    // Then - the name in the records and the config
    expect(repo.read("docs/decisions/a.md")).toContain(NAME);

    expect(JSON.parse(repo.read("package.json"))).toMatchObject({
      okf: { displayNames: { [VERIFIED_BY]: NAME } },
    });

    expect(repo.git("status", "--porcelain")).toBe("");
  });

  test("changes nothing when the signer cancels the question", async () => {
    // Given - a cancel at the question
    setUp(CANCEL);

    // When - running
    const code = await runInteractive(context({ shouldAskDisplayName: true }));

    // Then - nothing asked after it, and nothing changed
    expect(code).toBe(0);
    expect(confirm).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledWith("Nothing changed.");
    expect(repo.git("status", "--porcelain")).toBe("");
  });

  test("writes nothing when the config changes while the prompt is open", async () => {
    // Given - someone edits the config before the signer confirms
    setUp(NAME);

    const edited = PACKAGE_JSON.replace('"app"', '"renamed"');

    vi.mocked(confirm).mockImplementation(() => {
      repo.write("package.json", edited);

      return Promise.resolve(true);
    });

    // When - running
    const code = await runInteractive(context({ shouldAskDisplayName: true }));

    // Then - the run fails, keeping that edit and the records as they were
    expect(code).toBe(1);

    expect(cancel).toHaveBeenCalledWith(
      "package.json changed on disk since it was read; nothing written."
    );

    expect(repo.read("package.json")).toBe(edited);
    expect(repo.git("status", "--porcelain")).toBe(" M package.json\n");
  });

  test("says the config keeps the name uncommitted when a hook rejects the commit", async () => {
    // Given - a hook that rejects the sign-off's commit
    setUp(NAME);
    repo.installFailingHook({ output: "rejected by the hook" });

    // When - running
    const code = await runInteractive(context({ shouldAskDisplayName: true }));

    // Then - the failure names the config left with the name
    expect(code).toBe(1);

    expect(cancel).toHaveBeenCalledWith(
      expect.stringContaining(
        "rejected by the hook\n\npackage.json keeps your display name uncommitted, and okf verify won't commit it again: commit it with the records."
      )
    );

    expect(JSON.parse(repo.read("package.json"))).toMatchObject({
      okf: { displayNames: { [VERIFIED_BY]: NAME } },
    });
  });

  test("writes the config beside the records, uncommitted, under --no-commit", async () => {
    // Given - a run that doesn't commit
    setUp("");

    // When - running
    const code = await runInteractive(
      context({ shouldAskDisplayName: true, shouldCommit: false })
    );

    // Then - null saved, nothing committed
    expect(code).toBe(0);

    expect(JSON.parse(repo.read("package.json"))).toMatchObject({
      okf: { displayNames: { [VERIFIED_BY]: null } },
    });

    expect(
      repo.git("status", "--porcelain").split("\n").filter(Boolean).sort()
    ).toStrictEqual([
      " M docs/decisions/a.md",
      " M docs/references/c.md",
      " M package.json",
    ]);
  });
});
