/*
 * What `T007` reports when a merge brings together a record's stamps from
 * two sides: which merges count as a check of the record, and which stamp
 * its sources are compared with, and what `T006` follows without one.
 */

import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  type RecordShape,
  useMergedHistory,
  writeRecord,
} from "#test/merged-history";
import { commitAtTime } from "#test/source-history";

import * as git from "./git.ts";

vi.mock(import("./git.ts"), { spy: true });

/** The current test's history. */
const { commit, errors, fork, merge, readFindings, repo } = useMergedHistory();

/** What git read `runGit` fails, for a test to pass others to. */
const { runGit } = await vi.importActual<typeof git>("./git.ts");

/** A declaration a split moves out of the module. */
const HELPER = "export function helper(): number {\n  return 1;\n}\n";

/** A module the record cites. */
const RUN = "export function run(): number {\n  return 2;\n}\n";

/** An edit to its code. */
const EDIT = { "src/a.ts": RUN.replace("2", "3") };

/** Commit the record, citing `src/a.ts` and signed off on the 1st. */
function addRecord(): void {
  commit({ files: { "src/a.ts": RUN }, record: stamp({ signOffs: [1] }) });
}

/** Rename the cited file, and have the record follow it, stamps as given. */
function rename(shape: Partial<RecordShape>): void {
  commit({
    moves: { "src/a.ts": "src/b.ts" },
    record: { ...shape, cites: ["src/b.ts"] },
  });
}

/** Commit the record with its stamps as given. */
function restamp(shape: Partial<RecordShape>): void {
  commit({ record: stamp(shape) });
}

/** The record, citing `src/a.ts`, with its stamps as given. */
function stamp(shape: Partial<RecordShape>): RecordShape {
  return { cites: ["src/a.ts"], ...shape };
}

beforeEach(() => {
  // Restoring leaves a module's spies as the last test broke them.
  vi.resetAllMocks();
});

describe("a merge that re-stamps a record one side doesn't hold", () => {
  /** Merge a side that added the record into `main`, which edits `src/a.ts`. */
  function mergeNewRecord(shape: Partial<RecordShape>): void {
    commit({ files: { "src/a.ts": RUN } });

    fork({
      main: () => {
        commit({ files: EDIT });
      },
      side: () => {
        restamp({});
      },
    });

    merge({ record: stamp({ note: "Merged.", ...shape }) });
  }

  test.each([
    { description: "re-stamp", shape: { generated: 2 } },
    { description: "sign-off", shape: { signOffs: [2] } },
  ])("reports nothing when its $description saw the edit", ({ shape }) => {
    // Given - a new record, stamped in the merge with main's edit
    mergeNewRecord(shape);

    // When - checking it
    const findings = readFindings();

    // Then - nothing, since main never had the record
    expect(findings).toStrictEqual([]);
  });

  test("reports the edit when the merge wrote no stamp", () => {
    // Given - a new record, reworded in the merge and not re-stamped
    mergeNewRecord({});

    // When - checking it
    const findings = readFindings();

    // Then - the edit, since no stamp saw it
    expect(findings).toStrictEqual(["T007 src/a.ts"]);
  });

  test("reports the edit when the other side had the record", () => {
    // Given - a side that deleted the record and edited its source, and a
    // merge that brought it back with a stamp of its own
    addRecord();

    fork({
      side: () => {
        repo.git("rm", "--quiet", "kb/a.md");
        commit({ files: EDIT });
      },
    });

    merge({ record: stamp({ generated: 2 }) });

    // When - checking it
    const findings = readFindings();

    // Then - the edit, since that side may have stamped the record
    expect(findings).toStrictEqual(["T007 src/a.ts"]);
  });

  test("reports the edit when the other side had the record on a branch", () => {
    // Given - main with a branch merged in that added the record and deleted
    // it again, which git leaves out of a file's history by default
    commit({ files: { "src/a.ts": RUN } });

    fork({
      main: () => {
        repo.git("switch", "--quiet", "--create", "nested");
        restamp({});
        repo.git("rm", "--quiet", "kb/a.md");
        commit({ files: EDIT });
        repo.git("switch", "--quiet", "main");
        merge({}, "nested");
      },
      side: () => {
        restamp({ note: "Side." });
      },
    });

    merge({ record: stamp({ generated: 2 }) });

    // When - checking it
    const findings = readFindings();

    // Then - the edit, since the branch may have stamped the record
    expect(findings).toStrictEqual(["T007 src/a.ts"]);
  });

  test("says why git couldn't tell, and skips the record", () => {
    // Given - a git that can't read whether a side ever had the record
    mergeNewRecord({ generated: 2 });

    vi.mocked(git.runGit).mockImplementation((params) => {
      if (params.args.includes("--full-history")) {
        throw new Error("git failed");
      }

      return runGit(params);
    });

    // When - checking it
    const findings = readFindings();

    // Then - nothing is reported, and stderr says why
    expect(findings).toStrictEqual([]);

    expect(errors.join("\n")).toContain(
      "Couldn't tell which commits re-stamped or signed off kb/a.md: git failed; the source rules skip it."
    );
  });
});

