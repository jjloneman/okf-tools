import {
  chmodSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { useCli } from "#test/cli";
import { isRoot } from "#test/repo";

import { readConfigFiles } from "../config-files.ts";
import { readOkfConfig } from "../config.ts";
import { checkDisplayNames, findDisplayName } from "../display-names.ts";
import { EXIT_CODES } from "../exit-codes.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli("{}\n");

/** A `package.json` holding the okf config, its nested values on one line. */
const PACKAGE_CONFIG = `{
  "name": "x",
  "okf": {
    "bundles": ["docs/decisions"],
    "rules": { "tags-count": ["error", { "max": 10, "min": 5 }] },
    "verifiedBy": "human:jjloneman"
  }
}
`;

/** An `okf.config.json` with comments, tabs and CRLF line breaks. */
const CONFIG_FILE_TEXT = [
  "{",
  "\t// Who signs.",
  '\t"verifiedBy": "human:jjloneman",',
  '\t"displayNames": { "human:b": "B", "human:Jose\u0301": "José" }, // names',
  '\t"bundles": ["docs/decisions"]',
  "}",
  "",
].join("\r\n");

/** Read the repo's config as `okf verify` does. */
function readConfig(): ReturnType<typeof readOkfConfig> {
  return readOkfConfig(readConfigFiles(repo.root));
}

describe("run as okf config", () => {
  test("lists every setting from package.json", async () => {
    // Given - the config in package.json
    repo.write("package.json", PACKAGE_CONFIG);

    // When - listing it
    const code = await runOkf({ args: ["config", "list"] });

    // Then - every setting in order, unset ones marked
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);

    expect(infos).toStrictEqual([
      "[okf] The okf config is in the `okf` key of package.json:",
      '[okf]   bundles: ["docs/decisions"]',
      "[okf]   displayNames: not set",
      "[okf]   drafts: not set",
      "[okf]   exclude: not set",
      '[okf]   rules: {"tags-count":["error",{"max":10,"min":5}]}',
      "[okf]   signers: not set",
      "[okf]   skip: not set",
      "[okf]   style: not set",
      '[okf]   verifiedBy: "human:jjloneman"',
    ]);
  });

  test("lists a config verify refuses, escaping what can't reach a terminal", async () => {
    // Given - okf.config.json with a bad value and a key okf-tools doesn't take
    repo.write(
      "okf.config.json",
      '{ "$schema": "s", "drafts": "maybe\\u202e", "extra\\u009b": 1 }\n'
    );

    // When - listing it
    const code = await runOkf({ args: ["config", "list"] });

    // Then - each value shown escaped, the other key marked
    expect(code).toBe(EXIT_CODES.ok);
    expect(infos).toContain('[okf]   drafts: "maybe\\u202e"');
    expect(infos.at(-1)).toBe('[okf]   "extra\\u009b": 1 (not an okf setting)');
    expect(infos[0]).toBe("[okf] The okf config is in okf.config.json:");
  });

  test("says to run okf init --bundle when there's no config to list", async () => {
    // Given/When - a repo with no config
    const code = await runOkf({ args: ["config", "list"] });

    // Then - it says how to make one, and nothing failed
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos).toStrictEqual([
      "[okf] No okf config yet: neither okf.config.json nor the `okf` key of package.json holds one. To write the config, run okf init --bundle <dir>, naming the folder that holds the records.",
    ]);
  });

  test("writes a config when the no-config hint is followed", async () => {
    // Given - no config, and a folder of records
    repo.write("docs/decisions/.gitkeep", "");

    /*
     * When - running okf init as the hint says, then listing the config.
     * - `--no-git-config` leaves the scratch clone's git config alone, since
     *   the hint is about the okf config, not the merge driver.
     */
    const initCode = await runOkf({
      args: ["init", "--no-git-config", "--bundle", "docs/decisions"],
    });
    infos.length = 0;
    const listCode = await runOkf({ args: ["config", "list"] });

    // Then - okf init worked, and the config names the bundle
    expect(errors).toStrictEqual([]);
    expect(initCode).toBe(EXIT_CODES.ok);
    expect(listCode).toBe(EXIT_CODES.ok);
    expect(infos).toContain('[okf]   bundles: ["docs/decisions"]');
  });

  test("fails to list a config in both files", async () => {
    // Given - settings in both files
    repo.write("package.json", PACKAGE_CONFIG);
    repo.write("okf.config.json", "{}\n");

    // When - listing them
    const code = await runOkf({ args: ["config", "list"] });

    // Then - the reason
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      "[okf] Both okf.config.json and the `okf` key of package.json hold okf settings; keep one.",
    ]);
  });

  test("sets the signer's name in package.json, rewriting the okf key", async () => {
    // Given - the config in package.json
    repo.write("package.json", PACKAGE_CONFIG);

    // When - setting the signer's name
    const code = await runOkf({
      args: ["config", "displayNames", "set", "Wolfgang Amadeus Mozart"],
    });

    // Then - the name, said and written, the okf key one key per line
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos).toStrictEqual([
      "[okf] `okf.displayNames` in package.json now shows human:jjloneman (Wolfgang Amadeus Mozart). Updated package.json; nothing is committed.",
    ]);

    expect(repo.read("package.json")).toBe(`{
  "name": "x",
  "okf": {
    "bundles": ["docs/decisions"],
    "rules": {
      "tags-count": [
        "error",
        {
          "max": 10,
          "min": 5
        }
      ]
    },
    "verifiedBy": "human:jjloneman",
    "displayNames": {
      "human:jjloneman": "Wolfgang Amadeus Mozart"
    }
  }
}
`);
  });

  test("edits only displayNames in okf.config.json, in place", async () => {
    // Given - an entry typed decomposed, in a file with comments and CRLF
    repo.write("okf.config.json", CONFIG_FILE_TEXT);

    // When - naming that actor, typed composed
    const code = await runOkf({
      args: [
        "config",
        "displayNames",
        "set",
        "Jose\u0301 B",
        "--actor",
        "human:José",
      ],
    });

    // Then - the entry replaced in place, composed, and every other byte kept
    expect(code).toBe(EXIT_CODES.ok);

    expect(repo.read("okf.config.json")).toBe(
      CONFIG_FILE_TEXT.replace(
        '{ "human:b": "B", "human:Jose\u0301": "José" }',
        '{\r\n\t\t"human:b": "B",\r\n\t\t"human:José": "José B"\r\n\t}'
      )
    );
  });

  test("records an actor shown by username only, then removes it", async () => {
    // Given - okf.config.json with one entry
    repo.write(
      "okf.config.json",
      '{\n  "verifiedBy": "human:jjloneman",\n  "displayNames": { "human:b": "B" }\n}\n'
    );

    // When - giving the signer no name, then removing both entries
    const none = await runOkf({
      args: ["config", "displayNames", "set", "--none"],
    });
    const config = readConfig();
    const removed = await runOkf({
      args: ["config", "displayNames", "remove"],
    });
    const last = await runOkf({
      args: ["config", "displayNames", "remove", "--actor", "human:b"],
    });

    // Then - null recorded, then each entry gone, the map left empty
    expect([none, removed, last]).toStrictEqual([0, 0, 0]);

    expect(config).toMatchObject({
      config: { displayNames: { "human:b": "B", "human:jjloneman": null } },
    });

    expect(infos).toStrictEqual([
      '[okf] `displayNames` in okf.config.json now shows "human:jjloneman" by username only. Updated okf.config.json; nothing is committed.',
      '[okf] Removed "human:jjloneman" from `displayNames` in okf.config.json. Updated okf.config.json; nothing is committed.',
      '[okf] Removed "human:b" from `displayNames` in okf.config.json. Updated okf.config.json; nothing is committed.',
    ]);

    expect(repo.read("okf.config.json")).toBe(
      '{\n  "verifiedBy": "human:jjloneman",\n  "displayNames": {}\n}\n'
    );
  });

  test("writes nothing when the name or entry is already as asked", async () => {
    // Given - the signer already named
    const text =
      '{\n  "verifiedBy": "human:jjloneman",\n  "displayNames": { "human:jjloneman": "J" }\n}\n';

    repo.write("okf.config.json", text);

    // When - setting the same name, and removing an actor with no entry
    const same = await runOkf({
      args: ["config", "displayNames", "set", "J"],
    });
    const missing = await runOkf({
      args: ["config", "displayNames", "remove", "--actor", "human:b"],
    });

    // Then - each says so, and the file is as it was
    expect([same, missing]).toStrictEqual([0, 0]);

    expect(infos).toStrictEqual([
      '[okf] `displayNames` in okf.config.json already gives "human:jjloneman" that; nothing to change.',
      '[okf] `displayNames` in okf.config.json has no entry for "human:b"; nothing to remove.',
    ]);

    expect(repo.read("okf.config.json")).toBe(text);
  });

  test.each([
    {
      args: ["set", ""],
      description: "a blank name",
      error:
        "A display name can't be blank; pass --none for an actor shown by username only.",
    },
    {
      args: ["set", " J"],
      description: "a name with white space at its start",
      error:
        '" J" can\'t be a display name: it starts or ends with white space.',
    },
    {
      args: ["set", "J\u202e"],
      description: "a name with a bidirectional override",
      error:
        "\"J\\u202e\" can't be a display name: it holds a character a name can't, such as a line break.",
    },
    {
      args: ["set", "J", "--actor", "bob"],
      description: "an actor with no scheme",
      error:
        '"bob" isn\'t an actor a record can hold, such as human:jjloneman.',
    },
  ])("refuses $description, writing nothing", async ({ args, error }) => {
    // Given - okf.config.json naming the signer
    const text = '{ "verifiedBy": "human:jjloneman" }\n';

    repo.write("okf.config.json", text);

    // When - setting it
    const code = await runOkf({ args: ["config", "displayNames", ...args] });

    // Then - the reason, and the file as it was
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toStrictEqual([`[okf] ${error}`]);
    expect(repo.read("okf.config.json")).toBe(text);
  });

  test("refuses to name an actor written with a name, but removes its entry", async () => {
    // Given - the signer set in the old form, with an entry under it
    const text =
      '{ "verifiedBy": "human:ana (Ana Lima)", "displayNames": { "human:ana (Ana Lima)": "Ana", "human:bo (Bo)": "Bo" } }\n';

    repo.write("okf.config.json", text);

    // When - naming the signer, and another actor in the old form
    const codes = [
      await runOkf({ args: ["config", "displayNames", "set", "Ana"] }),
      await runOkf({
        args: [
          "config",
          "displayNames",
          "set",
          "Bo",
          "--actor",
          "human:bo (Bo)",
        ],
      }),
    ];
    const written = repo.read("okf.config.json");

    // When - removing both entries
    const removed = [
      await runOkf({ args: ["config", "displayNames", "remove"] }),
      await runOkf({
        args: ["config", "displayNames", "remove", "--actor", "human:bo (Bo)"],
      }),
    ];

    // Then - each name refused, writing nothing, and each entry removed
    expect([...codes, ...removed]).toStrictEqual([1, 1, 0, 0]);
    expect(written).toBe(text);

    expect(errors).toStrictEqual([
      `[okf] "human:ana (Ana Lima)" writes a name after the actor, so it can't be a key in displayNames. Pass --actor 'human:ana' to name the plain actor. To move names already in records, run okf migrate-names.`,
      `[okf] "human:bo (Bo)" writes a name after the actor, so it can't be a key in displayNames. Pass --actor 'human:bo' to name the plain actor. To move names already in records, run okf migrate-names.`,
    ]);

    expect(readConfig()).toMatchObject({ config: { displayNames: {} } });
  });

  test("accepts exactly the names and actors okf verify's rule accepts", async () => {
    // Given - names and actors at the rule's edges
    const cases = [
      { actor: "human:a", name: "A" },
      { actor: "human:a", name: "" },
      { actor: "human:a", name: "A\t" },
      { actor: "human:a", name: "A\u2028B" },
      { actor: "human:a", name: "Jose\u0301" },
      { actor: "human:Jose\u0301", name: "J" },
      { actor: "a", name: "A" },
      { actor: "claude-code/1.0", name: "Claude" },
    ];

    for (const { actor, name } of cases) {
      repo.write("okf.config.json", "{}\n");

      // When - setting each
      const code = await runOkf({
        args: ["config", "displayNames", "set", name, "--actor", actor],
      });

      // Then - it worked exactly when the rule accepts the map, which reads
      // back
      const isAccepted = checkDisplayNames({
        source: "okf.config.json",
        value: { [actor]: name },
      }).isOk;

      const config = readConfig();

      expect({
        name:
          config.isOk &&
          findDisplayName({
            actor,
            displayNames: config.config.displayNames ?? {},
          }),
        wasWritten: code === EXIT_CODES.ok,
      }).toStrictEqual({
        name: isAccepted ? name.normalize("NFC") : undefined,
        wasWritten: isAccepted,
      });
    }
  });

  test("needs an actor when verifiedBy isn't set", async () => {
    // Given - a config with no signer
    repo.write("okf.config.json", "{}\n");

    // When - setting a name with no --actor
    const code = await runOkf({
      args: ["config", "displayNames", "set", "J"],
    });

    // Then - it names both ways to give one
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      "[okf] No actor to name: pass --actor <actor>, or set `verifiedBy` in okf.config.json.",
    ]);
  });

  test.each([
    {
      description: "a config verify refuses",
      error:
        '[okf] `okf.displayNames` in package.json gives "human:a" a value that isn\'t a name or null. Fix it by hand, then run okf config again.',
      files: {
        "package.json": '{ "okf": { "displayNames": { "human:a": 1 } } }\n',
      },
    },
    {
      description: "a config in both files",
      error:
        "[okf] Both okf.config.json and the `okf` key of package.json hold okf settings; keep one. Fix it by hand, then run okf config again.",
      files: { "okf.config.json": "{}\n", "package.json": PACKAGE_CONFIG },
    },
    {
      description: "no config",
      error:
        "[okf] No okf config yet: neither okf.config.json nor the `okf` key of package.json holds one. To write the config, run okf init --bundle <dir>, naming the folder that holds the records.",
      files: {},
    },
  ])("refuses an edit with $description", async ({ error, files }) => {
    // Given - the files
    for (const [filePath, text] of Object.entries(files)) {
      repo.write(filePath, text);
    }

    // When - removing an entry
    const code = await runOkf({
      args: ["config", "displayNames", "remove", "--actor", "human:a"],
    });

    // Then - the reason
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toStrictEqual([error]);
  });

  test("refuses a package.json linked from outside the repo", async () => {
    // Given - package.json a symlink to a file outside the repo
    const outside = mkdtempSync(path.join(tmpdir(), "okf-config-"));

    try {
      writeFileSync(path.join(outside, "package.json"), "{}\n");
      rmSync(path.join(repo.root, "package.json"));

      symlinkSync(
        path.join(outside, "package.json"),
        path.join(repo.root, "package.json")
      );

      // When - editing
      const code = await runOkf({
        args: ["config", "displayNames", "set", "J", "--actor", "human:a"],
      });

      // Then - refused, in words that fit any command
      expect(code).toBe(EXIT_CODES.failure);

      expect(errors).toStrictEqual([
        expect.stringMatching(
          /outside the repo; okf writes only inside it\.$/u
        ),
      ]);
    } finally {
      rmSync(outside, { force: true, recursive: true });
    }
  });

  test.skipIf(isRoot)("says when the file can't be written", async () => {
    // Given - a read-only okf.config.json
    repo.write("okf.config.json", '{ "verifiedBy": "human:jjloneman" }\n');
    chmodSync(path.join(repo.root, "okf.config.json"), 0o444);

    // When - setting a name
    const code = await runOkf({
      args: ["config", "displayNames", "set", "J"],
    });

    // Then - the failure, and how to recover
    expect(code).toBe(EXIT_CODES.failure);

    const failure = String.raw`^\[okf\] Couldn't write okf\.config\.json: `;
    const reason = String.raw`.*EACCES.* `;
    const partial = String.raw`If it was written in part, `;
    const restore = String.raw`restore it from git before running again\.$`;

    expect(errors).toStrictEqual([
      expect.stringMatching(
        new RegExp(`${failure}${reason}${partial}${restore}`, "u")
      ),
    ]);
  });

  test("fails outside a repo", async () => {
    // Given - a folder no repo holds
    const folder = mkdtempSync(path.join(tmpdir(), "okf-config-"));

    try {
      // When - listing
      const code = await runOkf({ args: ["config", "list"], cwd: folder });

      // Then - git's reason
      expect(code).toBe(EXIT_CODES.failure);

      expect(errors).toStrictEqual([
        expect.stringMatching(/^\[okf\] Couldn't find the repo root:/u),
      ]);
    } finally {
      rmSync(folder, { force: true, recursive: true });
    }
  });

  test("prints its usage for --help and after a usage error", async () => {
    // Given/When - asking for help, then naming no subcommand
    const help = await runOkf({ args: ["config", "--help"] });
    const bare = await runOkf({ args: ["config"] });

    // Then - the usage, then the problem with it
    expect([help, bare]).toStrictEqual([0, 1]);
    expect(infos[0]).toMatch(/^\[okf\] usage: okf config list/u);

    expect(errors[0]).toMatch(
      /^\[okf\] Name a subcommand: list, or a setting such as displayNames\./u
    );
  });
});
