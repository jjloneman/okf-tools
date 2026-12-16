import { rmSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { useCheck } from "#test/check";
import { record, ROOT_INDEX } from "#test/records";

import type { Outcome } from "./outcome.ts";

import * as blobs from "./git-blobs.ts";
import * as renames from "./git-renames.ts";
import * as arrivals from "./record-arrivals.ts";

vi.mock(import("./git-blobs.ts"), { spy: true });
vi.mock(import("./git-renames.ts"), { spy: true });
vi.mock(import("./record-arrivals.ts"), { spy: true });

/** The current test's scratch repo, and `okf check` over it. */
const { check, data, errors, repo } = useCheck();

/** The declaration a split moves out of `src/a.ts`. */
const HELPER = "export function helper(): number {\n  return 1;\n}\n";

/** A module that imports another, so moving it changes its import. */
const IMPORTER =
  'import { other } from "./other.ts";\n\nexport const a = other;\n';

/** The declaration that stays in `src/a.ts`. */
const RUN = "export function run(): number {\n  return 2;\n}\n";

/** How the branch's history may be shaped when its records are checked. */
const SHAPES = [
  "committed on a linear branch",
  "committed on a branch that merged main in",
  "committed on the merge commit a pull request checks out",
] as const;

/** What git read `readTextsAt` fails, for `failTextsAt` to pass others to. */
const { readTextsAt } = await vi.importActual<typeof blobs>("./git-blobs.ts");

/** A git call that fails, and what it read. */
type FailureRow = {
  /**
   * Make the call fail as given.
   *
   * @example `(failure) => { mock.mockReturnValue(failure); }`
   */
  breakGit: (failure: Outcome<never>) => void;

  /** What it read, which its error names. @example "the branch's changes" */
  description: string;
};

/** Build the signed-off record every test edits. */
function build(
  params: {
    /** Its `sources` entries. @example `["{ resource: ../src/a.ts }"]` */
    sources?: readonly string[];

    /** Its `superseded_by`. @example "b.md" */
    supersededBy?: string;
  } = {}
): string {
  const { sources = [cite("a")], supersededBy = "b.md" } = params;

  return record([
    "type: Decision",
    "status: stable",
    `superseded_by: ${supersededBy}`,
    'generated: { by: "claude-code/1", at: "2026-01-01T00:00:00Z" }',
    'verified: [{ by: "human:a", at: "2026-01-02T00:00:00Z" }]',
    "sources:",
    ...sources.map((entry) => `  - ${entry}`),
  ]);
}

/** Cite a module. @param name - Its path in `src/`, without `.ts`. */
function cite(name: string): string {
  return `{ id: a, resource: ../src/${name}.ts, title: "src/${name}.ts, counting" }`;
}

/** Commit the branch's work, then give its history a shape. */
function commitAs(shape: (typeof SHAPES)[number]): void {
  repo.commitAll("change");

  if (shape === SHAPES[0]) {
    return;
  }

  repo.git("switch", "--quiet", "main");
  repo.write("other.txt", "Other.\n");
  repo.commitAll("change main");

  if (shape === SHAPES[1]) {
    repo.git("switch", "--quiet", "branch");
    repo.git("merge", "--quiet", "--no-edit", "main");
  } else {
    repo.git("switch", "--quiet", "--create", "merge");
    repo.git("merge", "--quiet", "--no-ff", "--no-edit", "branch");
  }
}

/** Fail each read of one file's text at a commit. */
function failTextsAt(params: {
  /** The error to give. @example `{ isOk: false, reason: "git failed" }` */
  failure: Outcome<never>;

  /** The file, from the repo root. @example "kb/b.md" */
  filePath: string;
}): void {
  const { failure, filePath } = params;

  vi.mocked(blobs.readTextsAt).mockImplementation((read) =>
    read.names.every((name) => name.endsWith(filePath))
      ? failure
      : readTextsAt(read)
  );
}

/** Build another record, `B`, never signed off. @param body - Its last line. */
function other(body = "One."): string {
  return `${record(["type: Decision", "title: B"])}\n${body}\n`;
}

/** Build `B` signed off, then generated again at a later time, if given. */
function otherSigned(
  params: {
    /** Its last line. @example "Two." */
    body?: string;

    /** Its `generated.at`. @example "2026-01-03T00:00:00Z" */
    generatedAt?: string;
  } = {}
): string {
  const { body = "One.", generatedAt = "2026-01-01T00:00:00Z" } = params;
  const head = record([
    "type: Decision",
    "title: B",
    `generated: { by: "claude-code/1", at: "${generatedAt}" }`,
    'verified: [{ by: "human:a", at: "2026-01-02T00:00:00Z" }]',
  ]);

  return `${head}\n${body}\n`;
}

/** Run the check, and give `T006`'s messages. */
function readHits(): string[] {
  data.length = 0;
  check({ format: "json" });

  const report = JSON.parse(data.join("\n")) as {
    /** The findings. @example `[{ code: "T006", message: "…" }]` */
    findings: readonly {
      /** The rule's code. @example "T006" */
      code: string;

      /** What it says. @example "the body changed …" */
      message: string;
    }[];
  };

  return report.findings
    .filter(({ code }) => code === "T006")
    .map(({ message }) => message);
}

/** Delete a file. @param filePath - Its path from the repo root. */
function remove(filePath: string): void {
  rmSync(path.join(repo.root, filePath));
}

beforeEach(() => {
  // Restoring leaves a module's spies as the last test broke them.
  vi.resetAllMocks();
  repo.write("kb/index.md", ROOT_INDEX);
  repo.write("kb/a.md", build());
  repo.write("kb/b.md", other());
  repo.write("src/a.ts", `${HELPER}\n${RUN}`);
  repo.write("src/importer.ts", IMPORTER);
  repo.write("src/other.ts", "export const other = 1;\n");
  repo.commitAll("add the records");
  repo.git("switch", "--quiet", "--create", "branch");
});

describe.each(SHAPES)("T006 and a path that follows its file, %s", (shape) => {
  test("passes a source that follows a renamed file", () => {
    // Given - a renamed module, and the entry repointed as okf format does
    repo.write("src/lib/a.ts", repo.read("src/a.ts"));
    remove("src/a.ts");
    repo.write("kb/a.md", build({ sources: [cite("lib/a")] }));
    commitAs(shape);

    // When/Then - the sign-off holds
    expect(readHits()).toStrictEqual([]);
  });

  test("passes a source that follows a module moved with its imports", () => {
    // Given - a record signed off on a module that imports another
    repo.git("switch", "--quiet", "main");
    repo.write("kb/a.md", build({ sources: [cite("importer")] }));
    repo.commitAll("cite the importer");
    repo.git("switch", "--quiet", "--force-create", "branch");

    // When - it moves a folder deeper, so its import changes
    repo.write("src/lib/importer.ts", IMPORTER.replace("./", "../"));
    remove("src/importer.ts");
    repo.write("kb/a.md", build({ sources: [cite("lib/importer")] }));
    commitAs(shape);

    // Then - the sign-off holds
    expect(readHits()).toStrictEqual([]);
  });

  test("passes a source added for a split's new module", () => {
    // Given - a split, and the record citing both halves
    repo.write("src/a.ts", RUN);
    repo.write("src/b.ts", HELPER);

    repo.write(
      "kb/a.md",
      build({ sources: [cite("a"), "{ id: b, resource: ../src/b.ts }"] })
    );

    commitAs(shape);

    // When/Then - the sign-off holds
    expect(readHits()).toStrictEqual([]);
  });

  test("passes a path to a record that moved with a change", () => {
    // Given - another signed-off record
    repo.git("switch", "--quiet", "main");
    repo.write("kb/b.md", otherSigned());
    repo.commitAll("sign the other record off");
    repo.git("switch", "--quiet", "--force-create", "branch");

    // When - it's moved, edited and re-stamped, and the path to it repaired
    repo.write(
      "kb/sub/b.md",
      otherSigned({ body: "Two.", generatedAt: "2026-01-03T00:00:00Z" })
    );

    remove("kb/b.md");
    repo.write("kb/a.md", build({ supersededBy: "sub/b.md" }));
    commitAs(shape);

    // Then - the sign-off holds
    expect(readHits()).toStrictEqual([]);
  });

  test("passes a path to an unsigned record moved with its links", () => {
    // Given - a record no one signed off, which links to another
    repo.git("switch", "--quiet", "main");
    repo.write("kb/b.md", other("See [a](a.md)."));
    repo.commitAll("link the records");
    repo.git("switch", "--quiet", "--force-create", "branch");

    // When - it's moved as okf mv does, its link and the path to it repaired
    repo.write("kb/sub/b.md", other("See [a](../a.md)."));
    remove("kb/b.md");
    repo.write("kb/a.md", build({ supersededBy: "sub/b.md" }));
    commitAs(shape);

    // Then - the sign-off holds
    expect(readHits()).toStrictEqual([]);
  });

  test("fails a source repointed at an unrelated file", () => {
    // Given - the module deleted, and the entry pointed elsewhere
    remove("src/a.ts");
    repo.write("kb/a.md", build({ sources: [cite("other")] }));
    commitAs(shape);

    // When/Then - the key is named
    expect(readHits()).toStrictEqual([
      expect.stringMatching(/^the sources in its frontmatter changed/u),
    ]);
  });
});

describe("T006 and a path that follows its file", () => {
  test("follows a rename that isn't committed", () => {
    // Given - a module moved with git mv, and the entry repointed
    repo.git("mv", "src/a.ts", "src/moved.ts");
    repo.write("kb/a.md", build({ sources: [cite("moved")] }));

    // When/Then - the sign-off holds
    expect(readHits()).toStrictEqual([]);
  });

  test("follows a record to where its stub says it went", () => {
    // Given - a record rewritten whole as it moved, with a stub left
    repo.write(
      "kb/sub/b.md",
      `${record(["type: Guide", "title: New"])}\nNothing alike.\n`
    );

    repo.write(
      "kb/b.md",
      "---\ntype: Decision\nstatus: deprecated\nsuperseded_by: /sub/b.md\n---\n"
    );

    repo.write("kb/a.md", build({ supersededBy: "sub/b.md" }));

    // When/Then - the sign-off holds, unless the stub names another
    expect(readHits()).toStrictEqual([]);

    repo.write(
      "kb/b.md",
      "---\ntype: Decision\nstatus: deprecated\nsuperseded_by: /sub/c.md\n---\n"
    );

    expect(readHits()).toHaveLength(1);
  });

  test("fails a path repointed from a deleted record at an unrelated one", () => {
    // Given - one record deleted, and another added that isn't like it
    remove("kb/b.md");

    repo.write(
      "kb/c.md",
      `${record(["type: Guide", "title: C"])}\nNothing alike.\n`
    );

    repo.write("kb/a.md", build({ supersededBy: "c.md" }));
    repo.commitAll("repoint");

    // When/Then - the key is named
    expect(readHits()).toStrictEqual([
      expect.stringMatching(/^the superseded_by in its frontmatter changed/u),
    ]);
  });

  test("fails a path repointed at a record with the same body but another title", () => {
    // Given - one record deleted, and another added that differs in its title
    remove("kb/b.md");
    repo.write("kb/c.md", other().replace("title: B", "title: C"));
    repo.write("kb/a.md", build({ supersededBy: "c.md" }));
    repo.commitAll("repoint");

    // When/Then - the key is named
    expect(readHits()).toStrictEqual([
      expect.stringMatching(/^the superseded_by in its frontmatter changed/u),
    ]);
  });

  test("follows a record moved into a bundle from outside every one", () => {
    // Given - a record signed off on a file outside the bundles
    repo.git("switch", "--quiet", "main");
    repo.write("notes/c.md", other("See [a](../kb/a.md)."));
    repo.write("kb/a.md", build({ supersededBy: "../notes/c.md" }));
    repo.commitAll("cite the note");
    repo.git("switch", "--quiet", "--force-create", "branch");

    // When - the file moves into the bundle, its link and the path repaired
    repo.write("kb/c.md", other("See [a](a.md)."));
    remove("notes/c.md");
    repo.write("kb/a.md", build({ supersededBy: "c.md" }));
    repo.commitAll("move the note");

    // Then - the sign-off holds
    expect(readHits()).toStrictEqual([]);
  });

  test("fails a followed source whose title was rewritten", () => {
    // Given - a renamed module, and the entry's title reworded with it
    repo.git("mv", "src/a.ts", "src/moved.ts");

    repo.write(
      "kb/a.md",
      build({ sources: ['{ id: a, resource: ../src/moved.ts, title: "New" }'] })
    );

    repo.commitAll("move and reword");

    // When/Then - the key is named
    expect(readHits()).toHaveLength(1);
  });

  test("follows a bare path out of a v0.2 bundle's root", () => {
    // Given - a v0.2 bundle, whose bare path named a record at its root
    const migrated = build({ supersededBy: "../b.md" });
    const bare = build();

    repo.git("switch", "--quiet", "main");
    repo.write("kb/index.md", ROOT_INDEX.replace("0.3", "0.2"));
    repo.write("kb/sub/d.md", bare.replace("../src/", "../../src/"));
    repo.commitAll("declare v0.2");
    repo.git("switch", "--quiet", "--force-create", "branch");

    // When - it's migrated, and the path anchored
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/sub/d.md", migrated.replace("../src/", "../../src/"));

    // Then - the sign-off holds
    expect(readHits()).toStrictEqual([]);
  });

  test.each([
    { description: "still there", isKept: true },
    { description: "deleted on the branch", isKept: false },
  ])(
    "fails a v0.2 bare path repointed from its own folder to the root, $description",
    ({ isKept }) => {
      // Given - a v0.2 bundle with a b.md in both folders
      repo.git("switch", "--quiet", "main");
      repo.write("kb/index.md", ROOT_INDEX.replace("0.3", "0.2"));
      repo.write("kb/sub/b.md", other("Two."));
      repo.write("kb/sub/d.md", build().replace("../src/", "../../src/"));
      repo.commitAll("declare v0.2");
      repo.git("switch", "--quiet", "--force-create", "branch");

      // When - the path, which named its own folder's, names the root's
      repo.write(
        "kb/sub/d.md",
        build({ supersededBy: "../b.md" }).replace("../src/", "../../src/")
      );

      if (!isKept) {
        remove("kb/sub/b.md");
      }

      // Then - the key is named
      expect(readHits()).toStrictEqual([
        expect.stringMatching(/^the superseded_by in its frontmatter changed/u),
      ]);
    }
  );

  test("reads a bundle with no index at the base as v0.2", () => {
    // Given - a bundle whose root index the branch adds
    repo.git("switch", "--quiet", "main");
    remove("kb/index.md");
    repo.write("kb/sub/d.md", build().replace("../src/", "../../src/"));
    repo.commitAll("drop the index");
    repo.git("switch", "--quiet", "--force-create", "branch");
    repo.write("kb/index.md", ROOT_INDEX);

    // When - a bare path to its root is anchored
    repo.write(
      "kb/sub/d.md",
      build({ supersededBy: "../b.md" }).replace("../src/", "../../src/")
    );

    // Then - the sign-off holds
    expect(readHits()).toStrictEqual([]);
  });

  test("follows sources moved with their record between bundles", () => {
    // Given - a record moved to another bundle as its module is renamed
    repo.write("docs/index.md", ROOT_INDEX);

    repo.write(
      "docs/a.md",
      build({ sources: [cite("moved")], supersededBy: "../kb/b.md" })
    );

    remove("kb/a.md");
    repo.git("mv", "src/a.ts", "src/moved.ts");
    repo.commitAll("move both");

    // When - both bundles are checked
    check({ bundleDirs: ["docs", "kb"], format: "json" });

    // Then - the sign-off holds where it is now
    expect(data.join("\n")).not.toContain("T006");
  });
});

describe("the git calls T006's moves cost", () => {
  test("makes none for records that didn't change, or only changed tags", () => {
    // Given - another record and the signed-off one's tags changed
    repo.write("kb/b.md", other("Two."));

    repo.write(
      "kb/a.md",
      build().replace("status: stable", "status: stable\ntags: [a]")
    );

    // When - the repo is checked
    readHits();

    // Then - no diff is read for the branch
    expect(renames.listExactChanges).not.toHaveBeenCalledWith(
      expect.objectContaining({ to: expect.any(String) as unknown })
    );
  });

  test("reads the branch's diff once a record's path changed", () => {
    // Given - a signed-off record whose path names another
    repo.write("kb/a.md", build({ supersededBy: "c.md" }));

    // When - the repo is checked
    readHits();

    // Then - the diff is read, so the test above can tell
    expect(renames.listExactChanges).toHaveBeenCalledWith(
      expect.objectContaining({ to: expect.any(String) as unknown })
    );
  });

  test.each<FailureRow>([
    {
      breakGit: (failure) => {
        vi.mocked(renames.readWorkingTree).mockReturnValue(failure);
      },
      description: "the working tree's changes",
    },
    {
      breakGit: (failure) => {
        vi.mocked(renames.listExactChanges).mockImplementation(({ to }) =>
          to === undefined
            ? { isOk: true, value: { renames: [], touched: new Set() } }
            : failure
        );
      },
      description: "the branch's changes",
    },
    {
      breakGit: (failure) => {
        vi.mocked(arrivals.readRecordOrigins).mockReturnValue(failure);
      },
      description: "where a record came from",
    },
    {
      breakGit: (failure) => {
        failTextsAt({ failure, filePath: "kb/index.md" });
      },
      description: "the bundle's version",
    },
    {
      breakGit: (failure) => {
        // With no index at the base, the bundle reads as v0.2, and only then
        // are the files its records name read, the module one cites included.
        vi.mocked(blobs.readTextsAt).mockImplementation((read) => {
          if (read.names.some((name) => name.endsWith("src/a.ts"))) {
            return failure;
          }

          return read.names.every((name) => name.endsWith("kb/index.md"))
            ? { isOk: true, value: new Map() }
            : readTextsAt(read);
        });
      },
      description: "which of the files it may name were there",
    },
    {
      breakGit: (failure) => {
        vi.mocked(arrivals.readRecordOrigins).mockReturnValue({
          isOk: true,
          value: [],
        });

        failTextsAt({ failure, filePath: "kb/b.md" });
      },
      description: "the record that is gone",
    },
  ])(
    "fails and says why when git can't read $description",
    ({ breakGit, description }) => {
      // Given - a path repointed from a deleted record, and a git call that
      // fails
      remove("kb/b.md");
      repo.write("kb/c.md", other("Two."));
      repo.write("kb/a.md", build({ supersededBy: "c.md" }));
      repo.commitAll("repoint");
      breakGit({ isOk: false, reason: `no ${description}` });

      // When/Then - the record still fails, with that call's reason beside it
      expect(readHits()).toStrictEqual([
        expect.stringContaining(
          "git couldn't say where every file it names went"
        ),
      ]);

      expect(errors).toContainEqual(
        expect.stringContaining(
          `no ${description}; T006 judges its paths as written.`
        )
      );
    }
  );
});
