import { describe, expect, test, vi } from "vitest";

import { useTestRepo } from "#test/repo";

import { type CheckedFile, readCheckedFile } from "./check-file.ts";
import { readSignedBases } from "./record-bases.ts";
import * as trivialEdit from "./trivial-edit.ts";

vi.mock(import("./trivial-edit.ts"), { spy: true });

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** A sign-off time two records share, as one batch signs them off. */
const BATCH = "2026-10-02T13:30:00Z";

/** Commit the files, and return the commit, as a full hash. */
function commitBase(files: Readonly<Record<string, string>>): string {
  for (const [filePath, text] of Object.entries(files)) {
    repo.write(filePath, text);
  }

  repo.commitAll("add the records");
  repo.git("switch", "--quiet", "-c", "side");

  return repo.git("rev-parse", "HEAD").trim();
}

/** Give each record its signed base, comparing every one. */
function readBases(params: {
  /** The base commit. @example "5e6f7a8b…" */
  baseCommit: string;

  /** The bundles' folders, `kb` when unset. @example `["docs", "kb"]` */
  bundleDirs?: readonly string[];

  /** The records. @example `[readFile({ filePath: "kb/a.md" })]` */
  files: readonly CheckedFile[];
}): ReturnType<typeof readSignedBases> {
  const { baseCommit, bundleDirs = ["kb"], files } = params;

  return readSignedBases({
    baseCommit,
    bundleDirs,
    comparedPaths: new Set(files.map(({ filePath }) => filePath)),
    doesExist: () => true,
    files,
    repoRoot: repo.root,
  });
}

/** Read a record from the working tree, with its own base copy. */
function readFile(params: {
  /** Its own copy on the base. @example `"---\ntype: Decision\n---\n"` */
  baseText?: string;

  /** Its bundle, `kb` when unset. @example "docs" */
  bundleDir?: string;

  /** Its path. @example "kb/a.md" */
  filePath: string;
}): CheckedFile {
  const { baseText, bundleDir = "kb", filePath } = params;

  return readCheckedFile({
    baseText,
    bundleDir,
    doesExist: () => true,
    filePath,
    text: repo.read(filePath),
  });
}

/** A fabricated record, signed off after it was generated. */
function signed(params: {
  /** When it was signed off. @example "2026-10-02T13:30:00Z" */
  at?: string;

  /** Its body. @example `"\nA.\n"` */
  body: string;

  /** Who signed it off. @example "human:a" */
  by?: string;

  /** More of its frontmatter lines. @example `["title: A"]` */
  more?: readonly string[];
}): string {
  const { at = BATCH, body, by = "human:a", more = [] } = params;

  return [
    "---",
    "type: Decision",
    ...more,
    "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
    `verified: [{ by: ${by}, at: ${at} }]`,
    `---${body}`,
  ].join("\n");
}

