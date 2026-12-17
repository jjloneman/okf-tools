/*
 * What `T007` reports when one branch moves a record and another stamps it
 * where it was, and the two are merged.
 */

import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  type RecordShape,
  useMergedHistory,
  writeRecord,
} from "#test/merged-history";
import { commitAtTime } from "#test/source-history";

import * as blobs from "./git-blobs.ts";
import * as git from "./git.ts";

vi.mock(import("./git-blobs.ts"), { spy: true });
vi.mock(import("./git.ts"), { spy: true });

/** The current test's history. */
const { commit, data, errors, fork, merge, readFindings, repo } =
  useMergedHistory();

/** The real `runGit`, for a test that fails one call to pass others to. */
const { runGit } = await vi.importActual<typeof git>("./git.ts");

/** The real `readTextsAt`, for the same. */
const { readTextsAt } = await vi.importActual<typeof blobs>("./git-blobs.ts");

/** A module the record cites. */
const RUN = "export function run(): number {\n  return 2;\n}\n";

/** An edit to its code. */
const EDIT = { "src/a.ts": RUN.replace("2", "3") };

/** Another edit to it. */
const LATER_EDIT = { "src/a.ts": RUN.replace("2", "4") };

/** The move of the record. */
const MOVE = { "kb/a.md": "kb/b.md" };

/** Commit the record, citing `src/a.ts` and signed off on the 1st. */
function addRecord(): void {
  commit({ files: { "src/a.ts": RUN }, record: stamp({}) });
}

/**
 * Move the record on `side`, stamp it at its old path on `main` after an edit
 * there, and merge them.
 */
function mergeStampAtOldPath(shape: Partial<RecordShape>): void {
  addRecord();

  fork({
    main: () => {
      commit({ files: EDIT });
      commit({ record: stamp(shape) });
    },
    side: () => {
      commit({ moves: MOVE });
    },
  });

  merge();
}

/** The record, citing `src/a.ts` and signed off on the 1st, as given. */
function stamp(shape: Partial<RecordShape>): RecordShape {
  return { cites: ["src/a.ts"], signOffs: [1], ...shape };
}

beforeEach(() => {
  // Restoring leaves a module's spies as the last test broke them.
  vi.resetAllMocks();
});

