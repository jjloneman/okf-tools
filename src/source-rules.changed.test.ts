import { describe, expect, test } from "vitest";

import { record } from "#test/repo";
import {
  commit,
  concept,
  findHits,
  GENERATED_AT,
  toSeconds,
} from "#test/source-rules";

describe("T007 source-changed", () => {
  test("warns about a source committed after the record was written", () => {
    // Given - a record citing a file with two later commits and an
    // earlier one
    const text = concept([
      "sources:",
      "  - resource: ../../src/a.ts",
      "  - resource: https://example.com/a",
    ]);
    const history = {
      "src/a.ts": [
        { at: toSeconds("2026-10-03T00:00:00Z"), commit: commit("b") },
        { at: toSeconds("2026-10-05T08:30:00Z"), commit: commit("a") },
        { at: toSeconds("2026-09-01T00:00:00Z"), commit: commit("c") },
      ],
    };

    // When - checking it
    const hits = findHits({
      code: "T007",
      history,
      paths: ["src/a.ts"],
      text,
    });

    // Then - a warning on the resource's line, naming the newest commit
    expect(hits).toStrictEqual([
      "5: info source ../../src/a.ts changed in aaaaaaa, at 2026-10-05T08:30:00Z, since the record was last written or signed off, at 2026-10-01T15:00:00Z; check the record still holds, then verify it again with okf verify, or edit it and re-stamp it if it no longer does",
    ]);
  });

  test("skips a source that changed only in its named imports", () => {
    // Given - a record citing two files committed after it, one of them
    // changed only in its named imports
    const text = concept([
      "sources:",
      "  - resource: ../../src/a.ts",
      "  - resource: ../../src/b.ts",
    ]);
    const history = {
      "src/a.ts": [
        { at: toSeconds("2026-10-05T08:30:00Z"), commit: commit("a") },
      ],
      "src/b.ts": [
        { at: toSeconds("2026-10-05T08:30:00Z"), commit: commit("b") },
      ],
    };

    // When - checking it
    const hits = findHits({
      code: "T007",
      history,
      importOnlyPaths: ["src/a.ts"],
      paths: ["src/a.ts", "src/b.ts"],
      text,
    });

    // Then - only the other file warns
    expect(hits).toStrictEqual([
      "6: info source ../../src/b.ts changed in bbbbbbb, at 2026-10-05T08:30:00Z, since the record was last written or signed off, at 2026-10-01T15:00:00Z; check the record still holds, then verify it again with okf verify, or edit it and re-stamp it if it no longer does",
    ]);
  });

  test("skips a source renamed to it with no change", () => {
    // Given - a record citing a file a later commit renamed whole from a
    // path the record cited when it was last re-stamped
    const text = concept(["sources: [{ resource: ../../src/a.ts }]"]);
    const history = {
      "src/a.ts": [
        { at: toSeconds("2026-10-05T08:30:00Z"), commit: commit("a") },
      ],
    };

    // When - checking it
    const hits = findHits({
      code: "T007",
      history,
      paths: ["src/a.ts"],
      renamedPaths: { "src/old.ts": "src/a.ts" },
      text,
    });

    // Then - the rename changed nothing the record says
    expect(hits).toStrictEqual([]);
  });

  test("skips a split module the record follows, and names where another's code went", () => {
    // Given - a record citing two modules a later commit split
    const text = concept([
      "sources:",
      "  - resource: ../../src/a.ts",
      "  - resource: ../../src/b.ts",
    ]);
    const change = {
      at: toSeconds("2026-10-05T08:30:00Z"),
      commit: commit("a"),
    };

    // When - checking it, with one of them followed
    const hits = findHits({
      code: "T007",
      history: { "src/a.ts": [change], "src/b.ts": [change] },
      paths: ["src/a.ts", "src/b.ts"],
      splitPaths: ["src/b.ts"],
      splitTargets: { "src/a.ts": ["src/c.ts"] },
      text,
    });

    // Then - only the other is noted, with where its code went
    expect(hits).toStrictEqual([
      "5: info source ../../src/a.ts changed in aaaaaaa, at 2026-10-05T08:30:00Z, since the record was last written or signed off, at 2026-10-01T15:00:00Z; a split moved code from it to src/c.ts, from the repo root, so cite there each claim about that code; check the record still holds, then verify it again with okf verify, or edit it and re-stamp it if it no longer does",
    ]);
  });

  test("warns about a source with uncommitted changes", () => {
    // Given - a record citing a file with uncommitted changes
    const text = concept(["sources: [{ resource: /refs/a.md }]"]);
    const history = {
      "kb/notes/a.md": [{ at: toSeconds(GENERATED_AT), commit: commit("r") }],
      "kb/refs/a.md": [
        { at: toSeconds("2026-10-06T00:00:00Z"), commit: undefined },
      ],
    };

    // When - checking it
    const hits = findHits({
      code: "T007",
      history,
      paths: ["kb/refs/a.md"],
      text,
    });

    // Then - a warning that says so
    expect(hits).toStrictEqual([
      "4: info source /refs/a.md has uncommitted changes since the record was last written or signed off, at 2026-10-01T15:00:00Z; check the record still holds, then verify it again with okf verify, or edit it and re-stamp it if it no longer does",
    ]);
  });

  test.each([
    {
      description: "a source changed before the record was written",
      history: {
        "src/a.ts": [{ at: toSeconds(GENERATED_AT), commit: commit("a") }],
      },
      lines: [],
    },
    {
      description:
        "a source changed before the record was written, for a record git lists no changes to",
      history: {
        "kb/notes/a.md": [],
        "src/a.ts": [{ at: toSeconds(GENERATED_AT), commit: commit("a") }],
      },
      lines: [],
    },
    {
      description: "a source changed before a later sign-off",
      history: {
        "src/a.ts": [
          { at: toSeconds("2026-10-05T00:00:00Z"), commit: commit("a") },
        ],
      },
      lines: ["verified: [{ by: human:a, at: 2026-10-06T00:00:00Z }]"],
    },
    {
      description:
        "a source changed before a later sign-off, beside one ahead of the clock",
      history: {
        "src/a.ts": [
          { at: toSeconds("2026-10-05T00:00:00Z"), commit: commit("a") },
        ],
      },
      lines: [
        "verified:",
        "  - { by: human:a, at: 2026-10-06T00:00:00Z }",
        "  - { by: human:b, at: 2999-01-01T00:00:00Z }",
      ],
    },
    {
      description: "a source changed in a commit that changed the record too",
      history: {
        "kb/notes/a.md": [
          { at: toSeconds("2026-10-05T00:00:00Z"), commit: commit("a") },
        ],
        "src/a.ts": [
          { at: toSeconds("2026-10-05T00:00:00Z"), commit: commit("a") },
        ],
      },
      lines: [],
    },
    {
      description:
        "uncommitted changes while the record has an uncommitted re-stamp too",
      history: {
        "kb/notes/a.md": [
          { at: toSeconds("2026-10-05T00:00:00Z"), commit: undefined },
        ],
        "src/a.ts": [
          { at: toSeconds("2026-10-05T00:00:00Z"), commit: undefined },
        ],
      },
      lines: [],
    },
  ])("passes $description", ({ history, lines }) => {
    // Given - a record citing the file
    const text = concept(["sources: [{ resource: ../../src/a.ts }]", ...lines]);

    // When - checking it
    const hits = findHits({
      code: "T007",
      history,
      paths: ["src/a.ts"],
      text,
    });

    // Then - nothing
    expect(hits).toStrictEqual([]);
  });

  test.each([
    {
      description: "uncommitted changes",
      expected:
        "4: info source ../../src/a.ts has uncommitted changes since the record was last written or signed off, at 2026-10-01T15:00:00Z; check the record still holds, then verify it again with okf verify, or edit it and re-stamp it if it no longer does",
      source: { at: toSeconds("2026-10-06T00:00:00Z"), commit: undefined },
    },
    {
      description: "a commit missing from the record's history",
      expected:
        "4: info source ../../src/a.ts changed in aaaaaaa, at 2026-09-20T00:00:00Z, which isn't in the history of the record's last re-stamp or sign-off, rrrrrrr; check the record still holds, then verify it again with okf verify, or edit it and re-stamp it if it no longer does",
      source: { at: toSeconds("2026-09-20T00:00:00Z"), commit: commit("a") },
    },
  ])(
    "warns about $description while the record's uncommitted edit doesn't re-stamp it",
    ({ expected, source }) => {
      /*
       * Given - a record with an uncommitted edit that leaves generated and
       * verified as HEAD has them, such as an okf format fix, citing a file
       * changed before the record was written
       */
      const text = concept(["sources: [{ resource: ../../src/a.ts }]"]);
      const history = {
        "kb/notes/a.md": [
          { at: toSeconds("2026-10-06T00:00:00Z"), commit: undefined },
          { at: toSeconds("2026-09-01T00:00:00Z"), commit: commit("r") },
        ],
        "src/a.ts": [source],
      };

      // When - checking it
      const hits = findHits({
        code: "T007",
        hasUncommittedStamp: false,
        history,
        paths: ["src/a.ts"],
        text,
        unseen: source.commit === undefined ? [] : [source.commit.hash],
      });

      // Then - the change still warns, as it would once the edit is
      // committed
      expect(hits).toStrictEqual([expected]);
    }
  );

  test.each([
    {
      at: "2026-09-15T00:00:00Z",
      description: "made before the record was written",
      expected:
        "4: info source ../../src/a.ts changed in aaaaaaa, at 2026-09-15T00:00:00Z, which isn't in the history of the record's last re-stamp or sign-off, rrrrrrr; check the record still holds, then verify it again with okf verify, or edit it and re-stamp it if it no longer does",
      record: [{ at: toSeconds(GENERATED_AT), commit: commit("r") }],
    },
    {
      at: "2026-10-05T00:00:00Z",
      description: "made after an uncommitted re-stamp's time",
      expected:
        "4: info source ../../src/a.ts changed in aaaaaaa, at 2026-10-05T00:00:00Z, which isn't in the history of the record's last re-stamp or sign-off, rrrrrrr; check the record still holds, then verify it again with okf verify, or edit it and re-stamp it if it no longer does",
      record: [
        { at: toSeconds("2026-10-06T00:00:00Z"), commit: undefined },
        { at: toSeconds("2026-09-01T00:00:00Z"), commit: commit("r") },
      ],
    },
  ])(
    "warns about a commit missing from the record's history, $description",
    ({ at, expected, record: own }) => {
      // Given - a record whose commits don't have its source's commit in
      // their history
      const text = concept(["sources: [{ resource: ../../src/a.ts }]"]);
      const history = {
        "kb/notes/a.md": own,
        "src/a.ts": [{ at: toSeconds(at), commit: commit("a") }],
      };

      // When - checking it
      const hits = findHits({
        code: "T007",
        history,
        paths: ["src/a.ts"],
        text,
        unseen: [commit("a").hash],
      });

      // Then - a warning naming the record's last re-stamp or sign-off
      expect(hits).toStrictEqual([expected]);
    }
  );

  test.each([
    {
      at: "2026-10-05T00:00:00Z",
      description:
        "a commit in the record's history, committed after it was written",
      record: [{ at: toSeconds(GENERATED_AT), commit: commit("r") }],
      unseen: [],
    },
    {
      at: "2026-09-20T00:00:00Z",
      description:
        "a commit missing from the record's history, before an uncommitted re-stamp's time",
      record: [
        { at: toSeconds("2026-10-06T00:00:00Z"), commit: undefined },
        { at: toSeconds("2026-09-01T00:00:00Z"), commit: commit("r") },
      ],
      unseen: [commit("a").hash],
    },
    {
      at: "2026-10-05T00:00:00Z",
      description: "a commit git couldn't place in the record's history",
      record: [{ at: toSeconds(GENERATED_AT), commit: commit("r") }],
      unseen: undefined,
    },
  ])("passes $description", ({ at, record: own, unseen }) => {
    // Given - a record citing a file whose commit came before or after it
    const text = concept(["sources: [{ resource: ../../src/a.ts }]"]);
    const history = {
      "kb/notes/a.md": own,
      "src/a.ts": [{ at: toSeconds(at), commit: commit("a") }],
    };

    // When - checking it
    const hits = findHits({
      code: "T007",
      history,
      paths: ["src/a.ts"],
      text,
      unseen,
    });

    // Then - nothing
    expect(hits).toStrictEqual([]);
  });

  test("ignores a generated.at ahead of the clock", () => {
    // Given - a record generated in the future, signed off in 2026, citing a
    // file changed since the sign-off
    const text = record([
      "type: Decision",
      "generated: { by: claude-code/1.0, at: 2999-01-01T00:00:00Z }",
      "verified: [{ by: human:a, at: 2026-10-02T00:00:00Z }]",
      "sources: [{ resource: ../../src/a.ts }]",
    ]);
    const history = {
      "src/a.ts": [
        { at: toSeconds("2026-10-05T00:00:00Z"), commit: commit("a") },
      ],
    };

    // When - checking it
    const hits = findHits({
      code: "T007",
      history,
      paths: ["src/a.ts"],
      text,
    });

    // Then - the change still warns, against the sign-off
    expect(hits).toStrictEqual([
      "5: info source ../../src/a.ts changed in aaaaaaa, at 2026-10-05T00:00:00Z, since the record was last written or signed off, at 2026-10-02T00:00:00Z; check the record still holds, then verify it again with okf verify, or edit it and re-stamp it if it no longer does",
    ]);
  });

  test("ignores a sign-off ahead of the clock", () => {
    // Given - a record signed off in the future, citing a file changed since
    // it was generated
    const text = concept([
      "sources: [{ resource: ../../src/a.ts }]",
      "verified: [{ by: human:a, at: 2999-01-01T00:00:00Z }]",
    ]);
    const history = {
      "src/a.ts": [
        { at: toSeconds("2026-10-05T00:00:00Z"), commit: commit("a") },
      ],
    };

    // When - checking it
    const hits = findHits({
      code: "T007",
      history,
      paths: ["src/a.ts"],
      text,
    });

    // Then - the change still warns, against generated.at
    expect(hits).toStrictEqual([
      "4: info source ../../src/a.ts changed in aaaaaaa, at 2026-10-05T00:00:00Z, since the record was last written or signed off, at 2026-10-01T15:00:00Z; check the record still holds, then verify it again with okf verify, or edit it and re-stamp it if it no longer does",
    ]);
  });

  test("passes a record with no time it was written or signed off", () => {
    // Given - a record with no readable generated.at or verified.at
    const text = record([
      "type: Decision",
      "generated: { by: claude-code/1.0, at: soon }",
      "verified: [{ by: human:a }]",
      "sources: [{ resource: ../../src/a.ts }]",
    ]);
    const history = {
      "src/a.ts": [{ at: toSeconds(GENERATED_AT), commit: commit("a") }],
    };

    // When - checking it
    const hits = findHits({
      code: "T007",
      history,
      paths: ["src/a.ts"],
      text,
    });

    // Then - nothing to compare with
    expect(hits).toStrictEqual([]);
  });
});
