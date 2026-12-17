/*
 * What `T007` and `T008` report of a cited file renamed, moved or split in a
 * history with a merge, where the record is re-stamped on one line only.
 */

import { describe, expect, test } from "vitest";

import { useMergedHistory } from "#test/merged-history";

/** The current test's history. */
const { commit, fork, merge, readFindings, repo } = useMergedHistory();

/** A declaration a split moves out of `src/a.ts`. */
const HELPER = "export function helper(): number {\n  return 1;\n}\n";

/** A module with no imports. */
const RUN = "export function run(): number {\n  return 2;\n}\n";

/** The same module with its code changed. */
const EDITED = RUN.replace("2", "3");

/** A module with an import, whose move changes it. */
const IMPORTING = 'import { b } from "./b.ts";\n\nexport const a = b;\n';

/** The same module, moved a folder down. */
const IMPORTING_MOVED = IMPORTING.replace("./b.ts", "../b.ts");

/** Move `src/a.ts` to `src/lib/a.ts` with its import changed. */
const MOVE = {
  files: { "src/lib/a.ts": IMPORTING_MOVED },
  moves: { "src/a.ts": "src/lib/a.ts" },
};

/** Rename `src/a.ts` to `src/b.ts`, and have the record follow it. */
const RENAME = {
  moves: { "src/a.ts": "src/b.ts" },
  record: { cites: ["src/b.ts"] },
};

/** Split `helper` out of `src/a.ts`, and have the record follow it. */
const SPLIT = {
  files: { "src/a.ts": RUN, "src/b.ts": HELPER },
  record: { cites: ["src/a.ts", "src/b.ts"] },
};

/** Commit the record, citing `src/a.ts`. @param text - The file's text. */
function addRecord(text: string = RUN): void {
  commit({
    files: { "src/a.ts": text, "src/lib/keep.ts": "" },
    record: { cites: ["src/a.ts"] },
  });
}

