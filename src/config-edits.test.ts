import { chmodSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { useCli } from "#test/cli";
import { isRoot } from "#test/repo";

import { readConfigFiles } from "./config-files.ts";
import { readOkfConfig } from "./config.ts";
import { EXIT_CODES } from "./exit-codes.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli("{}\n");

/** A signer's actor written with a name after it, the old form. */
const NAMED_ACTOR = "human:ana (Ana Lima)";

/** Why `NAMED_ACTOR` is refused, and how to name the signer instead. */
const NAMED_ACTOR_REFUSAL = `"human:ana (Ana Lima)" writes a name after the actor, which okf check --strict fails in a record. Use "human:ana", and save the name with: okf config displayNames set --actor 'human:ana' 'Ana Lima'. To move names already in records, run okf migrate-names.`;

/** A file mode anyone can read and no one can write, in octal. */
const READ_ONLY = 0o444;

/** What every write ends with. */
const UPDATED = "Updated okf.config.json; nothing is committed.";

/** Read the repo's settings as `okf verify` checks them. */
function readSettings(): Readonly<Record<string, unknown>> {
  const read = readOkfConfig(readConfigFiles(repo.root));

  expect(read.isOk).toBe(true);

  return read.isOk ? read.block : {};
}

/** Run `okf config` with the words after it, from a folder in the repo. */
function runConfig(args: string[], folder = "."): Promise<number> {
  return runOkf({
    args: ["config", ...args],
    cwd: path.join(repo.root, folder),
  });
}

/** Write `okf.config.json` with the settings given, one per line. */
function writeConfig(settings: Readonly<Record<string, unknown>>): string {
  const text = `${JSON.stringify(settings, undefined, 2)}\n`;

  repo.write("okf.config.json", text);

  return text;
}

describe("okf config bundles", () => {
  test("adds a folder from a subfolder, stored from the repo root", async () => {
    // Given - one bundle, and another folder under docs
    writeConfig({ bundles: ["docs/decisions"] });
    repo.write("docs/references/a.md", "# A\n");

    // When - adding it from docs, then again from the root, spelled another way
    const added = await runConfig(["bundles", "add", "references"], "docs");
    const again = await runConfig(["bundles", "add", "./docs/references/"]);

    // Then - stored once, from the root, with a reminder to run okf init
    expect([added, again]).toStrictEqual([EXIT_CODES.ok, EXIT_CODES.ok]);
    expect(errors).toStrictEqual([]);

    expect(readSettings().bundles).toStrictEqual([
      "docs/decisions",
      "docs/references",
    ]);

    expect(infos).toStrictEqual([
      `[okf] Added "docs/references" to \`bundles\` in okf.config.json. Run okf init to update the okf lines in .gitattributes. ${UPDATED}`,
      '[okf] `bundles` in okf.config.json already lists "docs/references"; nothing to add.',
    ]);
  });

  test("adds the repo root as .", async () => {
    // Given - a config with no bundles
    writeConfig({ verifiedBy: "human:a" });

    // When - adding the root
    const code = await runConfig(["bundles", "add", "."]);

    // Then - stored as .
    expect(code).toBe(EXIT_CODES.ok);
    expect(readSettings().bundles).toStrictEqual(["."]);
  });

  test("refuses a folder that's missing or outside the repo", async () => {
    // Given - a config
    const text = writeConfig({ bundles: ["docs"] });

    // When - adding a missing folder, then one outside
    const missing = await runConfig(["bundles", "add", "notes"]);
    const outside = await runConfig(["bundles", "add", ".."]);

    // Then - both refused, the file as it was
    expect([missing, outside]).toStrictEqual([
      EXIT_CODES.failure,
      EXIT_CODES.failure,
    ]);

    expect(errors).toStrictEqual([
      `[okf] No bundle directory at ${path.join(repo.root, "notes")}.`,
      `[okf] ${path.dirname(repo.root)} is outside the repo at ${repo.root}.`,
    ]);

    expect(repo.read("okf.config.json")).toBe(text);
  });

  test("removes a folder by its path, even once it's gone", async () => {
    // Given - two bundles, one gone, and skip leaving .gitattributes alone
    writeConfig({
      bundles: ["docs/decisions", "docs/old"],
      skip: ["merge-driver"],
    });

    repo.write("docs/decisions/a.md", "# A\n");

    // When - removing one from a subfolder, then one not listed
    const removed = await runConfig(["bundles", "remove", "old/"], "docs");
    const absent = await runConfig(["bundles", "remove", "docs/new"]);

    // Then - one removed, no reminder to run okf init, and nothing else
    expect([removed, absent]).toStrictEqual([EXIT_CODES.ok, EXIT_CODES.ok]);
    expect(readSettings().bundles).toStrictEqual(["docs/decisions"]);

    expect(infos).toStrictEqual([
      `[okf] Removed "docs/old" from \`bundles\` in okf.config.json. ${UPDATED}`,
      '[okf] `bundles` in okf.config.json doesn\'t list "docs/new"; nothing to remove.',
    ]);
  });

  test("keeps the last bundle, and refuses a path outside the repo", async () => {
    // Given - one bundle
    const text = writeConfig({ bundles: ["docs"] });

    // When - removing it, then a path outside the repo
    const last = await runConfig(["bundles", "remove", "docs"]);
    const outside = await runConfig(["bundles", "remove", "/elsewhere"]);

    // Then - both refused, the file as it was
    expect([last, outside]).toStrictEqual([
      EXIT_CODES.failure,
      EXIT_CODES.failure,
    ]);

    expect(errors).toStrictEqual([
      '[okf] "docs" is the only bundle in `bundles` in okf.config.json; add another before removing it, since okf needs one.',
      `[okf] /elsewhere is outside the repo at ${repo.root}.`,
    ]);

    expect(repo.read("okf.config.json")).toBe(text);
  });
});

describe("okf config exclude", () => {
  test("adds and removes a glob, as typed", async () => {
    // Given - no exclude yet
    writeConfig({ bundles: ["docs"] });

    // When - adding a glob twice, removing it, then removing it again
    const codes = [
      await runConfig(["exclude", "add", "drafts/**"]),
      await runConfig(["exclude", "add", "drafts/**"]),
      await runConfig(["exclude", "remove", "drafts/**"]),
      await runConfig(["exclude", "remove", "drafts/**"]),
    ];

    // Then - added once, removed once, the list left empty
    expect(codes).toStrictEqual([0, 0, 0, 0]);
    expect(readSettings().exclude).toStrictEqual([]);

    expect(infos).toStrictEqual([
      `[okf] Added "drafts/**" to \`exclude\` in okf.config.json. ${UPDATED}`,
      '[okf] `exclude` in okf.config.json already lists "drafts/**"; nothing to add.',
      `[okf] Removed "drafts/**" from \`exclude\` in okf.config.json. ${UPDATED}`,
      '[okf] `exclude` in okf.config.json doesn\'t list "drafts/**"; nothing to remove.',
    ]);
  });

  test("refuses a glob okf verify would refuse, writing nothing", async () => {
    // Given - a config
    const text = writeConfig({ bundles: ["docs"] });

    // When - adding a glob that can't match
    const code = await runConfig(["exclude", "add", "/drafts/"]);

    // Then - the reader's message, the file as it was
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("`exclude` in okf.config.json");
    expect(repo.read("okf.config.json")).toBe(text);
  });
});

describe("okf config signers", () => {
  test("adds a login, composed, and matches it again whatever its case", async () => {
    // Given - no signers yet
    writeConfig({ bundles: ["docs"] });

    // When - adding a login, then the same login and actor in another case
    const added = await runConfig(["signers", "add", "jose", "human:José"]);
    const again = await runConfig(["signers", "add", "JOSE", "human:José"]);

    // Then - stored once, composed
    expect([added, again]).toStrictEqual([EXIT_CODES.ok, EXIT_CODES.ok]);
    expect(readSettings().signers).toStrictEqual({ jose: "human:José" });

    expect(infos).toStrictEqual([
      `[okf] \`signers\` in okf.config.json now lets jose sign off as "human:José". A sign-off on GitHub reads it from the default branch, so it counts there once this is merged. ${UPDATED}`,
      '[okf] `signers` in okf.config.json already lets jose sign off as "human:José"; nothing to change.',
    ]);
  });

  test("refuses a bad login or actor, or a login mapped to another actor", async () => {
    // Given - one signer
    const text = writeConfig({ signers: { jose: "human:jose" } });

    // When - adding a bad login, a bad actor, and the login with another actor
    const codes = [
      await runConfig(["signers", "add", "jo--se", "human:a"]),
      await runConfig(["signers", "add", "ana", "ana"]),
      await runConfig(["signers", "add", "Jose", "human:other"]),
    ];

    // Then - each refused, naming its fault, the file as it was
    expect(codes).toStrictEqual([1, 1, 1]);

    expect(errors).toStrictEqual([
      '[okf] "jo--se" isn\'t a GitHub login: up to 39 letters, digits and single hyphens, with no hyphen first or last, and an optional _shortcode suffix.',
      '[okf] "ana" isn\'t an actor a record can hold, such as human:jjloneman.',
      '[okf] `signers` in okf.config.json already lets jose sign off as "human:jose"; run okf config signers remove jose first to change it.',
    ]);

    expect(repo.read("okf.config.json")).toBe(text);
  });

  test("refuses an actor written with a name, even one already listed", async () => {
    // Given - a signer listed in the old form
    const text = writeConfig({ signers: { ana: NAMED_ACTOR } });

    // When - adding a login with an actor in the old form, then the same one
    const codes = [
      await runConfig(["signers", "add", "bo", "human:bo (Bo Li)"]),
      await runConfig(["signers", "add", "ana", NAMED_ACTOR]),
    ];

    // Then - both refused, naming the plain actor, the file as it was
    expect(codes).toStrictEqual([1, 1]);

    expect(errors).toStrictEqual([
      `[okf] "human:bo (Bo Li)" writes a name after the actor, which okf check --strict fails in a record. Use "human:bo", and save the name with: okf config displayNames set --actor 'human:bo' 'Bo Li'. To move names already in records, run okf migrate-names.`,
      `[okf] ${NAMED_ACTOR_REFUSAL}`,
    ]);

    expect(repo.read("okf.config.json")).toBe(text);
  });

  test("removes a login whatever its case, in package.json", async () => {
    // Given - two signers in package.json
    repo.write(
      "package.json",
      '{\n  "name": "x",\n  "okf": { "signers": { "jose": "human:jose", "ana": "human:ana" } }\n}\n'
    );

    // When - removing one in another case, then one not listed
    const removed = await runConfig(["signers", "remove", "JOSE"]);
    const absent = await runConfig(["signers", "remove", "bo"]);

    // Then - the okf key rewritten without it
    expect([removed, absent]).toStrictEqual([EXIT_CODES.ok, EXIT_CODES.ok]);
    expect(readSettings().signers).toStrictEqual({ ana: "human:ana" });

    expect(infos).toStrictEqual([
      '[okf] Removed "JOSE" from `okf.signers` in package.json. Updated package.json; nothing is committed.',
      '[okf] `okf.signers` in package.json doesn\'t list "bo"; nothing to remove.',
    ]);
  });
});

describe("okf config set", () => {
  test("sets style, drafts and verifiedBy, composed", async () => {
    // Given - a config
    writeConfig({ bundles: ["docs"] });

    // When - setting each, then verifiedBy again
    const codes = [
      await runConfig(["style", "set", "block"]),
      await runConfig(["drafts", "set", "warn"]),
      await runConfig(["verifiedBy", "set", "human:José"]),
      await runConfig(["verifiedBy", "set", "human:José"]),
    ];

    // Then - each written, the last already so
    expect(codes).toStrictEqual([0, 0, 0, 0]);

    expect(readSettings()).toMatchObject({
      drafts: "warn",
      style: "block",
      verifiedBy: "human:José",
    });

    expect(infos.at(-1)).toBe(
      '[okf] `verifiedBy` in okf.config.json is already "human:José"; nothing to change.'
    );
  });

  test("refuses a value okf verify would refuse, writing nothing", async () => {
    // Given - a config
    const text = writeConfig({ bundles: ["docs"] });

    // When - setting a bad style and a bad actor
    const style = await runConfig(["style", "set", "fancy"]);
    const actor = await runConfig(["verifiedBy", "set", "jose"]);

    // Then - both refused, the file as it was
    expect([style, actor]).toStrictEqual([1, 1]);
    expect(errors[0]).toContain("`style` in okf.config.json");

    expect(errors[1]).toBe(
      '[okf] "jose" isn\'t an actor a record can hold, such as human:jjloneman.'
    );

    expect(repo.read("okf.config.json")).toBe(text);
  });

  test("refuses a verifiedBy written with a name, even the one held", async () => {
    // Given - a signer set in the old form
    const text = writeConfig({ verifiedBy: NAMED_ACTOR });

    // When - setting it again
    const code = await runConfig(["verifiedBy", "set", NAMED_ACTOR]);

    // Then - refused, the file as it was
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toStrictEqual([`[okf] ${NAMED_ACTOR_REFUSAL}`]);
    expect(repo.read("okf.config.json")).toBe(text);
  });

  test.skipIf(isRoot)("says when the file can't be written", async () => {
    // Given - a read-only okf.config.json
    writeConfig({ bundles: ["docs"] });
    chmodSync(path.join(repo.root, "okf.config.json"), READ_ONLY);

    // When - setting a value
    const code = await runConfig(["style", "set", "block"]);

    // Then - the failure
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^\[okf\] Couldn't write okf\.config\.json: /u);
  });

  test("says there's no config to edit", async () => {
    // Given - no config in either file

    // When - setting a value
    const code = await runConfig(["style", "set", "block"]);

    // Then - pointed at okf init
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors[0]).toContain("No okf config yet");
  });
});

