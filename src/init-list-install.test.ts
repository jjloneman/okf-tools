import path from "node:path";
import { describe, expect, test } from "vitest";

import { readPart, RUNNING } from "#test/list";
import { useTestRepo } from "#test/repo";

/** The current test's scratch repo. */
const { repo } = useTestRepo();

/** Write a `package.json` that asks for a version of okf-tools. */
function askFor(spec: string, key = "devDependencies"): void {
  repo.write(
    "package.json",
    JSON.stringify({ [key]: { "@jjloneman/okf-tools": spec } })
  );
}

/** Install a copy of okf-tools with a version in the scratch repo. */
function install(version: string): void {
  repo.write(
    "node_modules/@jjloneman/okf-tools/package.json",
    JSON.stringify({ version })
  );
}

/** The okf-tools part of the scratch repo's report. */
function readOkfTools(): ReturnType<typeof readPart> {
  return readPart({ name: "okf-tools", repo });
}

describe("the okf-tools part", () => {
  test.each([
    {
      description: "an older patch",
      detail: "9.8.6, older than 9.8.7",
      spec: "9.8.6",
      state: "outdated",
    },
    {
      description: "an older minor with a higher patch",
      detail: "9.7.10, older than 9.8.7",
      spec: "9.7.10",
      state: "outdated",
    },
    {
      description: "the same version",
      detail: "9.8.7",
      spec: "9.8.7",
      state: "in-use",
    },
    {
      description: "a newer version",
      detail: "9.10.0, newer than the 9.8.7 reporting",
      spec: "9.10.0",
      state: "in-use",
    },
    {
      description: "a range with nothing installed, by its floor",
      detail: "9.8.0, older than 9.8.7",
      spec: "^9.8.0",
      state: "outdated",
    },
    {
      description: "a catalog entry with nothing installed",
      detail: "catalog:, which can't be compared with 9.8.7",
      spec: "catalog:",
      state: "in-use",
    },
  ])("compares $description", ({ detail, spec, state }) => {
    // Given - a package.json that asks for it
    askFor(spec);

    // When - reading the part
    const part = readOkfTools();

    // Then - the row says how the two compare
    expect(part).toMatchObject({ detail, state });
  });

  test("reads the installed copy's version behind a range", () => {
    // Given - a range with a later version installed
    askFor("^9.0.0", "dependencies");
    install("9.8.7");

    // When/Then - the installed one counts
    expect(readOkfTools()).toStrictEqual({
      detail: RUNNING,
      next: [],
      state: "in-use",
    });
  });

  test("says how to add it to a repo with no package.json", () => {
    // Given - a repo without one
    repo.git("rm", "--quiet", "--force", "package.json");

    // When/Then - the first step is adding one
    expect(readOkfTools()).toStrictEqual({
      detail:
        "no package.json, so okf-tools isn't pinned; okf init keeps the config in okf.config.json",
      next: [
        "create a package.json, such as with npm init --yes",
        "npm install --save-dev @jjloneman/okf-tools@9.8.7",
      ],
      state: "missing",
    });
  });

  test.each([
    { description: "isn't JSON", text: "{ okf" },
    { description: "isn't an object", text: "[]" },
  ])("says a package.json that $description can't be read", ({ text }) => {
    // Given - one okf can't read
    repo.write("package.json", text);

    // When/Then - the row doesn't call okf-tools missing
    expect(readOkfTools()).toStrictEqual({
      detail: "package.json can't be read",
      next: [],
      state: "outdated",
    });
  });

  test("knows okf-tools' own source by its package's name", () => {
    // Given - okf-tools' own package.json
    repo.write(
      "package.json",
      JSON.stringify({ name: "@jjloneman/okf-tools", version: "9.8.7" })
    );

    // When/Then - it's in use, with nothing to install
    expect(readOkfTools()).toStrictEqual({
      detail: "this repo is okf-tools' own source",
      next: [],
      state: "in-use",
    });
  });

  test("runs the steps from the source of the okf running in the repo", () => {
    // Given - an okf entry of the repo's own
    repo.write("src/okf-bin.ts", "");
    const binPath = path.join(repo.root, "src/okf-bin.ts");

    // When - reading okf-tools, and a part with a step
    const install = readPart({ binPath, name: "okf-tools", repo });
    const hook = readPart({ binPath, name: "ci-check", repo });

    // Then - there's nothing to install, and the step runs that entry
    expect(install.state).toBe("in-use");

    expect(hook.next).toStrictEqual([
      "node src/okf-bin.ts init --bundle docs/decisions --by human:YOUR-NAME --workflows",
    ]);
  });

  test.each([
    {
      add: "pnpm add -D",
      description: "packageManager, over a lockfile",
      files: ["yarn.lock"],
      packageManager: "pnpm@12.4.1",
    },
    {
      add: "pnpm add -D",
      description: "a pnpm lockfile",
      files: ["pnpm-lock.yaml"],
    },
    {
      add: "yarn add --dev",
      description: "a Yarn lockfile",
      files: ["yarn.lock"],
    },
    {
      add: "bun add --dev",
      description: "a Bun lockfile",
      files: ["bun.lock"],
    },
    {
      add: "npm install --save-dev",
      description: "a manager okf doesn't know",
      files: [],
      packageManager: "other@1.0.0",
    },
    {
      add: "npm install --save-dev",
      description: "neither",
      files: [],
    },
  ])(
    "installs with the package manager from $description",
    ({ add, files, packageManager }) => {
      // Given - a repo that says which it uses, or doesn't
      repo.write("package.json", JSON.stringify({ packageManager }));

      for (const filePath of files) {
        repo.write(filePath, "");
      }

      // When/Then - the step uses its command
      expect(readOkfTools()).toStrictEqual({
        detail: "not in the root package.json",
        next: [`${add} @jjloneman/okf-tools@9.8.7`],
        state: "missing",
      });
    }
  );
});