describe("a cited file in a history with a merge", () => {
  test.each([
    {
      build: () => {
        addRecord();

        fork({
          side: () => {
            commit(RENAME);
          },
        });

        merge();
      },
      description: "renamed on a merged branch",
    },
    {
      build: () => {
        addRecord();

        fork({
          side: () => {
            commit(RENAME);
          },
        });

        repo.git("switch", "--quiet", "side");
        merge({}, "main");
      },
      description: "renamed on a branch that merged main in",
    },
    {
      build: () => {
        addRecord(IMPORTING);

        fork({
          side: () => {
            commit({ ...MOVE, record: { cites: ["src/lib/a.ts"] } });
          },
        });

        merge();
      },
      description: "moved with its imports changed",
    },
    {
      build: () => {
        addRecord(`${HELPER}\n${RUN}`);

        fork({
          side: () => {
            commit(SPLIT);
          },
        });

        merge();
      },
      description: "split in two",
    },
    {
      build: () => {
        commit();
        fork({});
        merge();
        addRecord();
        commit(RENAME);
      },
      description: "renamed after an older merge",
    },
    {
      build: () => {
        addRecord();
        fork({});
        merge(RENAME);
      },
      description: "renamed in the merge itself",
    },
    {
      build: () => {
        addRecord();
        fork({});
        merge();
        repo.git("mv", "src/a.ts", "src/b.ts");
        repo.write("kb/a.md", repo.read("kb/a.md").replace("a.ts", "b.ts"));
      },
      description: "renamed in the working tree",
    },
    {
      build: () => {
        addRecord();

        fork({
          main: () => {
            commit(RENAME);
          },
          side: () => {
            commit({
              files: { "src/a.ts": EDITED },
              record: { cites: ["src/a.ts"], generated: 2 },
            });
          },
        });

        merge({ record: { cites: ["src/b.ts"], generated: 2 } });
      },
      description: "renamed on one side, edited and re-stamped on the other",
    },
    {
      build: () => {
        addRecord(`${HELPER}\n${RUN}`);

        fork({
          main: () => {
            commit({
              files: { "src/a.ts": `${HELPER.replace("1", "9")}\n${RUN}` },
            });
          },
          side: () => {
            commit(SPLIT);
          },
        });

        merge({ files: { "src/a.ts": RUN, "src/b.ts": HELPER } });
      },
      description: "split on one side, with the other's edit dropped",
    },
    {
      build: () => {
        addRecord();
        repo.git("branch", "third");

        fork({
          side: () => {
            commit(RENAME);
          },
        });

        repo.git("switch", "--quiet", "third");
        commit({ files: { "notes.txt": "third\n" } });
        repo.git("switch", "--quiet", "main");
        repo.git("merge", "--quiet", "--no-edit", "side", "third");
      },
      description: "renamed on one side of an octopus merge",
    },
    {
      build: () => {
        addRecord();
        repo.git("switch", "--quiet", "--orphan", "side");
        commit({ files: { "notes.txt": "root\n" } });
        repo.git("switch", "--quiet", "main");

        repo.git(
          "merge",
          "--quiet",
          "--no-edit",
          "--allow-unrelated-histories",
          "side"
        );

        commit(RENAME);
      },
      description: "renamed after a second root was merged in",
    },
  ])("isn't reported when $description", ({ build }) => {
    // Given - a history whose file holds what the record's re-stamp saw
    build();

    // When - checking it
    const findings = readFindings();

    // Then - nothing
    expect(findings).toStrictEqual([]);
  });

  test.each([
    {
      build: () => {
        addRecord();

        fork({
          main: () => {
            commit({ files: { "src/a.ts": EDITED } });
          },
          side: () => {
            commit(RENAME);
          },
        });

        merge();
      },
      description: "renamed on one side and edited on the other",
      expected: ["T007 src/b.ts"],
    },
    {
      build: () => {
        addRecord();

        fork({
          side: () => {
            commit(RENAME);
            commit({ files: { "src/b.ts": EDITED } });
          },
        });

        merge();
      },
      description: "renamed, then edited",
      expected: ["T007 src/b.ts"],
    },
    {
      build: () => {
        addRecord();

        fork({
          side: () => {
            commit(RENAME);
          },
        });

        merge({ files: { "src/b.ts": EDITED } });
      },
      description: "renamed, then edited in the merge itself",
      expected: ["T007 src/b.ts"],
    },
    {
      build: () => {
        addRecord();

        fork({
          main: () => {
            commit({ files: { "src/a.ts": EDITED } });
          },
          side: () => {
            commit({
              ...RENAME,
              record: { cites: ["src/b.ts"], generated: 2 },
            });
          },
        });

        merge();
      },
      description: "renamed and re-stamped, and edited on the other side",
      expected: ["T007 src/b.ts"],
    },
    {
      build: () => {
        addRecord();

        fork({
          side: () => {
            commit({ moves: RENAME.moves });

            commit({
              files: { "src/a.ts": EDITED },
              moves: { "src/b.ts": "src/a.ts" },
            });
          },
        });

        merge();
      },
      description: "renamed and moved back with an edit",
      expected: ["T007 src/a.ts"],
    },
    {
      build: () => {
        addRecord(IMPORTING);

        fork({
          main: () => {
            commit({ files: { "src/a.ts": `${IMPORTING}\n${RUN}` } });
          },
          side: () => {
            commit({ ...MOVE, record: { cites: ["src/lib/a.ts"] } });
          },
        });

        merge({ files: { "src/lib/a.ts": `${IMPORTING_MOVED}\n${RUN}` } });
      },
      description: "moved on one side and edited on the other",
      expected: ["T007 src/lib/a.ts"],
    },
    {
      build: () => {
        addRecord(`${HELPER}\n${RUN}`);

        fork({
          side: () => {
            commit(SPLIT);
          },
        });

        merge({ files: { "src/b.ts": HELPER.replace("1", "9") } });
      },
      description: "split, with the moved code edited",
      expected: ["T007 src/a.ts", "T007 src/b.ts"],
    },
    {
      build: () => {
        addRecord();

        fork({
          side: () => {
            commit({
              files: { "src/c.ts": HELPER },
              record: { cites: ["src/a.ts", "src/c.ts"] },
            });
          },
        });

        merge();
      },
      description: "cited since with no re-stamp",
      expected: ["T007 src/c.ts"],
    },
  ])("is reported when $description", ({ build, expected }) => {
    // Given - a history whose file holds code no re-stamp saw
    build();

    // When - checking it
    const findings = readFindings();

    // Then - the file
    expect(findings).toStrictEqual(expected);
  });

  test("is followed across merges that cross", () => {
    // Given - two branches that merged each other, the record re-stamped on
    // one, then its file renamed on the other
    addRecord();

    fork({
      main: () => {
        commit({ record: { cites: ["src/a.ts"], generated: 2 } });
      },
    });

    repo.git("branch", "before");
    merge();
    repo.git("switch", "--quiet", "side");
    merge({}, "before");
    commit({ ...RENAME, record: { cites: ["src/b.ts"], generated: 2 } });
    repo.git("switch", "--quiet", "main");
    merge();

    // When - checking it, then again once main edits the file too
    const findings = readFindings();
    commit({ files: { "src/b.ts": EDITED } });
    const edited = readFindings();

    // Then - only the edit is reported
    expect(findings).toStrictEqual([]);
    expect(edited).toStrictEqual(["T007 src/b.ts"]);
  });

  test("is named by its new path, for the record to follow", () => {
    // Given - a file renamed on a merged branch, its record left behind
    addRecord();

    fork({
      side: () => {
        commit({ moves: RENAME.moves });
      },
    });

    merge();

    // When - checking it
    const findings = readFindings();

    // Then - the path it cites is gone
    expect(findings).toStrictEqual(["T008 src/a.ts"]);
  });
});
