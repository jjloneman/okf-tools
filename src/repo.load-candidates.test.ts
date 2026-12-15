import { chmodSync, symlinkSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import {
  draftRecord,
  NEAR_MISSES,
  record,
  unwrap,
  useTestRepo,
  VERIFIED_BY,
  verifiedRecord,
} from "#test/repo";

import { loadCandidates } from "./repo.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

describe("loadCandidates, given invalid YAML", () => {
  test("reports a record whose frontmatter isn't valid YAML", () => {
    // Given - a record with a duplicated key, and a good one
    repo.write(
      "docs/decisions/a.md",
      record(["type: Decision", "type: Again"])
    );

    repo.write("docs/decisions/b.md", draftRecord("B"));

    // When - loading the bundle
    const { candidates, skipped } = unwrap(
      loadCandidates({
        bundleDirs: ["docs/decisions"],
        excludeGlobs: [],
        repoRoot: repo.root,
        verifiedBy: VERIFIED_BY,
      })
    );

    // Then - the good record listed, and the other reported
    expect(candidates.map(({ filePath }) => filePath)).toStrictEqual([
      "docs/decisions/b.md",
    ]);

    expect(skipped.map(({ filePath }) => filePath)).toStrictEqual([
      "docs/decisions/a.md",
    ]);

    expect(skipped[0]?.reason).toMatch(
      /^docs\/decisions\/a\.md: frontmatter isn't valid YAML: /u
    );
  });
});

describe("loadCandidates, given a layout the edits refuse", () => {
  test("reports the record when listing, not at write time", () => {
    // Given - a record whose verified holds a single value, and a good one
    repo.write(
      "docs/decisions/a.md",
      record(["type: Decision", "status: draft", "verified: someone"])
    );

    repo.write("docs/decisions/b.md", draftRecord("B"));

    // When - loading the bundle
    const { candidates, skipped } = unwrap(
      loadCandidates({
        bundleDirs: ["docs/decisions"],
        excludeGlobs: [],
        repoRoot: repo.root,
        verifiedBy: VERIFIED_BY,
      })
    );

    // Then - the good record listed, and the other reported with its reason
    expect(candidates.map(({ filePath }) => filePath)).toStrictEqual([
      "docs/decisions/b.md",
    ]);

    expect(skipped).toStrictEqual([
      {
        filePath: "docs/decisions/a.md",
        reason:
          "docs/decisions/a.md: `verified` holds a single value, not an entry or a list; edit the record by hand",
      },
    ]);
  });

  test("reports a re-stamp's reason a sign-off couldn't take out", () => {
    // Given - a reason whose key has an anchor before it
    repo.write(
      "docs/decisions/a.md",
      record(["type: Decision", "status: draft", "&k x-okf-restamp-reason: a"])
    );

    // When - loading the bundle
    const { candidates, skipped } = unwrap(
      loadCandidates({
        bundleDirs: ["docs/decisions"],
        excludeGlobs: [],
        repoRoot: repo.root,
        verifiedBy: VERIFIED_BY,
      })
    );

    // Then - reported when listing, with removeField's reason
    expect(candidates).toStrictEqual([]);

    expect(skipped).toStrictEqual([
      {
        filePath: "docs/decisions/a.md",
        reason:
          "docs/decisions/a.md: `x-okf-restamp-reason` doesn't start its line; edit the record by hand",
      },
    ]);
  });
});

describe("loadCandidates, given a generated.at ahead of the clock", () => {
  test("reports the record instead of listing it as verified", () => {
    // Given - a record signed off, then regenerated with a time still to come
    repo.write(
      "docs/decisions/a.md",
      record([
        "type: Decision",
        "status: stable",
        "generated: { by: claude-code/model, at: 2099-11-25T20:00:00Z }",
        `verified: { by: "${VERIFIED_BY}", at: 2026-11-01T10:00:00Z }`,
      ])
    );

    // When - loading the bundle
    const { candidates, skipped } = unwrap(
      loadCandidates({
        bundleDirs: ["docs/decisions"],
        excludeGlobs: [],
        repoRoot: repo.root,
        verifiedBy: VERIFIED_BY,
      })
    );

    // Then - nothing listed, and the record reported with the fix
    expect({ candidates, skipped }).toStrictEqual({
      candidates: [],
      skipped: [
        {
          filePath: "docs/decisions/a.md",
          reason:
            "docs/decisions/a.md: generated.at is ahead of the clock; fix its time zone",
        },
      ],
    });
  });
});

describe("loadCandidates, given a verified.at ahead of the clock", () => {
  test.each([
    {
      description: "regenerated since",
      generated: [
        "generated: { by: claude-code/model, at: 2026-11-20T10:00:00Z }",
      ],
    },
    { description: "with no generation time", generated: [] },
  ])("lists the record $description as changed", ({ generated }) => {
    // Given - a record whose sign-off is a typo for a date to come
    repo.write(
      "docs/decisions/a.md",
      record([
        "type: Decision",
        "status: stable",
        ...generated,
        `verified: { by: "${VERIFIED_BY}", at: 2099-01-01T00:00:00Z }`,
      ])
    );

    // When - loading the bundle
    const { candidates, skipped } = unwrap(
      loadCandidates({
        bundleDirs: ["docs/decisions"],
        excludeGlobs: [],
        repoRoot: repo.root,
        verifiedBy: VERIFIED_BY,
      })
    );

    // Then - listed as changed, so it's offered for a fresh sign-off
    expect({
      skipped,
      states: candidates.map(({ state }) => state),
    }).toStrictEqual({ skipped: [], states: ["changed"] });
  });
});

describe("loadCandidates", () => {
  test("reports a record that can't be read instead of listing it", () => {
    // Given - two records, the first with no read permission
    repo.write("docs/decisions/a.md", draftRecord("A"));
    repo.write("docs/decisions/b.md", draftRecord("B"));
    chmodSync(path.join(repo.root, "docs/decisions/a.md"), 0o000);

    // When - loading the bundle
    const { candidates, skipped } = unwrap(
      loadCandidates({
        bundleDirs: ["docs/decisions"],
        excludeGlobs: [],
        repoRoot: repo.root,
        verifiedBy: VERIFIED_BY,
      })
    );

    // Then - the readable record listed, and the other reported
    expect(candidates.map(({ filePath }) => filePath)).toStrictEqual([
      "docs/decisions/b.md",
    ]);

    expect(skipped.map(({ filePath }) => filePath)).toStrictEqual([
      "docs/decisions/a.md",
    ]);

    expect(skipped[0]?.reason).toMatch(
      /^docs\/decisions\/a\.md can't be read: /u
    );
  });

  test("fails naming a bundle that can't be listed", () => {
    // Given - a bundle with no read permission
    const bundle = path.join(repo.root, "docs/decisions");

    repo.write("docs/decisions/a.md", draftRecord("A"));
    chmodSync(bundle, 0o000);

    try {
      // When - loading it
      const loaded = loadCandidates({
        bundleDirs: ["docs/decisions"],
        excludeGlobs: [],
        repoRoot: repo.root,
        verifiedBy: VERIFIED_BY,
      });

      // Then - a failure naming the bundle
      expect(loaded).toStrictEqual({
        isOk: false,
        reason: expect.stringMatching(
          /^docs\/decisions can't be listed: EACCES/u
        ) as unknown,
      });
    } finally {
      chmodSync(bundle, 0o755);
    }
  });

  test("reads each bundle's records in order, skipping non-records", () => {
    // Given - two bundles with records, an index, a non-record, and a
    // non-Markdown file
    repo.write("docs/decisions/b.md", draftRecord("B"));

    repo.write(
      "docs/decisions/a.md",
      verifiedRecord({ by: VERIFIED_BY, title: "A" })
    );

    repo.write("docs/decisions/index.md", draftRecord("Index"));
    repo.write("docs/decisions/notes.txt", "x\n");
    repo.write("docs/decisions/assets.md/image.txt", "x\n");
    repo.write("docs/references/c.md", "# No frontmatter\n");
    repo.write("docs/references/d.md", draftRecord("D"));

    // When - loading both bundles
    const { candidates, skipped } = unwrap(
      loadCandidates({
        bundleDirs: ["docs/decisions", "docs/references"],
        excludeGlobs: [],
        repoRoot: repo.root,
        verifiedBy: VERIFIED_BY,
      })
    );

    // Then - the records, with their states
    expect(
      candidates.map(({ filePath, state }) => [filePath, state])
    ).toStrictEqual([
      ["docs/decisions/a.md", "verified"],
      ["docs/decisions/b.md", "unverified"],
      ["docs/references/d.md", "unverified"],
    ]);

    expect(skipped).toStrictEqual([]);
  });
});

describe("loadCandidates, given near-miss frontmatter", () => {
  test.each(NEAR_MISSES)(
    "reports a record with $description as skipped",
    ({ problem, text }) => {
      // Given - a record whose frontmatter block is almost right
      repo.write("docs/decisions/a.md", text);

      // When - listing the bundle's records, as the checklist does
      const loaded = unwrap(
        loadCandidates({
          bundleDirs: ["docs/decisions"],
          excludeGlobs: [],
          repoRoot: repo.root,
          verifiedBy: VERIFIED_BY,
        })
      );

      // Then - it's skipped with why, not dropped unseen
      expect(loaded).toStrictEqual({
        candidates: [],
        skipped: [
          {
            filePath: "docs/decisions/a.md",
            reason: `docs/decisions/a.md: ${problem}`,
          },
        ],
      });
    }
  );

  test("lists every file that opens with `---` as a record or a skipped one", () => {
    // Given - a clean record, every near miss, and a file with no frontmatter
    repo.write("docs/decisions/clean.md", draftRecord("Clean"));
    repo.write("docs/decisions/notes.md", "# Notes\n");

    NEAR_MISSES.forEach(({ text }, index) => {
      repo.write(`docs/decisions/near-${String(index)}.md`, text);
    });

    // When - listing the bundle's records
    const { candidates, skipped } = unwrap(
      loadCandidates({
        bundleDirs: ["docs/decisions"],
        excludeGlobs: [],
        repoRoot: repo.root,
        verifiedBy: VERIFIED_BY,
      })
    );

    // Then - each is one or the other, and only the notes are left out
    expect(
      [...candidates, ...skipped].map(({ filePath }) => filePath).sort()
    ).toStrictEqual(
      [
        "docs/decisions/clean.md",
        ...NEAR_MISSES.map(
          (_, index) => `docs/decisions/near-${String(index)}.md`
        ),
      ].sort()
    );
  });

  test("never offers the bundle's log.md, which OKF reserves", () => {
    // Given - a log.md that carries frontmatter, beside a record
    repo.write("docs/decisions/a.md", draftRecord("A"));
    repo.write("docs/decisions/log.md", draftRecord("Log"));

    // When - listing the bundle's records
    const { candidates, skipped } = unwrap(
      loadCandidates({
        bundleDirs: ["docs/decisions"],
        excludeGlobs: [],
        repoRoot: repo.root,
        verifiedBy: VERIFIED_BY,
      })
    );

    // Then - only the record
    expect({
      filePaths: candidates.map(({ filePath }) => filePath),
      skipped,
    }).toStrictEqual({ filePaths: ["docs/decisions/a.md"], skipped: [] });
  });
});

describe("loadCandidates, given folders in a bundle", () => {
  test("reads records at any depth, leaving out reserved names at every level", () => {
    // Given - records nested two deep, each level with an index and a log
    repo.write("docs/decisions/z.md", draftRecord("Z"));
    repo.write("docs/decisions/api/b.md", draftRecord("B"));
    repo.write("docs/decisions/api/index.md", draftRecord("API index"));
    repo.write("docs/decisions/api/log.md", draftRecord("API log"));
    repo.write("docs/decisions/api/v2/a.md", draftRecord("A"));
    repo.write("docs/decisions/api/v2/index.md", draftRecord("V2 index"));
    repo.write("docs/decisions/api/v2/log.md", draftRecord("V2 log"));

    // When - loading the bundle
    const { candidates, skipped } = unwrap(
      loadCandidates({
        bundleDirs: ["docs/decisions"],
        excludeGlobs: [],
        repoRoot: repo.root,
        verifiedBy: VERIFIED_BY,
      })
    );

    // Then - the three records, by path
    expect(candidates.map(({ filePath }) => filePath)).toStrictEqual([
      "docs/decisions/api/b.md",
      "docs/decisions/api/v2/a.md",
      "docs/decisions/z.md",
    ]);

    expect(skipped).toStrictEqual([]);
  });

  test("leaves out the files and folders the globs exclude, dot files included", () => {
    // Given - a README, a drafts folder, and a dot folder, each with a record
    repo.write("docs/decisions/a.md", draftRecord("A"));
    repo.write("docs/decisions/README.md", draftRecord("Excluded"));
    repo.write("docs/decisions/api/README.md", draftRecord("Excluded"));
    repo.write("docs/decisions/drafts/b.md", draftRecord("Excluded"));
    repo.write("docs/decisions/.hidden/c.md", draftRecord("Excluded"));

    // When - loading with those excluded
    const { candidates, skipped } = unwrap(
      loadCandidates({
        bundleDirs: ["docs/decisions"],
        excludeGlobs: [
          "**/README.md",
          "docs/decisions/drafts",
          "docs/decisions/.*",
        ],
        repoRoot: repo.root,
        verifiedBy: VERIFIED_BY,
      })
    );

    // Then - only the record, nothing reported as skipped
    expect(candidates.map(({ filePath }) => filePath)).toStrictEqual([
      "docs/decisions/a.md",
    ]);

    expect(skipped).toStrictEqual([]);
  });

  test("lists a record once when one bundle holds another", () => {
    // Given - a bundle inside another, each with a record
    repo.write("docs/a.md", draftRecord("A"));
    repo.write("docs/decisions/b.md", draftRecord("B"));

    // When - loading the inner bundle first, then the outer one
    const { candidates } = unwrap(
      loadCandidates({
        bundleDirs: ["docs/decisions", "docs"],
        excludeGlobs: [],
        repoRoot: repo.root,
        verifiedBy: VERIFIED_BY,
      })
    );

    // Then - each once, under the first bundle that holds it
    expect(candidates.map(({ filePath }) => filePath)).toStrictEqual([
      "docs/decisions/b.md",
      "docs/a.md",
    ]);
  });

  test("never reads a folder git ignores, .git, or another clone", () => {
    // Given - a root bundle with an ignored folder and a nested clone
    repo.write(".gitignore", "node_modules/\n*.local.md\n");
    repo.write("a.md", draftRecord("A"));
    repo.write("b.local.md", draftRecord("B"));
    repo.write("node_modules/pkg/README.md", "---\nkey: [\n---\n");
    repo.write("vendor/spec/c.md", draftRecord("C"));
    repo.git("init", "--quiet", "vendor/spec");

    // When - loading the repo root as the bundle
    const { candidates, skipped } = unwrap(
      loadCandidates({
        bundleDirs: ["."],
        excludeGlobs: [],
        repoRoot: repo.root,
        verifiedBy: VERIFIED_BY,
      })
    );

    // Then - the records outside them, an ignored file included
    expect(candidates.map(({ filePath }) => filePath)).toStrictEqual([
      "a.md",
      "b.local.md",
    ]);

    expect(skipped).toStrictEqual([]);
  });

  test("never follows a symlink to a folder", () => {
    // Given - a link inside the bundle to a folder of records outside it
    repo.write("docs/decisions/a.md", draftRecord("A"));
    repo.write("elsewhere/b.md", draftRecord("B"));

    symlinkSync(
      path.join(repo.root, "elsewhere"),
      path.join(repo.root, "docs/decisions/linked")
    );

    // When - loading the bundle
    const { candidates, skipped } = unwrap(
      loadCandidates({
        bundleDirs: ["docs/decisions"],
        excludeGlobs: [],
        repoRoot: repo.root,
        verifiedBy: VERIFIED_BY,
      })
    );

    // Then - only the record in the bundle itself
    expect(candidates.map(({ filePath }) => filePath)).toStrictEqual([
      "docs/decisions/a.md",
    ]);

    expect(skipped).toStrictEqual([]);
  });

  test("fails naming the bundle when git can't list what it ignores", () => {
    // Given - a record, and an index git can't read
    repo.write("docs/decisions/a.md", draftRecord("A"));
    repo.write(".git/index", "garbage\n");

    // When - loading the bundle
    const result = loadCandidates({
      bundleDirs: ["docs/decisions"],
      excludeGlobs: [],
      repoRoot: repo.root,
      verifiedBy: VERIFIED_BY,
    });

    // Then - git's reason, naming the bundle
    expect(result).toStrictEqual({
      isOk: false,
      reason:
        "Couldn't list the folders git ignores in docs/decisions: fatal: .git/index: index file smaller than expected",
    });
  });

  test("fails naming the bundle when a folder in it can't be listed", () => {
    // Given - a folder in the bundle with no read permission
    repo.write("docs/decisions/locked/a.md", draftRecord("A"));
    chmodSync(path.join(repo.root, "docs/decisions/locked"), 0o000);

    // When - loading the bundle
    const result = loadCandidates({
      bundleDirs: ["docs/decisions"],
      excludeGlobs: [],
      repoRoot: repo.root,
      verifiedBy: VERIFIED_BY,
    });

    // Then - why, naming the bundle
    chmodSync(path.join(repo.root, "docs/decisions/locked"), 0o755);

    expect(result).toStrictEqual({
      isOk: false,
      reason: expect.stringMatching(
        /^docs\/decisions can't be listed: .*EACCES/u
      ) as string,
    });
  });
});
