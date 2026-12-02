import fc from "fast-check";
import { chmodSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import {
  DISK_SPELLING,
  draftRecord,
  unwrap,
  useTestRepo,
  VERIFIED_BY,
} from "#test/repo";

import {
  listBundleChanges,
  loadCandidate,
  loadCandidatesAt,
  readRecordText,
} from "./repo.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

describe("listBundleChanges", () => {
  test("lists the bundles' changes as git prints them", () => {
    // Given - a committed record, edited since, and a new one
    repo.write("docs/decisions/a.md", draftRecord("A"));
    repo.commitAll("add a");
    repo.write("docs/decisions/a.md", `${draftRecord("A")}\nMore.\n`);
    repo.write("docs/decisions/b.md", draftRecord("B"));

    // When - listing the changes in the bundle
    const changes = listBundleChanges({
      bundleDirs: ["docs/decisions"],
      repoRoot: repo.root,
    });

    // Then - both, and the edited one as a status path
    expect(unwrap(changes)).toMatchObject({
      paths: new Set(["docs/decisions/a.md", "docs/decisions/b.md"]),
      statusPaths: new Set(["docs/decisions/a.md"]),
    });
  });

  test.skipIf(!DISK_SPELLING.isCaseInsensitive)(
    "finds new records in folders renamed only in case on disk",
    () => {
      // Given - a bundle folder, and a folder in it, renamed only in case on
      // disk, with a new record in each and an edited one
      repo.write("docs/decisions/a.md", draftRecord("A"));
      repo.write("docs/decisions/sub/c.md", draftRecord("C"));
      repo.commitAll("add records");
      renameSync(
        path.join(repo.root, "docs/decisions"),
        path.join(repo.root, "docs/Decisions")
      );
      renameSync(
        path.join(repo.root, "docs/Decisions/sub"),
        path.join(repo.root, "docs/Decisions/Sub")
      );
      repo.write("docs/Decisions/a.md", `${draftRecord("A")}\nMore.\n`);
      repo.write("docs/Decisions/b.md", draftRecord("B"));
      repo.write("docs/Decisions/Sub/d.md", draftRecord("D"));

      // When - listing the changes in the bundle, as git's index spells it
      const changes = listBundleChanges({
        bundleDirs: ["docs/decisions"],
        repoRoot: repo.root,
      });

      // Then - every one, in the index's spelling of each folder
      expect(unwrap(changes)).toMatchObject({
        paths: new Set([
          "docs/decisions/a.md",
          "docs/decisions/b.md",
          "docs/decisions/sub/d.md",
        ]),
        statusPaths: new Set(["docs/decisions/a.md"]),
      });
    }
  );

  test("fails naming a bundle that can't be listed any more", () => {
    // Given - a bundle that's gone

    // When - listing its changes
    const changes = listBundleChanges({
      bundleDirs: ["docs/gone"],
      repoRoot: repo.root,
    });

    // Then - refused, naming it
    expect(changes).toStrictEqual({
      isOk: false,
      reason: expect.stringMatching(
        /^docs\/gone can't be listed: .*ENOENT/u
      ) as unknown,
    });
  });

  test("fails with git's reason when git status fails", () => {
    // Given - a bundle, and an index git can't read
    repo.write("docs/decisions/a.md", draftRecord("A"));
    repo.write(".git/index", "garbage\n");

    // When - listing its changes
    const changes = listBundleChanges({
      bundleDirs: ["docs/decisions"],
      repoRoot: repo.root,
    });

    // Then - git's failure, naming the bundle
    expect(changes).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining(
        "Couldn't read git status for docs/decisions"
      ) as unknown,
    });
  });
});

describe("loadCandidate", () => {
  test("explains a record that can't be read", () => {
    // Given - a record with no read permission
    repo.write("docs/decisions/a.md", draftRecord("A"));
    chmodSync(path.join(repo.root, "docs/decisions/a.md"), 0o000);

    // When - loading it
    const loaded = loadCandidate({
      filePath: "docs/decisions/a.md",
      repoRoot: repo.root,
      verifiedBy: VERIFIED_BY,
    });

    // Then - a reason naming the file and the error
    expect(loaded).toStrictEqual({
      kind: "unreadable",
      reason: expect.stringMatching(
        /^docs\/decisions\/a\.md can't be read: .*EACCES/u
      ) as string,
    });
  });
});

