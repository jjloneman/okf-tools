import { readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";

import { LISTED_CONFIG, readPart } from "#test/list";
import { useTestRepo } from "#test/repo";

import { HOUSE_PRESETS } from "./house-rules-preset.ts";
import { LISTED_PARTS } from "./init-list-parts.ts";
import { INIT_PARTS } from "./init-parts.ts";
import { readPath } from "./json.ts";
import { OKF_SETTINGS } from "./okf-settings.ts";
import { INIT_FLAGS } from "./options/init.ts";

/** The current test's scratch repo. */
const { repo } = useTestRepo();

/**
 * The `okf init` flags no part covers, each with why: a new flag needs a part
 * in `LISTED_PARTS`, or a reason here.
 */
const UNLISTED_FLAGS = {
  check: "checks the parts rather than adding one",
  format: "sets how --list prints",
  help: "prints the help",
  list: "prints the report itself",
  skip: "leaves parts out, which each one's row says",
};

/** The `okf` settings no part covers, each with why, as for the flags. */
const UNLISTED_SETTINGS = {
  drafts: "sets how strict okf check is, with a default that suits most repos",
  exclude: "names files that aren't records, which only some bundles hold",
  skip: "leaves parts out, which each one's row says",
  style: "sets how an entry is laid out, with a default that matches the file",
};

/** okf-tools' own workflows. */
const WORKFLOWS = fileURLToPath(
  new URL("../.github/workflows/", import.meta.url)
);

/** The `package.json` of a repo with one bundle and some house rules. */
function configure(rules: unknown): void {
  repo.write(
    "package.json",
    JSON.stringify({ okf: { bundles: ["docs/decisions"], rules } })
  );

  repo.write("docs/decisions/index.md", "# Decisions\n");
}

/** Write a bundle's root index, declaring a version unless it's left out. */
function writeIndex(dir: string, version?: string): void {
  repo.write(
    `${dir}/index.md`,
    version === undefined
      ? "# Index\n"
      : `---\nokf_version: "${version}"\n---\n\n# Index\n`
  );
}

describe("LISTED_PARTS", () => {
  test("covers every okf init flag, or says why not", () => {
    // Given - the flags the parts cover, and the ones left out
    const covered = LISTED_PARTS.flatMap(({ covers }) => covers.flags ?? []);

    // When/Then - together they're every flag, and no flag is in both
    expect(
      [...new Set(covered), ...Object.keys(UNLISTED_FLAGS)].sort()
    ).toStrictEqual(Object.keys(INIT_FLAGS).sort());
  });

  test("covers every okf setting, or says why not", () => {
    // Given - the settings the parts cover, and the ones left out
    const covered = LISTED_PARTS.flatMap(({ covers }) => covers.settings ?? []);

    // When/Then - together they're every setting, and none is in both
    expect(
      [...new Set(covered), ...Object.keys(UNLISTED_SETTINGS)].sort()
    ).toStrictEqual([...OKF_SETTINGS].sort());
  });

  test("covers every reusable workflow", () => {
    // Given - okf-tools' workflows that another repo can call
    const reusable = readdirSync(WORKFLOWS).filter((name) => {
      const text = readFileSync(path.join(WORKFLOWS, name), "utf8");

      return (
        readPath({ keys: ["on", "workflow_call"], value: parse(text) }) !==
        undefined
      );
    });

    // When/Then - each is covered
    expect(reusable.length).toBeGreaterThan(0);

    expect(
      [
        ...new Set(
          LISTED_PARTS.flatMap(({ covers }) => covers.workflows ?? [])
        ),
      ].sort()
    ).toStrictEqual(reusable.sort());
  });

  test("covers every part okf.skip can leave out", () => {
    // When/Then - the same names
    expect(
      LISTED_PARTS.flatMap(({ skippedAs }) => skippedAs ?? []).sort()
    ).toStrictEqual(INIT_PARTS.map(({ name }) => name).sort());
  });

  test("gives each part a name of its own", () => {
    // When/Then - no name twice
    expect(new Set(LISTED_PARTS.map(({ name }) => name)).size).toBe(
      LISTED_PARTS.length
    );
  });
});

describe("the bundles part", () => {
  test("is in use with a bundle and a signer", () => {
    // Given - a configured repo
    repo.write("package.json", LISTED_CONFIG);
    writeIndex("docs/decisions", "0.3");

    // When/Then - the bundles are named
    expect(readPart({ name: "bundles", repo })).toStrictEqual({
      detail: "docs/decisions",
      next: [],
      state: "in-use",
    });
  });

  test("is outdated with no signer", () => {
    // Given - bundles alone
    configure({});

    // When/Then - the step names one
    expect(readPart({ name: "bundles", repo })).toStrictEqual({
      detail: "docs/decisions; okf.verifiedBy names no one",
      next: ["npx --no -- okf init --by human:YOUR-NAME"],
      state: "outdated",
    });
  });

  test("is outdated when a bundle's folder is gone", () => {
    // Given - a config that names a folder that isn't there
    repo.write("package.json", LISTED_CONFIG);

    // When/Then - the row says which
    expect(readPart({ name: "bundles", repo })).toStrictEqual({
      detail: `No bundle directory at ${repo.root}/docs/decisions.`,
      next: ["fix okf.bundles in package.json"],
      state: "outdated",
    });
  });

  test("says why when git can't list the repo's files", () => {
    // Given - an index git can't read, and no bundle configured
    repo.write(".git/index", "not an index");

    // When - reading the part
    const part = readPart({ name: "bundles", repo });

    // Then - git's reason, rather than no bundle found
    expect(part).toStrictEqual({
      detail: expect.stringMatching(
        /^Couldn't list the files git tracks: /u
      ) as unknown,
      next: [],
      state: "outdated",
    });
  });

  test("finds the outermost bundles of a repo that configures none", () => {
    // Given - two bundles, one nested, and indexes that declare no version
    writeIndex("docs/my notes", "0.2");
    writeIndex("docs/decisions", "0.3");
    writeIndex("docs/decisions/old", "0.2");
    writeIndex("src");
    repo.write("broken/index.md", "---\n: [\n---\n");

    // When/Then - the step configures both, quoted for the shell
    expect(readPart({ name: "bundles", repo })).toStrictEqual({
      detail: "okf.bundles names none; found docs/decisions, docs/my notes",
      next: [
        "npx --no -- okf init --bundle docs/decisions --bundle 'docs/my notes' --by human:YOUR-NAME",
      ],
      state: "missing",
    });
  });

  test("takes a bundle at the repo's root over any inside it", () => {
    // Given - a bundle that is the whole repo, and one inside
    repo.write("index.md", '---\nokf_version: "0.3"\n---\n');
    writeIndex("docs", "0.3");

    // When/Then - only the root is found
    expect(readPart({ name: "bundles", repo }).detail).toBe(
      "okf.bundles names none; found ."
    );
  });

  test("leaves --by out of the steps once a signer is configured", () => {
    // Given - a signer, and a bundle not configured
    repo.write("package.json", '{ "okf": { "verifiedBy": "human:x" } }');
    writeIndex("docs/decisions", "0.3");

    // When/Then - only the bundle is named
    expect(readPart({ name: "bundles", repo }).next).toStrictEqual([
      "npx --no -- okf init --bundle docs/decisions",
    ]);
  });

  test("says how to start a first bundle", () => {
    // Given - a repo with no bundle, and an index deleted but not committed
    writeIndex("gone", "0.3");
    repo.commitAll("add an index");
    rmSync(path.join(repo.root, "gone"), { recursive: true });

    // When/Then - creating its index comes first
    expect(readPart({ name: "bundles", repo })).toStrictEqual({
      detail: "no bundle found",
      next: [
        'create docs/decisions/index.md with okf_version: "0.3" in its frontmatter',
        "npx --no -- okf init --bundle docs/decisions --by human:YOUR-NAME",
      ],
      state: "missing",
    });
  });
});

describe("the OKF version part", () => {
  test("isn't applicable with no bundle", () => {
    // Given - an empty repo

    // When/Then - there's nothing to declare one
    expect(readPart({ name: "okf-version", repo })).toStrictEqual({
      detail: "no bundle yet",
      next: [],
      state: "not-applicable",
    });
  });

  test.each([
    {
      description: "current",
      detail: "docs/decisions is v0.3",
      next: [],
      state: "in-use",
      text: '---\nokf_version: "0.3"\n---\n',
    },
    {
      description: "older",
      detail: "docs/decisions is v0.2",
      next: ["npx --no -- okf migrate", "npx --no -- okf migrate --write"],
      state: "outdated",
      text: '---\nokf_version: "0.2"\n---\n',
    },
    {
      description: "undeclared",
      detail: "docs/decisions declares no version",
      next: ["npx --no -- okf migrate", "npx --no -- okf migrate --write"],
      state: "outdated",
      text: "# Decisions\n",
    },
    {
      description: "newer",
      detail: "docs/decisions is v0.4",
      next: ["npm install --save-dev @jjloneman/okf-tools@latest"],
      state: "outdated",
      text: '---\nokf_version: "0.4"\n---\n',
    },
    {
      description: "not a version",
      detail: 'docs/decisions declares "next", which isn\'t an OKF version',
      next: ["fix okf_version in docs/decisions/index.md by hand"],
      state: "outdated",
      text: '---\nokf_version: "next"\n---\n',
    },
    {
      description: "in broken frontmatter",
      detail: expect.stringMatching(
        /^docs\/decisions\/index\.md has frontmatter/u
      ) as unknown,
      next: ["fix docs/decisions/index.md by hand"],
      state: "outdated",
      text: "---\n: [\n---\n",
    },
  ])("reads a version that's $description", ({ detail, next, state, text }) => {
    // Given - a bundle whose index holds it
    repo.write("package.json", LISTED_CONFIG);
    repo.write("docs/decisions/index.md", text);

    // When/Then - the row says what to do
    expect(readPart({ name: "okf-version", repo })).toStrictEqual({
      detail,
      next,
      state,
    });
  });

  test("says why a root index can't be read", () => {
    // Given - a folder by that name
    repo.write("package.json", LISTED_CONFIG);
    repo.write("docs/decisions/index.md/a.txt", "");

    // When/Then - the reason, naming the file once
    expect(readPart({ name: "okf-version", repo })).toStrictEqual({
      detail: "docs/decisions/index.md isn't a file.",
      next: [],
      state: "outdated",
    });
  });

  test("says how to add a missing root index", () => {
    // Given - a bundle with only a record
    repo.write("package.json", LISTED_CONFIG);
    repo.write("docs/decisions/a.md", "# A\n");

    // When/Then - the index is the step
    expect(readPart({ name: "okf-version", repo })).toStrictEqual({
      detail: "docs/decisions has no index.md",
      next: [
        'create docs/decisions/index.md with okf_version: "0.3" in its frontmatter',
      ],
      state: "outdated",
    });
  });

  test("names the bundles it found in the steps of a repo without config", () => {
    // Given - one current bundle and one older, neither configured
    writeIndex("docs/a", "0.3");
    writeIndex("docs/b", "0.1");

    // When/Then - one that isn't current makes the row outdated
    expect(readPart({ name: "okf-version", repo })).toStrictEqual({
      detail: "docs/a is v0.3, docs/b is v0.1",
      next: [
        "npx --no -- okf migrate --bundle docs/a --bundle docs/b",
        "npx --no -- okf migrate --bundle docs/a --bundle docs/b --write",
      ],
      state: "outdated",
    });
  });

  test("says why bundles that can't be used weren't read", () => {
    // Given - a config that names a folder that isn't there
    repo.write("package.json", LISTED_CONFIG);

    // When/Then - the reason, with no step of its own
    expect(readPart({ name: "okf-version", repo })).toStrictEqual({
      detail: `No bundle directory at ${repo.root}/docs/decisions.`,
      next: [],
      state: "outdated",
    });
  });
});

describe("the house rules part", () => {
  const recommended = Object.keys({ ...HOUSE_PRESETS.recommended });

  test.each([
    {
      description: "none set",
      detail: "none on",
      next: ['add "rules": "recommended" to okf in package.json'],
      rules: undefined,
      state: "missing",
    },
    {
      description: "an empty object",
      detail: "none on",
      next: ['add "extends": "recommended" to okf.rules in package.json'],
      rules: {},
      state: "missing",
    },
    {
      description: "the preset",
      detail: "11 of 18 on",
      next: [],
      rules: "recommended",
      state: "in-use",
    },
    {
      description: "the preset that adds the tag rules",
      detail: "14 of 18 on",
      next: [],
      rules: "recommended-tags",
      state: "in-use",
    },
    {
      description: "some of their own",
      detail: "1 of 18 on; 10 of the 11 recommended not set",
      next: ['add "extends": "recommended" to okf.rules in package.json'],
      rules: { "tags-sorted": "error" },
      state: "in-use",
    },
    {
      description: "one off and none on",
      detail: "0 of 18 on; 10 of the 11 recommended not set",
      next: ['add "extends": "recommended" to okf.rules in package.json'],
      rules: { "tags-sorted": "off" },
      state: "missing",
    },
    {
      description: "every recommended one turned off on purpose",
      detail: "0 of 18 on",
      next: [],
      rules: Object.fromEntries(recommended.map((name) => [name, "off"])),
      state: "in-use",
    },
  ])("reads $description", ({ detail, next, rules, state }) => {
    // Given - a repo with those rules
    configure(rules);

    // When/Then - the row counts them, and never an `off` as a gap
    expect(readPart({ name: "house-rules", repo })).toStrictEqual({
      detail,
      next,
      state,
    });
  });
});
