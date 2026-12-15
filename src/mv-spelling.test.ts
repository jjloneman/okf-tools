import { linkSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { DISK_SPELLING, useTestRepo } from "#test/repo";

import {
  doesGitPrecompose,
  foldSameFiles,
  spellNewPath,
} from "./mv-spelling.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** A record's path, composed (NFC), as git prints it. */
const COMPOSED = "docs/caf\u00E9.md";

/** The same path decomposed (NFD), as some tools write it. */
const DECOMPOSED = "docs/cafe\u0301.md";

/**
 * Write one file the disk finds under both spellings: on macOS by itself,
 * and elsewhere through a hard link at the other spelling.
 */
function writeTwinSpellings(): void {
  repo.write(COMPOSED, "# Café\n");

  if (!DISK_SPELLING.isNormalizationInsensitive) {
    linkSync(path.join(repo.root, COMPOSED), path.join(repo.root, DECOMPOSED));
  }
}

describe("doesGitPrecompose", () => {
  test.each([
    { description: "true", expected: true, value: "true" },
    {
      description: "yes, which git reads as true",
      expected: true,
      value: "yes",
    },
    { description: "false", expected: false, value: "false" },
  ])(
    "reads core.precomposeUnicode set to $description",
    ({ expected, value }) => {
      // Given - the repo's own config setting it
      repo.git("config", "core.precomposeUnicode", value);

      // When - reading it
      const isPrecomposing = doesGitPrecompose(repo.root);

      // Then - as git reads a boolean
      expect(isPrecomposing).toBe(expected);
    }
  );

  test("reads an unset core.precomposeUnicode as false", () => {
    // Given - the repo's own config without it, which git init on Linux
    // never sets, so it's set first for --unset-all to find
    repo.git("config", "core.precomposeUnicode", "true");
    repo.git("config", "--unset-all", "core.precomposeUnicode");

    // When - reading it
    const isPrecomposing = doesGitPrecompose(repo.root);

    // Then - git lists names as the disk spells them
    expect(isPrecomposing).toBe(false);
  });
});

describe("foldSameFiles", () => {
  test("keeps the preferred spelling of a file listed under two", () => {
    // Given - one file under both spellings
    writeTwinSpellings();

    // When - folding, preferring the decomposed spelling
    const folded = foldSameFiles({
      filePaths: ["docs/a.md", COMPOSED, DECOMPOSED],
      preferred: DECOMPOSED,
      repoRoot: repo.root,
    });

    // Then - it, in the order given
    expect(folded).toStrictEqual(["docs/a.md", DECOMPOSED]);
  });

  test("keeps the composed spelling when neither is preferred", () => {
    // Given - one file under both spellings, listed decomposed first
    writeTwinSpellings();

    // When - folding, preferring another file
    const folded = foldSameFiles({
      filePaths: [DECOMPOSED, COMPOSED],
      preferred: "docs/a.md",
      repoRoot: repo.root,
    });

    // Then - the spelling git lists
    expect(folded).toStrictEqual([COMPOSED]);
  });

  test("keeps both spellings when the disk finds no one file", () => {
    // Given - neither spelling on disk, as for two separate files a disk
    // that keeps the forms apart can't be shown to share

    // When - folding them
    const folded = foldSameFiles({
      filePaths: [COMPOSED, DECOMPOSED],
      preferred: "docs/a.md",
      repoRoot: repo.root,
    });

    // Then - both, as given
    expect(folded).toStrictEqual([COMPOSED, DECOMPOSED]);
  });
});

describe("spellNewPath", () => {
  test.each([
    {
      description:
        "decomposed, where git precomposes, respelled composed and relative",
      isPrecomposing: true,
      typedPath: "decisions/cre\u0300me.md",
      wanted: () => "decisions/cr\u00E8me.md",
    },
    {
      description: "decomposed, where git doesn't precompose, as typed",
      isPrecomposing: false,
      typedPath: "decisions/cre\u0300me.md",
      wanted: () => "decisions/cre\u0300me.md",
    },
    {
      description: "composed, as typed",
      isPrecomposing: true,
      typedPath: "decisions/cr\u00E8me.md",
      wanted: () => "decisions/cr\u00E8me.md",
    },
    {
      description: "absolute and decomposed, respelled composed",
      isPrecomposing: true,
      typedPath: (root: string) =>
        path.join(root, "docs/decisions/cre\u0300me.md"),
      wanted: (root: string) => path.join(root, "docs/decisions/cr\u00E8me.md"),
    },
    {
      description: "outside the repo, as typed",
      isPrecomposing: true,
      typedPath: "../../cre\u0300me.md",
      wanted: () => "../../cre\u0300me.md",
    },
  ])(
    "spells a path typed $description",
    ({ isPrecomposing, typedPath, wanted }) => {
      // Given - git's setting, and a path typed from a folder in the repo
      repo.git("config", "core.precomposeUnicode", String(isPrecomposing));

      // When - spelling it
      const spelled = spellNewPath({
        cwd: path.join(repo.root, "docs"),
        repoRoot: repo.root,
        typedPath:
          typeof typedPath === "string" ? typedPath : typedPath(repo.root),
      });

      // Then - as git will list it
      expect(spelled).toBe(wanted(repo.root));
    }
  );

  test("respells absolute a relative path climbing into a repo named decomposed", () => {
    // Given - a repo whose own folder is named decomposed, where git lists
    // names composed, and a path typed out of it and back in
    const folder = "Proje\u0301t";
    const repoRoot = path.join(repo.root, folder);
    repo.git("init", "--quiet", repoRoot);
    repo.git("-C", repoRoot, "config", "core.precomposeUnicode", "true");
    repo.write(`${folder}/docs/index.md`, "# Docs\n");

    // When - spelling it
    const spelled = spellNewPath({
      cwd: path.join(repoRoot, "docs"),
      repoRoot,
      typedPath: `../../${folder}/docs/cre\u0300me.md`,
    });

    // Then - composed from the repo root only, so the repo is still found
    expect(spelled).toBe(path.join(repoRoot, "docs/cr\u00E8me.md"));
  });
});