describe("okf config rules", () => {
  test("sets a level over a preset, keeping the preset", async () => {
    // Given - rules naming a preset alone
    writeConfig({ bundles: ["docs"], rules: "recommended" });

    // When - turning one of its rules off
    const code = await runConfig(["rules", "set", "tags-sorted", "off"]);

    // Then - the preset extended, the rule off
    expect(code).toBe(EXIT_CODES.ok);

    expect(readSettings().rules).toStrictEqual({
      extends: "recommended",
      "tags-sorted": "off",
    });
  });

  test("keeps a rule's options, and writes nothing that reads the same", async () => {
    // Given - one rule with options
    writeConfig({
      bundles: ["docs"],
      rules: { "tags-count": ["error", { max: 10, min: 5 }] },
    });

    // When - lowering it to warn, then setting it to warn again
    const lowered = await runConfig(["rules", "set", "tags-count", "warn"]);
    const again = await runConfig(["rules", "set", "tags-count", "warn"]);
    const off = await runConfig(["rules", "set", "tags-sorted", "off"]);

    // Then - the options kept, the last two already so
    expect([lowered, again, off]).toStrictEqual([0, 0, 0]);

    expect(readSettings().rules).toStrictEqual({
      "tags-count": ["warn", { max: 10, min: 5 }],
    });

    expect(infos).toStrictEqual([
      `[okf] \`rules\` in okf.config.json now sets tags-count to warn. ${UPDATED}`,
      "[okf] `rules` in okf.config.json already runs tags-count that way; nothing to change.",
      "[okf] `rules` in okf.config.json already runs tags-sorted that way; nothing to change.",
    ]);
  });

  test("refuses an unknown rule, or one that needs options first", async () => {
    // Given - no rules yet
    const text = writeConfig({ bundles: ["docs"] });

    // When - setting extends, then a rule that needs options
    const unknown = await runConfig(["rules", "set", "extends", "warn"]);
    const needs = await runConfig(["rules", "set", "issue-links", "warn"]);

    // Then - both refused in the reader's words, the file as it was
    expect([unknown, needs]).toStrictEqual([1, 1]);

    expect(errors[0]).toContain(
      "[okf] `rules` in okf.config.json: there's no house rule \"extends\"; they're "
    );

    expect(errors[1]).toContain("issue-links");
    expect(repo.read("okf.config.json")).toBe(text);
  });
});