describe("loadCandidate, given bytes that aren't UTF-8", () => {
  test.each([
    {
      bytes: Buffer.concat([
        Buffer.from(draftRecord("A")),
        Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]),
      ]),
      description: "a Latin-1 byte in the body",
    },
    {
      bytes: Buffer.concat([
        Buffer.from("---\ntype: Decision\ntitle: caf"),
        Buffer.from([0xe9]),
        Buffer.from("\nstatus: draft\n---\n"),
      ]),
      description: "a Latin-1 byte in the frontmatter",
    },
    {
      bytes: Buffer.concat([
        Buffer.from(draftRecord("A")),
        Buffer.from([0xed, 0xa0, 0x80, 0x0a]),
      ]),
      description: "an encoded surrogate",
    },
  ])("refuses $description, rather than replace it", ({ bytes }) => {
    // Given - a record holding bytes that aren't valid UTF-8
    repo.write("docs/decisions/a.md", "");
    writeFileSync(path.join(repo.root, "docs/decisions/a.md"), bytes);

    // When - loading it
    const loaded = loadCandidate({
      filePath: "docs/decisions/a.md",
      repoRoot: repo.root,
      verifiedBy: VERIFIED_BY,
    });

    // Then - unreadable, naming the file and the encoding
    expect(loaded).toStrictEqual({
      kind: "unreadable",
      reason: "docs/decisions/a.md can't be read: it isn't valid UTF-8.",
    });
  });

  test("keeps a byte order mark in the text", () => {
    // Given - a record that opens with a byte order mark
    repo.write("docs/decisions/a.md", `\uFEFF${draftRecord("A")}`);

    // When - loading it
    const loaded = loadCandidate({
      filePath: "docs/decisions/a.md",
      repoRoot: repo.root,
      verifiedBy: VERIFIED_BY,
    });

    // Then - a record whose text still holds the mark
    expect(loaded).toMatchObject({
      candidate: { text: `\uFEFF${draftRecord("A")}` },
      kind: "record",
    });
  });
});

describe("readRecordText", () => {
  test("reads any bytes losslessly, or refuses them", () => {
    // Given - a scratch file to write each byte string to
    const filePath = "docs/decisions/a.md";
    const absolutePath = path.join(repo.root, filePath);

    repo.write(filePath, "");

    // When/Then - the text re-encodes to the bytes, or the read throws
    fc.assert(
      fc.property(
        fc.oneof(
          fc.uint8Array({ maxLength: 64 }),
          fc.string({ maxLength: 32, unit: "binary" }).map((text) => {
            return new Uint8Array(Buffer.from(text));
          })
        ),
        (bytes) => {
          writeFileSync(absolutePath, bytes);

          let text: string | undefined;

          try {
            text = readRecordText({ filePath, repoRoot: repo.root });
          } catch (error) {
            expect(error).toStrictEqual(new Error("it isn't valid UTF-8."));
          }

          const wasRead = readFileSync(absolutePath);

          return text === undefined || Buffer.from(text).equals(wasRead);
        }
      ),
      { numRuns: 300, seed: 27 }
    );
  });
});

describe("loadCandidatesAt", () => {
  test("leaves out excluded paths and reserved names at depth", () => {
    // Given - a nested record, a nested log, and an excluded record
    repo.write("docs/decisions/api/a.md", draftRecord("A"));
    repo.write("docs/decisions/api/log.md", draftRecord("Log"));
    repo.write("docs/decisions/drafts/b.md", draftRecord("B"));

    // When - loading all three, the drafts excluded
    const { candidates } = loadCandidatesAt({
      bundleDirs: ["docs/decisions"],
      excludeGlobs: ["docs/decisions/drafts"],
      filePaths: [
        "docs/decisions/api/a.md",
        "docs/decisions/api/log.md",
        "docs/decisions/drafts/b.md",
      ],
      repoRoot: repo.root,
      verifiedBy: VERIFIED_BY,
    });

    // Then - only the nested record
    expect(candidates.map(({ filePath }) => filePath)).toStrictEqual([
      "docs/decisions/api/a.md",
    ]);
  });

  test("keeps the record files among the paths, in the given order", () => {
    // Given - two records, a file outside the bundle, and the bundle's index
    repo.write("docs/decisions/a.md", draftRecord("A"));
    repo.write("docs/decisions/b.md", draftRecord("B"));
    repo.write("docs/decisions/index.md", draftRecord("Index"));
    repo.write("other/c.md", draftRecord("C"));

    // When - loading them, deleted path included
    const { candidates } = loadCandidatesAt({
      bundleDirs: ["docs/decisions"],
      excludeGlobs: [],
      filePaths: [
        "docs/decisions/b.md",
        "docs/decisions/deleted.md",
        "docs/decisions/index.md",
        "other/c.md",
        "docs/decisions/a.md",
      ],
      repoRoot: repo.root,
      verifiedBy: VERIFIED_BY,
    });

    // Then - the two records, in the given order
    expect(candidates.map(({ filePath }) => filePath)).toStrictEqual([
      "docs/decisions/b.md",
      "docs/decisions/a.md",
    ]);
  });
});

describe("loadCandidatesAt, given names in another Unicode form", () => {
  test("keeps a record whose folder the bundle names decomposed", () => {
    // Given - a composed folder, and the bundle spelled decomposed
    repo.write("docs/caf\u00e9/a.md", draftRecord("A"));

    // When - loading the path as git prints it, composed
    const { candidates } = loadCandidatesAt({
      bundleDirs: ["docs/cafe\u0301"],
      excludeGlobs: [],
      filePaths: ["docs/caf\u00e9/a.md"],
      repoRoot: repo.root,
      verifiedBy: VERIFIED_BY,
    });

    // Then - the record, since both name one folder
    expect(candidates.map(({ filePath }) => filePath)).toStrictEqual([
      "docs/caf\u00e9/a.md",
    ]);
  });
});
