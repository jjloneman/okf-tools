import { chmodSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { useCli } from "#test/cli";
import { record } from "#test/repo";

import { EXIT_CODES } from "../exit-codes.ts";

/** The signer, plain. */
const ACTOR = "human:ana-lima";

/** The time every fabricated sign-off holds. */
const AT = "2026-12-02T10:00:00Z";

/** The signer, in the old form. */
const NAMED = `${ACTOR} (Ana Lima)`;

/** How the no-bundles reason opens, as the command words it. */
const NO_BUNDLES = String.raw`^\[okf\] No bundles: set `;

/** The reason's `package.json` setting, after any path. */
const PACKAGE_SETTING = String.raw`\x60okf\.bundles\x60 in \S+/package\.json\.$`;

/** The reason's `okf.config.json` setting, after any path. */
const CONFIG_FILE_SETTING = [
  String.raw`\x60bundles\x60 in `,
  String.raw`\S+/okf\.config\.json, or `,
].join("");

/** What the output says after any change, as the command words it. */
const OPEN_WORK =
  "[okf] Run it when no open pull request changes a record and no record is ticked on the dashboard: a branch that edits a record and merges after the move sets that record back to draft, and a tick signs a record only as it was ticked.";

/** What the output says when `signers` changes, as the command words it. */
const SIGNERS_NOTE =
  "[okf] A sign-off from GitHub reads signers from the default branch, so it uses the old actors until this change merges.";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli(
  JSON.stringify({
    okf: {
      bundles: ["kb"],
      signers: { ana: NAMED },
      verifiedBy: NAMED,
    },
  })
);

/** A record signed off by the given `by` at `AT`. */
function signedRecord(by: string): string {
  return record([
    "type: Decision",
    "verified:",
    `  - { by: "${by}", at: "${AT}" }`,
  ]);
}

/** The record `signedRecord(NAMED)` becomes once moved. */
const MOVED_RECORD = record([
  "type: Decision",
  "verified:",
  `  - { by: "${ACTOR}", at: "${AT}", x-okf-display-name: "Ana Lima" }`,
]);

/** Run `okf migrate-names` with the given arguments. */
function runMigrateNames(args: string[]): Promise<number> {
  return runOkf({ args: ["migrate-names", ...args] });
}

/** Write two records signed off in the old form. */
function writeNamedRecords(): void {
  repo.write("kb/a.md", signedRecord(NAMED));
  repo.write("kb/b.md", signedRecord(NAMED));
}

describe("run as okf migrate-names", () => {
  test("prints its usage for --help", async () => {
    // When - asking for help
    const code = await runMigrateNames(["--help"]);

    // Then - its own usage on stdout
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos.join("\n")).toContain(
      "[okf] usage: okf migrate-names [options]"
    );

    expect(errors).toStrictEqual([]);
  });

  test("prints why and its usage when given a path", async () => {
    // When - passing a record's path
    const code = await runMigrateNames(["kb/a.md"]);

    // Then - a usage error, with the usage
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors.join("\n")).toMatch(
      /okf migrate-names takes no paths[\s\S]*usage: okf migrate-names/u
    );
  });

  test("prints each change as a diff and writes nothing", async () => {
    // Given - two records signed off in the old form
    writeNamedRecords();

    const packageJson = repo.read("package.json");

    // When - a dry run
    const code = await runMigrateNames([]);

    // Then - a diff of the config and each record, and nothing written
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);

    const printed = infos.join("\n");

    expect(printed).toContain(`-  - { by: "${NAMED}", at: "${AT}" }`);

    expect(printed).toContain(
      `+  - { by: "${ACTOR}", at: "${AT}", x-okf-display-name: "Ana Lima" }`
    );

    expect(printed).toContain('"displayNames":{"human:ana-lima":"Ana Lima"}');

    expect(infos.slice(-3)).toStrictEqual([
      "[okf] Would move 2 names in 2 records, changing those records and package.json; run okf migrate-names --write to apply it.",
      OPEN_WORK,
      SIGNERS_NOTE,
    ]);

    expect(repo.read("kb/a.md")).toBe(signedRecord(NAMED));
    expect(repo.read("package.json")).toBe(packageJson);
  });

  test("writes the records and the config under --write", async () => {
    // Given - two records signed off in the old form
    writeNamedRecords();

    // When - writing the move
    const code = await runMigrateNames(["--write"]);

    // Then - both records moved, the config's actors plain, the name added
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);

    expect(infos).toStrictEqual([
      "[okf] Moved 2 names in 2 records, changing those records and package.json; nothing is committed.",
      OPEN_WORK,
      SIGNERS_NOTE,
    ]);

    expect(repo.read("kb/a.md")).toBe(MOVED_RECORD);
    expect(repo.read("kb/b.md")).toBe(MOVED_RECORD);

    expect(JSON.parse(repo.read("package.json"))).toStrictEqual({
      okf: {
        bundles: ["kb"],
        displayNames: { [ACTOR]: "Ana Lima" },
        signers: { ana: ACTOR },
        verifiedBy: ACTOR,
      },
    });

    expect(repo.git("rev-list", "--count", "HEAD")).toBe("1\n");
  });

  test("says there's nothing to move a second time", async () => {
    // Given - the move written once
    writeNamedRecords();
    await runMigrateNames(["--write"]);
    infos.length = 0;

    // When - running it again
    const code = await runMigrateNames(["--write"]);

    // Then - nothing to move
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos).toStrictEqual([
      "[okf] Nothing to move: no verified event or setting writes a name after its actor.",
    ]);
  });

  test("names only the config when no record holds the old form", async () => {
    // Given - no record, the config's actors in the old form
    repo.write("kb/index.md", "# KB\n");

    // When - writing the move
    const code = await runMigrateNames(["--write"]);

    // Then - the config alone, named
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos).toStrictEqual([
      "[okf] Moved the names in package.json; nothing is committed.",
      OPEN_WORK,
      SIGNERS_NOTE,
    ]);
  });

  test("moves one record's name alone, with no config change", async () => {
    // Given - a config already plain and naming the signer
    repo.write(
      "package.json",
      JSON.stringify({
        okf: {
          bundles: ["kb"],
          displayNames: { [ACTOR]: "Ana Lima" },
          verifiedBy: ACTOR,
        },
      })
    );

    repo.write("kb/a.md", signedRecord(NAMED));

    // When - writing the move
    const code = await runMigrateNames(["--write"]);

    // Then - one name in one record, no signers note
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos).toStrictEqual([
      "[okf] Moved 1 name in 1 record, changing those records; nothing is committed.",
      OPEN_WORK,
    ]);

    expect(repo.read("kb/a.md")).toBe(MOVED_RECORD);
  });

  test("writes what it can and fails on what it leaves", async () => {
    // Given - a record in the old form, and one whose by isn't an actor
    repo.write("kb/a.md", signedRecord(NAMED));
    repo.write("kb/b.md", signedRecord("Ana Lima"));

    // When - writing the move
    const code = await runMigrateNames(["--write"]);

    // Then - the stray left on stderr, the rest moved, exit 1
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      `[okf] Left: kb/b.md: verified[0].by "Ana Lima" isn't an actor okf check accepts, such as human:<id>; fix it by hand.`,
    ]);

    expect(repo.read("kb/a.md")).toBe(MOVED_RECORD);
  });

  test("fails with nothing to move when it leaves everything", async () => {
    // Given - the signer written with two names
    repo.write("kb/a.md", signedRecord(`${ACTOR} (Ana L.)`));

    // When - writing the move
    const code = await runMigrateNames(["--write"]);

    // Then - why, nothing moved, exit 1
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors[0]).toMatch(/^\[okf\] Left: human:ana-lima is written/u);

    expect(infos).toStrictEqual([
      "[okf] Nothing to move: no verified event or setting writes a name after its actor.",
    ]);

    expect(repo.read("kb/a.md")).toBe(signedRecord(`${ACTOR} (Ana L.)`));
  });

  test("moves no name when a record can't be read", async () => {
    // Given - a record in the old form, and one that isn't valid YAML
    repo.write("kb/a.md", signedRecord(NAMED));
    repo.write("kb/b.md", "---\ntype: [Decision\n---\n");

    // When - writing the move
    const code = await runMigrateNames(["--write"]);

    // Then - the record blocks the run, nothing written
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors[0]).toMatch(/^\[okf\] Blocked: kb\/b\.md/u);

    expect(errors.at(-1)).toBe(
      "[okf] No names were moved, since a record that can't be read could hold one."
    );

    expect(repo.read("kb/a.md")).toBe(signedRecord(NAMED));
  });

  test("says why when a file can't be written", async () => {
    // Given - a record in the old form that can't be written
    repo.write("kb/a.md", signedRecord(NAMED));
    chmodSync(path.join(repo.root, "kb/a.md"), 0o444);

    try {
      // When - writing the move
      const code = await runMigrateNames(["--write"]);

      // Then - why, and the config restored
      expect(code).toBe(EXIT_CODES.failure);
      expect(errors.join("\n")).toContain("Couldn't write kb/a.md");
      expect(repo.git("status", "--porcelain")).toBe("?? kb/\n");
    } finally {
      chmodSync(path.join(repo.root, "kb/a.md"), 0o644);
    }
  });

  test.each([
    {
      description: "no config",
      packageJson: "{}\n",
      reason: new RegExp(
        `${NO_BUNDLES}${CONFIG_FILE_SETTING}${PACKAGE_SETTING}`,
        "u"
      ),
    },
    {
      description: "a config with no bundles",
      packageJson: '{ "okf": {} }\n',
      reason: new RegExp(`${NO_BUNDLES}${PACKAGE_SETTING}`, "u"),
    },
  ])(
    "says to set bundles, not to pass --bundle, with $description",
    async ({ packageJson, reason }) => {
      // Given - a package.json that names no bundles
      repo.write("package.json", packageJson);

      // When - running it
      const code = await runMigrateNames([]);

      // Then - the setting to add, no flag it doesn't take, and exit 1
      expect(code).toBe(EXIT_CODES.failure);
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatch(reason);
      expect(infos).toStrictEqual([]);
    }
  );
});
