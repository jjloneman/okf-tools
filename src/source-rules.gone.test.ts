import { describe, expect, test } from "vitest";

import { commit, concept, findHits, toSeconds } from "#test/source-rules";

describe("T008 source-gone", () => {
  test("fails a source git history has but the working tree doesn't", () => {
    // Given - a record citing a deleted file, a file that exists, and one
    // that never did
    const text = concept([
      "sources:",
      "  - resource: ../../src/gone.ts",
      "  - resource: ../../src/a.ts",
      "  - resource: ../../src/never.ts",
    ]);
    const change = {
      at: toSeconds("2026-09-01T00:00:00Z"),
      commit: commit("a"),
    };

    // When - checking it
    const hits = findHits({
      code: "T008",
      history: { "src/a.ts": [change], "src/gone.ts": [change] },
      paths: ["src/a.ts"],
      text,
    });

    // Then - an error about the deleted one alone
    expect(hits).toStrictEqual([
      "5: error source ../../src/gone.ts no longer exists, though git history has it; cite where it is now, or remove the source",
    ]);
  });

  test.each([
    {
      description: "as okf format writes it",
      expected:
        "4: error source ../../src/gone.ts#run was renamed with no change to ../../src/lib/new.ts#run; run okf format to cite it there, which keeps generated and status",
      importOnlyRenames: [],
      renamedTo: "src/lib/new.ts",
    },
    {
      description: "from the repo root when no resource can name it",
      expected:
        "4: error source ../../src/gone.ts#run was renamed with no change to src/new file.ts, from the repo root; cite it there by hand",
      importOnlyRenames: [],
      renamedTo: "src/new file.ts",
    },
    {
      description: "for a module moved with its imports changed",
      expected:
        "4: error source ../../src/gone.ts#run was moved to ../../src/lib/new.ts#run, with no change but its layout and where its imports come from; run okf format to cite it there, which keeps generated and status",
      importOnlyRenames: ["src/gone.ts"],
      renamedTo: "src/lib/new.ts",
    },
  ])(
    "names a source's new path $description",
    ({ expected, importOnlyRenames, renamedTo }) => {
      // Given - a record citing a file git renamed with no change, or none
      // but where its imports come from
      const text = concept(["sources: [{ resource: ../../src/gone.ts#run }]"]);

      // When - checking it
      const hits = findHits({
        code: "T008",
        history: {
          "src/gone.ts": [
            { at: toSeconds("2026-10-05T08:30:00Z"), commit: commit("a") },
          ],
        },
        importOnlyRenames,
        paths: [renamedTo],
        renamedPaths: { "src/gone.ts": renamedTo },
        text,
      });

      // Then - an error that says where it went
      expect(hits).toStrictEqual([expected]);
    }
  );

  test("says to cite renamed sources by hand when okf format can't", () => {
    // Given - a record citing two files git renamed, one resource anchored,
    // so the fix refuses the record
    const text = concept([
      "sources: [{ resource: &r ../../src/gone.ts }, { resource: ../../src/old.ts }]",
      "x-r: *r",
    ]);
    const change = {
      at: toSeconds("2026-10-05T08:30:00Z"),
      commit: commit("a"),
    };

    // When - checking it
    const hits = findHits({
      code: "T008",
      history: { "src/gone.ts": [change], "src/old.ts": [change] },
      paths: ["src/lib/gone.ts", "src/lib/old.ts"],
      renamedPaths: {
        "src/gone.ts": "src/lib/gone.ts",
        "src/old.ts": "src/lib/old.ts",
      },
      text,
    });

    // Then - the new paths, without a fix that would be refused, even for
    // the plain one
    expect(hits).toStrictEqual([
      "4: error source ../../src/gone.ts was renamed with no change to ../../src/lib/gone.ts; cite it there by hand",
      "4: error source ../../src/old.ts was renamed with no change to ../../src/lib/old.ts; cite it there by hand",
    ]);
  });

  test("finds a rename by the path's composed spelling", () => {
    // Given - a record citing a decomposed path that git renamed, and a
    // record citing the composed path it took
    const gone = "src/cafe\u0301.ts";
    const moved = "src/lib/caf\u00e9.ts";
    const history = {
      [gone]: [{ at: toSeconds("2026-10-05T08:30:00Z"), commit: commit("a") }],
      "src/lib/cafe\u0301.ts": [
        { at: toSeconds("2026-10-05T08:30:00Z"), commit: commit("a") },
      ],
    };
    const renamedPaths = { [gone.normalize("NFC")]: moved };

    // When - checking both
    const goneHits = findHits({
      code: "T008",
      history,
      renamedPaths,
      text: concept([`sources: [{ resource: ../../${gone} }]`]),
    });
    const changedHits = findHits({
      code: "T007",
      history,
      paths: ["src/lib/cafe\u0301.ts"],
      renamedPaths,
      text: concept(["sources: [{ resource: ../../src/lib/cafe\u0301.ts }]"]),
    });

    // Then - the rename is found both ways
    expect(goneHits).toStrictEqual([
      `4: error source ../../${gone} was renamed with no change to ${moved}, from the repo root; cite it there by hand`,
    ]);

    expect(changedHits).toStrictEqual([]);
  });

  test("fails a gone source when git couldn't place the record's commits", () => {
    // Given - a record citing a deleted file, with no unseen commits read
    const text = concept(["sources: [{ resource: ../../src/gone.ts }]"]);

    // When - checking it
    const hits = findHits({
      code: "T008",
      history: {
        "src/gone.ts": [
          { at: toSeconds("2026-10-05T08:30:00Z"), commit: commit("a") },
        ],
      },
      text,
      unseen: undefined,
    });

    // Then - the error it always gave
    expect(hits).toStrictEqual([
      "4: error source ../../src/gone.ts no longer exists, though git history has it; cite where it is now, or remove the source",
    ]);
  });
});