describe("a merge of two sides' sign-offs", () => {
  test("reports an edit neither sign-off saw", () => {
    // Given - both sides signed off, and one then edited the source
    addRecord();

    fork({
      main: () => {
        restamp({ signOffs: [1, 3] });
      },
      side: () => {
        restamp({ signOffs: [1, 2] });
        commit({ files: EDIT });
      },
    });

    merge({ record: stamp({ signOffs: [1, 2, 3] }) });

    // When - checking it
    const findings = readFindings();

    // Then - the edit, since the merge only kept both sign-offs
    expect(findings).toStrictEqual(["T007 src/a.ts"]);
  });

  test("reports an edit when one side moved the record", () => {
    // Given - one side moved the record and edited its source, and the
    // other re-stamped it where it was
    addRecord();

    fork({
      main: () => {
        restamp({ generated: 2, signOffs: [1, 2] });
      },
      side: () => {
        commit({ moves: { "kb/a.md": "kb/b.md" } });
        commit({ files: EDIT });
      },
    });

    merge();

    // When - checking it
    const findings = readFindings();

    // Then - the edit, since the merge only took the re-stamp
    expect(findings).toStrictEqual(["T007 src/a.ts"]);
  });

  test("reports nothing it re-stamped itself when one side moved the record", () => {
    // Given - one side moved the record and edited its source, the other
    // re-stamped it where it was, and the merge re-stamped it again
    addRecord();

    fork({
      main: () => {
        restamp({ generated: 2 });
      },
      side: () => {
        commit({ moves: { "kb/a.md": "kb/b.md" } });
        commit({ files: EDIT });
      },
    });

    merge({ record: stamp({ generated: 3, path: "kb/b.md" }) });

    // When - checking it
    const findings = readFindings();

    // Then - nothing, since the merge's own stamp saw the edit
    expect(findings).toStrictEqual([]);
  });

  test("reports nothing when no source changed", () => {
    // Given - both sides signed the same text off
    addRecord();

    fork({
      main: () => {
        restamp({ signOffs: [1, 3] });
      },
      side: () => {
        restamp({ signOffs: [1, 2] });
      },
    });

    merge({ record: stamp({ signOffs: [1, 2, 3] }) });

    // When - checking it
    const findings = readFindings();

    // Then - nothing
    expect(findings).toStrictEqual([]);
  });
});