describe("readSignedBases", () => {
  test("gives a moved and edited record the base record its sign-off came from", () => {
    // Given - a signed-off record moved and edited on the branch
    const before = signed({ body: "\nA.\n" });
    const baseCommit = commitBase({ "kb/a.md": before });

    repo.git("rm", "--quiet", "kb/a.md");
    repo.write("kb/notes/a.md", signed({ body: "\nA, and more.\n" }));

    // When - reading its signed base, with no copy at its path
    const { files, skipped } = readBases({
      baseCommit,
      files: [readFile({ filePath: "kb/notes/a.md" })],
    });

    // Then - the record at its old path
    expect(files.map(({ baseText }) => baseText)).toStrictEqual([before]);
    expect(skipped).toStrictEqual([]);
  });

  test("reads each record of a moved folder once, not once for each other", () => {
    // Given - records signed off in one batch, then moved together
    const names = ["a", "b", "c", "d", "e"];
    const texts = names.map((name) => signed({ body: `\n${name}.\n` }));
    const baseCommit = commitBase(
      Object.fromEntries(
        names.map((name, index) => [`kb/${name}.md`, texts[index] ?? ""])
      )
    );

    repo.git("rm", "--quiet", "-r", "kb");

    for (const [index, name] of names.entries()) {
      repo.write(`kb/sub/${name}.md`, texts[index] ?? "");
    }

    const files = names.map((name) =>
      readFile({ filePath: `kb/sub/${name}.md` })
    );

    vi.mocked(trivialEdit.normalizeBody).mockClear();

    // When - reading their signed bases
    const bases = readBases({ baseCommit, files }).files;

    // Then - each gets its own, for one read of each body on either side
    expect(bases.map(({ baseText }) => baseText)).toStrictEqual(texts);

    expect(trivialEdit.normalizeBody).toHaveBeenCalledTimes(2 * names.length);
  });

  test("gives each of two swapped records the other's base copy", () => {
    // Given - two records signed off in one batch, then swapped
    const a = signed({ body: "\nA.\n" });
    const b = signed({ body: "\nB.\n" });
    const baseCommit = commitBase({ "kb/a.md": a, "kb/b.md": b });

    repo.write("kb/a.md", b);
    repo.write("kb/b.md", a);

    // When - reading their signed bases, each with its own path's copy
    const { files } = readBases({
      baseCommit,
      files: [
        readFile({ baseText: a, filePath: "kb/a.md" }),
        readFile({ baseText: b, filePath: "kb/b.md" }),
      ],
    });

    // Then - each gets the copy whose body it holds
    expect(files.map(({ baseText }) => baseText)).toStrictEqual([b, a]);
  });

  test.each([
    { description: "with the same keys", picked: 1, title: "B" },
    {
      description: "of the same body when no keys match",
      picked: 0,
      title: "C",
    },
  ])("picks the record $description", ({ picked, title }) => {
    // Given - two records with one body, signed off in one batch
    const texts = ["A", "B"].map((name) =>
      signed({ body: "\nSame.\n", more: [`title: ${name}`] })
    );
    const [a = "", b = ""] = texts;
    const baseCommit = commitBase({ "kb/a.md": a, "kb/b.md": b });

    // When - both are deleted, and one record takes their place
    repo.git("rm", "--quiet", "kb/a.md", "kb/b.md");

    repo.write(
      "kb/new.md",
      signed({ body: "\nSame.\n", more: [`title: ${title}`] })
    );

    const { files } = readBases({
      baseCommit,
      files: [readFile({ filePath: "kb/new.md" })],
    });

    // Then - the one that says what it says, or else the first
    expect(files.map(({ baseText }) => baseText)).toStrictEqual([
      texts[picked],
    ]);
  });

  test("searches for a record whose body matches its own copy but whose keys don't", () => {
    // Given - two records with one body, swapped
    const a = signed({ body: "\nSame.\n", more: ["title: A"] });
    const b = signed({ body: "\nSame.\n", more: ["title: B"] });
    const baseCommit = commitBase({ "kb/a.md": a, "kb/b.md": b });

    repo.write("kb/a.md", b);
    repo.write("kb/b.md", a);

    // When - reading their signed bases
    const { files } = readBases({
      baseCommit,
      files: [
        readFile({ baseText: a, filePath: "kb/a.md" }),
        readFile({ baseText: b, filePath: "kb/b.md" }),
      ],
    });

    // Then - each gets the copy whose title it holds
    expect(files.map(({ baseText }) => baseText)).toStrictEqual([b, a]);
  });

  test.each([
    {
      basePath: "docs/a.md",
      bundleDirs: ["docs", "kb"],
      description: "moved from another bundle, that bundle",
      expected: "docs",
    },
    {
      basePath: "old/kb/sub/a.md",
      bundleDirs: ["kb"],
      description: "moved with its bundle's folder, the old folder",
      expected: "old/kb",
    },
    {
      basePath: "notes/a.md",
      bundleDirs: ["kb"],
      description: "moved from outside any bundle, its own",
      expected: "kb",
    },
  ])("reads the paths of a record $description", (row) => {
    // Given - a signed-off record at another path on the base
    const { basePath, bundleDirs, expected } = row;
    const text = signed({ body: "\nA.\n" });
    const baseCommit = commitBase({ [basePath]: text });

    repo.git("rm", "--quiet", basePath);
    repo.write("kb/sub/a.md", text);

    // When - reading its signed base
    const { files } = readBases({
      baseCommit,
      bundleDirs,
      files: [readFile({ filePath: "kb/sub/a.md" })],
    });

    // Then - its old path, and the bundle its old paths resolve in
    expect(
      files.map((file) => [file.basePath, file.baseBundleDir])
    ).toStrictEqual([[basePath, expected]]);
  });

  test("keeps a record's own copy when it takes the body of one still at its path", () => {
    // Given - two records signed off in one batch, the first given the
    // second's body, which stays where it was
    const a = signed({ body: "\nA.\n" });
    const b = signed({ body: "\nB.\n" });
    const baseCommit = commitBase({ "kb/a.md": a, "kb/b.md": b });

    repo.write("kb/a.md", b);

    // When - reading its signed base
    const { files } = readBases({
      baseCommit,
      files: [readFile({ baseText: a, filePath: "kb/a.md" })],
    });

    // Then - its own, since the second's sign-off didn't move with the body
    expect(files.map(({ baseText }) => baseText)).toStrictEqual([a]);
  });

  test("gives a new record no base when one still at its path shares its sign-off", () => {
    // Given - a record on the base, and one new on the branch whose sign-off
    // has the same actor and date
    const at = "2026-10-02";
    const baseCommit = commitBase({
      "kb/a.md": signed({ at, body: "\nA.\n" }),
    });

    repo.write("kb/new.md", signed({ at, body: "\nN.\n" }));

    // When - reading its signed base
    const { files } = readBases({
      baseCommit,
      files: [readFile({ filePath: "kb/new.md" })],
    });

    // Then - none, so its sign-off reads as made on the branch
    expect(files.map(({ baseText }) => baseText)).toStrictEqual([undefined]);
  });

  test.each([
    {
      description: "never signed off",
      stub: "---\ntype: Decision\nstatus: deprecated\n---\n",
    },
    {
      description: "signed off since",
      stub: signed({ at: "2026-11-01T00:00:00Z", body: "\n" }),
    },
  ])(
    "gives a moved record with no body its base past a stub $description",
    ({ stub }) => {
      // Given - a signed-off record with no body, moved, then given one,
      // with a file that has no body either left where it was
      const before = signed({ body: "\n" });
      const baseCommit = commitBase({ "kb/a.md": before });

      repo.write("kb/a.md", stub);
      repo.write("kb/b.md", signed({ body: "\nA new claim.\n" }));

      // When - reading its signed base
      const { files } = readBases({
        baseCommit,
        files: [readFile({ filePath: "kb/b.md" })],
      });

      // Then - the record at its old path, though the body there is the same
      expect(files.map(({ baseText }) => baseText)).toStrictEqual([before]);
    }
  );

  test("keeps a record's own copy when no base record holds its sign-off", () => {
    // Given - a record signed off on the branch, one whose sign-off is
    // another actor's at a shared time, and one whose base copy settles it
    const same = signed({ body: "\nSame.\n", by: "human:b" });
    const baseCommit = commitBase({ "kb/same.md": same });

    repo.write(
      "kb/new.md",
      signed({ at: "2026-11-01T00:00:00Z", body: "\nN.\n" })
    );

    repo.write("kb/other.md", signed({ body: "\nO.\n" }));

    // When - reading their signed bases
    const { files } = readBases({
      baseCommit,
      files: [
        readFile({ filePath: "kb/new.md" }),
        readFile({ filePath: "kb/other.md" }),
        readFile({ baseText: same, filePath: "kb/same.md" }),
      ],
    });

    // Then - each keeps its own: none, none, and the settled one
    expect(files.map(({ baseText }) => baseText)).toStrictEqual([
      undefined,
      undefined,
      same,
    ]);
  });

  test("searches for no file that isn't a concept or wasn't compared", () => {
    /*
     * Given - an index, a file whose frontmatter doesn't parse, one with no
     * type, and a signed-off record the branch didn't change, on a base git
     * can't search
     */
    repo.write("kb/index.md", '---\nokf_version: "0.3"\n---\n');
    repo.write("kb/broken.md", "---\ntype: [\n---\n");
    repo.write("kb/untyped.md", "---\ntitle: U\n---\n");
    repo.write("kb/a.md", signed({ body: "\nA.\n" }));
    repo.commitAll("add them");
    const files = [
      readFile({ filePath: "kb/a.md" }),
      readFile({ filePath: "kb/broken.md" }),
      readFile({ filePath: "kb/index.md" }),
      readFile({ filePath: "kb/untyped.md" }),
    ];

    // When - comparing all but the record, against a commit git doesn't have
    const read = readSignedBases({
      baseCommit: "0".repeat(40),
      bundleDirs: ["kb"],
      comparedPaths: new Set(["kb/broken.md", "kb/index.md", "kb/untyped.md"]),
      doesExist: () => true,
      files,
      repoRoot: repo.root,
    });

    // Then - every file as it was, and none skipped
    expect(read).toStrictEqual({ files, skipped: [] });
  });

  test("skips each record that needed the search when git can't search", () => {
    // Given - a signed-off record new at its path, and an unsigned one
    repo.write("kb/a.md", signed({ body: "\nA.\n" }));
    repo.write("kb/b.md", "---\ntype: Decision\n---\n");
    repo.commitAll("add them");

    // When - reading their signed bases against a commit git doesn't have
    const { files, skipped } = readBases({
      baseCommit: "0".repeat(40),
      files: [
        readFile({ filePath: "kb/a.md" }),
        readFile({ filePath: "kb/b.md" }),
      ],
    });

    // Then - the signed one skipped, saying why, and the other kept
    expect(files.map(({ filePath }) => filePath)).toStrictEqual(["kb/b.md"]);

    expect(skipped).toStrictEqual([
      {
        path: "kb/a.md",
        reason: expect.stringMatching(
          /^Couldn't search the files at /u
        ) as unknown,
      },
    ]);
  });

  test("skips each record that needed the search when git can't read a file it found", () => {
    // Given - a base file whose name has a line break, holding the sign-off
    const baseCommit = commitBase({
      "kb/odd\nname.md": signed({ body: "\nO.\n" }),
    });

    repo.write("kb/a.md", signed({ body: "\nA.\n" }));

    // When - reading the new record's signed base
    const { skipped } = readBases({
      baseCommit,
      files: [readFile({ filePath: "kb/a.md" })],
    });

    // Then - skipped, saying why
    expect(skipped).toStrictEqual([
      {
        path: "kb/a.md",
        reason: `Couldn't read the records holding a sign-off at ${baseCommit}: git cat-file can't read a path with a line break`,
      },
    ]);
  });
});