describe("a record one side moved and the other stamped where it was", () => {
  test.each([
    { description: "re-stamp", shape: { generated: 2 } },
    { description: "sign-off", shape: { signOffs: [1, 2] } },
  ])("reports nothing its $description saw", ({ shape }) => {
    // Given - an edit the stamp at the old path saw
    mergeStampAtOldPath(shape);

    // When - checking it
    const findings = readFindings();

    // Then - nothing
    expect(findings).toStrictEqual([]);
  });

  test("reports nothing it saw when the moving side is merged into", () => {
    // Given - the moving side, with main merged in
    addRecord();

    fork({
      main: () => {
        commit({ files: EDIT });
        commit({ record: stamp({ generated: 2 }) });
      },
      side: () => {
        commit({ moves: MOVE });
      },
    });

    repo.git("switch", "--quiet", "side");
    merge({}, "main");

    // When - checking it
    const findings = readFindings();

    // Then - nothing
    expect(findings).toStrictEqual([]);
  });

  test("reports nothing it saw when the record moved twice", () => {
    // Given - a side that moved the record on again, before the merge
    addRecord();

    fork({
      main: () => {
        commit({ files: EDIT, record: stamp({ generated: 2 }) });
      },
      side: () => {
        commit({ moves: MOVE });
        commit({ moves: { "kb/b.md": "kb/c.md" } });
      },
    });

    merge();

    // When - checking it
    const findings = readFindings();

    // Then - nothing
    expect(findings).toStrictEqual([]);
  });

  test("follows a source renamed after the merge", () => {
    // Given - a source renamed since, which the stamp saw
    mergeStampAtOldPath({ generated: 2 });

    commit({
      moves: { "src/a.ts": "src/b.ts" },
      record: stamp({ cites: ["src/b.ts"], generated: 2, path: "kb/b.md" }),
    });

    // When - checking it
    const findings = readFindings();

    // Then - nothing
    expect(findings).toStrictEqual([]);
  });

  test("reports an edit made after the stamp", () => {
    // Given - an edit since the merge
    mergeStampAtOldPath({ generated: 2 });
    commit({ files: LATER_EDIT });

    // When - checking it
    const findings = readFindings();

    // Then - the edit
    expect(findings).toStrictEqual(["T007 src/a.ts"]);
  });

  test("reports the moving side's edit", () => {
    // Given - the moving side edited the source, which main's stamp never saw
    addRecord();

    fork({
      main: () => {
        commit({ record: stamp({ signOffs: [1, 2] }) });
      },
      side: () => {
        commit({ moves: MOVE });
        commit({ files: EDIT });
      },
    });

    merge();

    // When - checking it
    const findings = readFindings();

    // Then - the edit
    expect(findings).toStrictEqual(["T007 src/a.ts"]);
  });

  test("reports an edit whose stamp the merge didn't keep", () => {
    // Given - a merge that kept main's edit, and put the older stamp back
    addRecord();

    fork({
      main: () => {
        commit({ files: EDIT, record: stamp({ generated: 2 }) });
      },
      side: () => {
        commit({ moves: MOVE });
      },
    });

    merge({ record: stamp({ path: "kb/b.md" }) });

    // When - checking it
    const findings = readFindings();

    // Then - the edit, since the record no longer claims that check
    expect(findings).toStrictEqual(["T007 src/a.ts"]);
  });

  test.each([
    {
      description: "sign-off",
      dropped: { generated: 2, signOffs: [1, 2] },
      kept: { generated: 2 },
    },
    {
      description: "re-stamp",
      dropped: { generated: 2, signOffs: [1, 2] },
      kept: { signOffs: [1, 2] },
    },
  ])(
    "reports an edit only the $description the merge dropped saw",
    ({ dropped, kept }) => {
      // Given - main's two stamps, an edit between them, and a merge that
      // kept only the first
      addRecord();

      fork({
        main: () => {
          commit({ record: stamp(kept) });
          commit({ files: EDIT });
          commit({ record: stamp(dropped) });
        },
        side: () => {
          commit({ moves: MOVE });
        },
      });

      merge({ record: stamp({ ...kept, path: "kb/b.md" }) });

      // When - checking it
      const findings = readFindings();

      // Then - the edit, which the stamp it kept never saw
      expect(findings).toStrictEqual(["T007 src/a.ts"]);
    }
  );

  test("reads no other side when the record's own history wrote its stamp", () => {
    // Given - the moving side's own sign-off, the only one since the fork
    addRecord();

    fork({
      main: () => {
        commit({ files: EDIT });
      },
      side: () => {
        commit({ moves: MOVE });
        commit({ record: stamp({ path: "kb/b.md", signOffs: [1, 2] }) });
      },
    });

    merge();

    // When - checking it
    const findings = readFindings();

    // Then - the edit is noted, and the old path's history isn't read
    expect(findings).toStrictEqual(["T007 src/a.ts"]);

    expect(
      vi
        .mocked(git.runGit)
        .mock.calls.filter(
          ([{ args }]) =>
            args.includes("--full-history") && args.at(-1) === "kb/a.md"
        )
    ).toStrictEqual([]);
  });

  test("reports an edit only a later file at the old path saw", () => {
    // Given - main's sign-off, and a new record at the old path on the side
    // that moved it, signed off in the same moment with an edit
    addRecord();

    fork({
      main: () => {
        commit({ record: stamp({ signOffs: [1, 2] }) });
      },
      side: () => {
        commit({ moves: MOVE });

        commit({
          files: EDIT,
          record: stamp({ note: "Another.", signOffs: [2] }),
        });
      },
    });

    merge({
      files: {
        "kb/a.md": writeRecord(stamp({ note: "Another.", signOffs: [2] })),
        "kb/b.md": writeRecord(stamp({ signOffs: [1, 2] })),
      },
    });

    // When - checking it
    const findings = readFindings();

    // Then - the edit, since that record's sign-off isn't this one's
    expect(findings).toStrictEqual(["T007 src/a.ts"]);
  });

  test("names the newest stamp, whichever path it was at", () => {
    // Given - a sign-off on each side, the older one at the new path
    addRecord();

    fork({
      main: () => {
        repo.write("kb/a.md", writeRecord(stamp({ signOffs: [1, 3] })));
        commitAtTime({ at: "2031-01-01T00:00:00Z", message: "new", repo });
      },
      side: () => {
        commit({ moves: MOVE });

        repo.write("kb/b.md", writeRecord(stamp({ signOffs: [1, 2] })));
        commitAtTime({ at: "2030-01-01T00:00:00Z", message: "old", repo });
      },
    });

    const newest = repo.git("rev-parse", "--short", "main").trim();

    merge({
      files: { "kb/b.md": writeRecord(stamp({ signOffs: [1, 2, 3] })) },
    });

    commit({ files: EDIT });

    // When - checking it
    const findings = readFindings();

    // Then - the edit is noted against main's
    expect(findings).toStrictEqual(["T007 src/a.ts"]);

    expect(data.join("\n")).toContain(`last re-stamp or sign-off, ${newest};`);
  });

  test.each([
    {
      call: "the old path's history",
      isCall: (args: readonly string[]) =>
        args[0] === "log" && args.includes("--full-history"),
    },
    {
      call: "which side a stamp is on",
      isCall: (args: readonly string[]) =>
        args[0] === "rev-list" && args.includes("--stdin"),
    },
    {
      call: "the stamps' order",
      isCall: (args: readonly string[]) => args.includes("--no-walk=sorted"),
    },
    {
      call: "whether a side there ever had the record",
      isCall: (args: readonly string[]) =>
        args[0] === "rev-list" && args.includes("--full-history"),
    },
  ])("says why git couldn't tell $call, and skips the record", ({ isCall }) => {
    // Given - main's stamp, written in a merge of a branch that never had the
    // record, and a git that fails one call
    commit({ files: { "src/a.ts": RUN } });
    repo.git("switch", "--quiet", "--create", "older");
    commit();
    repo.git("switch", "--quiet", "main");
    commit({ record: stamp({}) });

    fork({
      main: () => {
        commit({ files: EDIT });
        merge({ record: stamp({ generated: 2 }) }, "older");
      },
      side: () => {
        commit({ moves: MOVE });
      },
    });

    merge();

    vi.mocked(git.runGit).mockImplementation((params) => {
      if (isCall(params.args)) {
        throw new Error("git failed");
      }

      return runGit(params);
    });

    // When - checking it
    const findings = readFindings();

    // Then - nothing is reported, and stderr says why
    expect(findings).toStrictEqual([]);

    expect(errors.join("\n")).toContain(
      "Couldn't tell which commits re-stamped or signed off kb/b.md: git failed; the source rules skip it."
    );
  });

  test("says why git couldn't read the old path's stamps", () => {
    // Given - a git that reads the record's own commits, and no others
    mergeStampAtOldPath({ generated: 2 });

    vi.mocked(blobs.readTextsAt)
      .mockImplementationOnce(readTextsAt)
      .mockReturnValueOnce({ isOk: false, reason: "git failed" });

    // When - checking it
    const findings = readFindings();

    // Then - nothing is reported, and stderr says why
    expect(findings).toStrictEqual([]);

    expect(errors.join("\n")).toContain(
      "Couldn't tell which commits re-stamped or signed off kb/b.md: git failed; the source rules skip it."
    );
  });
});