describe("a source renamed after a merge of a record's stamps", () => {
  test.each([
    {
      build: () => {
        fork({
          main: () => {
            restamp({ generated: 2 });
          },
          side: () => {
            restamp({ generated: 3 });
          },
        });

        merge({ record: stamp({ generated: 4 }) });
        rename({ generated: 4 });
      },
      description: "the merge wrote a stamp of its own",
    },
    {
      build: () => {
        fork({});
        merge();
        restamp({ signOffs: [1, 2] });
        restamp({ signOffs: [2] });
        rename({ signOffs: [2] });
      },
      description: "an older sign-off was revoked",
    },
  ])("isn't reported when $description", ({ build }) => {
    // Given - a record whose last stamp saw every other
    addRecord();
    build();

    // When - checking it
    const findings = readFindings();

    // Then - nothing
    expect(findings).toStrictEqual([]);
  });

  test.each([
    {
      build: () => {
        fork({
          main: () => {
            commit({
              files: EDIT,
              record: stamp({ generated: 2, signOffs: [1] }),
            });
          },
        });

        merge({ record: stamp({ note: "Merged.", signOffs: [1] }) });
        rename({ note: "Merged.", signOffs: [1] });
      },
      description: "put an older stamp back",
    },
    {
      build: () => {
        fork({
          main: () => {
            commit({ files: EDIT, record: stamp({ signOffs: [1, 2] }) });
          },
        });

        merge({ record: stamp({ note: "Merged.", signOffs: [1] }) });
        rename({ note: "Merged.", signOffs: [1] });
      },
      description: "dropped the newest sign-off",
    },
    {
      build: () => {
        fork({
          main: () => {
            restamp({ signOffs: [1, 3] });
          },
          side: () => {
            restamp({ generated: 2, signOffs: [1] });
            commit({ files: EDIT });
          },
        });

        merge({ record: stamp({ generated: 2, signOffs: [1, 3] }) });
        rename({ generated: 2, signOffs: [1, 3] });
      },
      description: "took one side's stamp and the other's sign-off",
    },
    {
      build: () => {
        fork({
          main: () => {
            restamp({ signOffs: [1, 3] });
          },
          side: () => {
            restamp({ signOffs: [1, 2] });
          },
        });

        merge({ record: stamp({ signOffs: [1, 2, 3] }) });
        rename({ signOffs: [1, 2, 3] });
      },
      description: "kept two sign-offs that never saw each other",
    },
    {
      build: () => {
        fork({
          main: () => {
            restamp({ generated: 3, signOffs: [1] });
          },
          side: () => {
            restamp({ generated: 2, signOffs: [1] });
          },
        });

        const kept = { generated: 3, note: "Merged.", signOffs: [1] };

        merge({ record: stamp(kept) });
        rename(kept);
      },
      description: "kept one of two stamps that never saw each other",
    },
  ])("is reported when the merge $description", ({ build }) => {
    // Given - a record whose stamps can't say which version it was read at
    addRecord();
    build();

    // When - checking it
    const findings = readFindings();

    // Then - the new path
    expect(findings).toStrictEqual(["T007 src/b.ts"]);
  });

  test.each([
    {
      description: "sign-off",
      shape: { signOffs: [1, 2] },
    },
    {
      description: "re-stamp",
      shape: { generated: 2, signOffs: [1] },
    },
  ])(
    "is reported when its last $description was at a path no commit leads to",
    ({ shape }) => {
      // Given - a side that moved the record and stamped it with an edit,
      // merged with that stamp, but at the old path and without the edit
      addRecord();

      fork({
        side: () => {
          commit({ moves: { "kb/a.md": "kb/b.md" } });

          commit({
            files: EDIT,
            record: stamp({ ...shape, path: "kb/b.md" }),
          });
        },
      });

      merge({
        files: { "src/a.ts": RUN },
        moves: { "kb/b.md": "kb/a.md" },
        record: stamp({ ...shape, note: "Merged." }),
      });

      rename({ ...shape, note: "Merged." });

      // When - checking it
      const findings = readFindings();

      // Then - the new path, since that stamp saw other code
      expect(findings).toStrictEqual(["T007 src/b.ts"]);
    }
  );

  test("is reported when its newest sign-off was revoked", () => {
    // Given - a sign-off revoked after a merge, which looks the same as a
    // merge that dropped it
    addRecord();
    fork({});
    merge();
    restamp({ signOffs: [1, 2] });
    restamp({ signOffs: [1] });
    rename({ signOffs: [1] });

    // When - checking it
    const findings = readFindings();

    // Then - the new path
    expect(findings).toStrictEqual(["T007 src/b.ts"]);
  });

  test("is followed from an older stamp with a later clock", () => {
    // Given - a record whose second re-stamp has the earlier commit time
    commit({ files: { "src/a.ts": RUN } });
    repo.write("kb/a.md", writeRecord(stamp({ signOffs: [1] })));
    commitAtTime({ at: "2030-01-01T00:00:00Z", message: "add a", repo });
    commit({ files: EDIT, record: stamp({ generated: 2 }) });

    fork({
      side: () => {
        rename({ generated: 2 });
      },
    });

    merge();

    // When - checking it
    const findings = readFindings();

    // Then - nothing, since the second saw the first whatever its date
    expect(findings).toStrictEqual([]);
  });
});

describe("T006 and stamps that never saw each other", () => {
  /** Merge two sides' sign-offs, then branch off. */
  function branchAfterTwoSignOffs(): void {
    commit({
      files: { "src/a.ts": `${HELPER}\n${RUN}` },
      record: stamp({ signOffs: [1] }),
    });

    fork({
      main: () => {
        restamp({ signOffs: [1, 3] });
      },
      side: () => {
        restamp({ signOffs: [1, 2] });
      },
    });

    merge({ record: stamp({ signOffs: [1, 2, 3] }) });
    repo.git("switch", "--quiet", "--create", "branch");
  }

  test.each([
    {
      change: {
        moves: { "src/a.ts": "src/b.ts" },
        record: { cites: ["src/b.ts"], signOffs: [1, 2, 3] },
      },
      description: "a renamed file",
      noted: ["T007 src/b.ts"],
    },
    {
      change: {
        files: { "src/a.ts": RUN, "src/b.ts": HELPER },
        record: { cites: ["src/a.ts", "src/b.ts"], signOffs: [1, 2, 3] },
      },
      description: "a split's new module",
      noted: ["T007 src/a.ts", "T007 src/b.ts"],
    },
  ])("passes a source that follows $description", ({ change, noted }) => {
    // Given - a record T007 and T008 follow no file for
    branchAfterTwoSignOffs();

    // When - the branch's record follows its file
    commit(change);

    // Then - T007 notes it, and T006 reads the branch and passes it
    expect(readFindings()).toStrictEqual(noted);
    expect(readFindings(["T006"])).toStrictEqual([]);
  });

  test("fails a source repointed at an unrelated file", () => {
    // Given - the same record
    branchAfterTwoSignOffs();

    // When - the branch's record cites a file that never held its code
    commit({
      files: { "src/x.ts": "export const other = 3;\n" },
      record: { cites: ["src/x.ts"], signOffs: [1, 2, 3] },
    });

    // Then - T006 fails it
    expect(readFindings(["T006"])).toHaveLength(1);
  });
});
