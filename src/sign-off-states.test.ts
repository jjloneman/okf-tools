import { describe, expect, test } from "vitest";

import {
  BLOB,
  CHANGE_COMMIT,
  changed,
  DRAFT,
  FACTS,
  NEW_DRAFT,
  NEXT_COMMIT,
  sourceChanged,
} from "#test/review";

import type { CheckFinding } from "./check-report.ts";
import type { DraftLine, LeftBy } from "./sign-off-lines.ts";

import { listRecordStates, type RecordState } from "./sign-off-states.ts";

/** Who left kb/a.md. */
const LEFT_BY: LeftBy = { commentId: 9, login: "ann" };

/** The comment's line for kb/a.md, at the blob given, left as given. */
function lineFor(params: {
  /** The blob it names. @example "aaaa1111" */
  blob: string;

  /** Who left it, if anyone. @example `{ commentId: 9, login: "ann" }` */
  left?: LeftBy;
}): ReadonlyMap<string, DraftLine> {
  const { blob, left } = params;

  return new Map([
    [
      "kb/a.md",
      {
        blob,
        commit: NEXT_COMMIT,
        ...(left === undefined ? {} : { left }),
        path: "kb/a.md",
      },
    ],
  ]);
}

describe("listRecordStates", () => {
  test.each<{
    /** What the row lists. @example "a draft outside the diff" */
    description: string;

    /** The drafts reported. @example `[DRAFT]` */
    drafts: CheckFinding[];

    /** The changed files and their blobs. @example `[["kb/a.md", BLOB]]` */
    files: [string, string][];

    /** The comment's lines, if any. @example `lineFor({ blob: BLOB })` */
    lines?: ReadonlyMap<string, DraftLine>;

    /** The row listed. @example `{ path: "kb/a.md", … }` */
    state: RecordState;
  }>([
    {
      description: "a changed draft in the diff, with no line",
      drafts: [DRAFT],
      files: [["kb/a.md", BLOB]],
      state: {
        blob: BLOB,
        isNew: false,
        path: "kb/a.md",
        state: "sign-off",
      },
    },
    {
      description: "a new draft in the diff, whose line isn't left",
      drafts: [NEW_DRAFT],
      files: [["kb/a.md", BLOB]],
      lines: lineFor({ blob: BLOB }),
      state: {
        blob: BLOB,
        isNew: false,
        path: "kb/a.md",
        state: "sign-off",
      },
    },
    {
      description: "a draft outside the diff, whatever its line says",
      drafts: [DRAFT],
      files: [],
      lines: lineFor({ blob: BLOB, left: LEFT_BY }),
      state: { path: "kb/a.md", state: "elsewhere" },
    },
    {
      description: "a record its line named, no longer a draft but changed",
      drafts: [],
      files: [["kb/a.md", "cccc"]],
      lines: lineFor({ blob: BLOB }),
      state: { path: "kb/a.md", state: "settled" },
    },
    {
      description: "a record its line named, no longer in the pull request",
      drafts: [],
      files: [],
      lines: lineFor({ blob: "0" }),
      state: { path: "kb/a.md", state: "removed" },
    },
  ])("lists $description", ({ drafts, files, lines, state }) => {
    // When - listing
    const states = listRecordStates({
      drafts,
      files: changed(files),
      ...(lines === undefined ? {} : { lines }),
    });

    // Then - the one row
    expect(states).toStrictEqual([state]);
  });

  test("lists nothing for a changed file no draft or line names", () => {
    // When/Then - no row
    expect(
      listRecordStates({ drafts: [], files: changed([["kb/a.md", BLOB]]) })
    ).toStrictEqual([]);
  });

  test("lists a record the pull request deletes as no longer in it", () => {
    // Given - the deleted record, with the base's blob GitHub lists for it
    const files = changed([["kb/a.md", BLOB]]);

    files.removed.add("kb/a.md");

    // When - listing, from its line
    const states = listRecordStates({
      drafts: [],
      files,
      lines: lineFor({ blob: BLOB }),
    });

    // Then - removed, not settled
    expect(states).toStrictEqual([{ path: "kb/a.md", state: "removed" }]);
  });

  test("lists a draft the pull request adds as new", () => {
    // Given - a draft never signed off, which the pull request adds
    const files = changed([["kb/a.md", BLOB]]);

    files.added.add("kb/a.md");

    // When - listing
    const states = listRecordStates({ drafts: [NEW_DRAFT], files });

    // Then - new, waiting to be verified
    expect(states).toStrictEqual([
      {
        blob: BLOB,
        isNew: true,
        path: "kb/a.md",
        state: "sign-off",
      },
    ]);
  });

  test("lists one row per record, sorted by path", () => {
    // Given - two drafts, and a line for one of them
    const drafts = [{ ...DRAFT, path: "kb/b.md" }, DRAFT];

    // When - listing
    const states = listRecordStates({
      drafts,
      files: changed([
        ["kb/a.md", BLOB],
        ["kb/b.md", BLOB],
      ]),
      lines: lineFor({ blob: BLOB }),
    });

    // Then - each once, in order
    expect(states.map(({ path, state }) => `${path} ${state}`)).toStrictEqual([
      "kb/a.md sign-off",
      "kb/b.md sign-off",
    ]);
  });
});

describe("listRecordStates, with a left line", () => {
  test.each([
    {
      description: "left at its blob",
      expected: {
        left: LEFT_BY,
        path: "kb/a.md",
        state: "draft",
      },
      isBlocked: false,
      lineBlob: BLOB,
    },
    {
      description: "not left once it changed after",
      expected: {
        blob: BLOB,
        isNew: false,
        path: "kb/a.md",
        state: "sign-off",
      },
      isBlocked: false,
      lineBlob: "bbbb",
    },
    {
      description: "not left in a repo that blocks drafts",
      expected: {
        blob: BLOB,
        isNew: false,
        path: "kb/a.md",
        state: "sign-off",
      },
      isBlocked: true,
      lineBlob: BLOB,
    },
  ])(
    "lists a record whose line says left as $description",
    ({ expected, isBlocked, lineBlob }) => {
      // When - listing, its line left by ann
      const states = listRecordStates({
        drafts: [DRAFT],
        files: changed([["kb/a.md", BLOB]]),
        isBlocked,
        lines: lineFor({ blob: lineBlob, left: LEFT_BY }),
      });

      // Then - its state
      expect(states).toStrictEqual([expected]);
    }
  );
});

describe("listRecordStates, for a cited file's change", () => {
  test("names a draft's changed cited files, sorted, each once", () => {
    // Given - a draft whose two cited files changed, one in two commits
    const drafts = [
      DRAFT,
      sourceChanged({ cited: "src/b.ts", isSignedOff: false }),
      sourceChanged({ cited: "src/a.ts", isSignedOff: false }),
      sourceChanged({
        cited: "src/b.ts",
        commit: NEXT_COMMIT,
        isSignedOff: false,
      }),
    ];

    // When - listing
    const states = listRecordStates({
      drafts,
      files: changed([["kb/a.md", BLOB]]),
    });

    // Then - waiting, naming both files
    expect(states).toStrictEqual([
      {
        blob: BLOB,
        cited: ["src/a.ts", "src/b.ts"],
        isNew: false,
        path: "kb/a.md",
        state: "sign-off",
      },
    ]);
  });

  test.each<{
    /** What the row lists. @example "one in the diff" */
    description: string;

    /** The changed files. @example `[["kb/a.md", BLOB]]` */
    files: [string, string][];

    /** The blobs read at the head. @example `new Map()` */
    headBlobs?: ReadonlyMap<string, string>;

    /** The row listed. @example `{ state: "renew", … }` */
    state: RecordState;
  }>([
    {
      description: "one in the diff, to verify again at its blob",
      files: [["kb/a.md", BLOB]],
      state: {
        blob: BLOB,
        cited: ["src/a.ts"],
        path: "kb/a.md",
        signedOffAt: FACTS.signedOffAt,
        signedOffBy: FACTS.signedOffBy,
        state: "renew",
      },
    },
    {
      description: "one outside the diff, at the blob read at the head",
      files: [],
      headBlobs: new Map([["kb/a.md", "dddd"]]),
      state: {
        blob: "dddd",
        cited: ["src/a.ts"],
        path: "kb/a.md",
        signedOffAt: FACTS.signedOffAt,
        signedOffBy: FACTS.signedOffBy,
        state: "renew",
      },
    },
    {
      description: "one outside the diff whose blob wasn't read, elsewhere",
      files: [],
      state: { path: "kb/a.md", state: "elsewhere" },
    },
  ])(
    "lists a signed-off record as $description",
    ({ files, headBlobs, state }) => {
      // When - listing its T007
      const states = listRecordStates({
        drafts: [sourceChanged({ cited: "src/a.ts", isSignedOff: true })],
        files: changed(files),
        ...(headBlobs === undefined ? {} : { headBlobs }),
      });

      // Then - the one row
      expect(states).toStrictEqual([state]);
    }
  );

  test("lists a renewal with the display name its sign-off holds", () => {
    // Given - a T007 whose sign-off holds a name
    const finding = sourceChanged({ cited: "src/a.ts", isSignedOff: true });
    const named: CheckFinding = {
      ...finding,
      sourceChange: {
        commit: CHANGE_COMMIT,
        signedOffAt: FACTS.signedOffAt,
        signedOffBy: FACTS.signedOffBy,
        signedOffByDisplayName: "Ada Lovelace",
      },
    };

    // When - listing it
    const states = listRecordStates({
      drafts: [named],
      files: changed([["kb/a.md", BLOB]]),
    });

    // Then - the renewal carries the name
    expect(states).toStrictEqual([
      {
        blob: BLOB,
        cited: ["src/a.ts"],
        path: "kb/a.md",
        signedOffAt: FACTS.signedOffAt,
        signedOffBy: FACTS.signedOffBy,
        signedOffByDisplayName: "Ada Lovelace",
        state: "renew",
      },
    ]);
  });

  test("lists a record behind the base branch, naming only those files", () => {
    // Given - two cited files, one changed in a commit the head doesn't hold
    const drafts = [
      sourceChanged({ cited: "src/a.ts", isSignedOff: true }),
      sourceChanged({
        cited: "src/b.ts",
        commit: NEXT_COMMIT,
        isInHead: false,
        isSignedOff: true,
      }),
    ];

    // When - listing
    const states = listRecordStates({
      drafts,
      files: changed([["kb/a.md", BLOB]]),
    });

    // Then - behind, for the base branch's file
    expect(states).toStrictEqual([
      { cited: ["src/b.ts"], path: "kb/a.md", state: "behind" },
    ]);
  });

  test("lists nothing for a record with a T007 but no sign-off or T001", () => {
    // Given - a draft under okf.drafts: allow, which reports no T001
    const drafts = [sourceChanged({ cited: "src/a.ts", isSignedOff: false })];

    // When/Then - no row
    expect(
      listRecordStates({ drafts, files: changed([["kb/a.md", BLOB]]) })
    ).toStrictEqual([]);
  });

  test.each([
    {
      description: "renewed, once no T007 names it",
      isRemoved: false,
      state: "renewed",
    },
    {
      description: "removed, once the pull request deletes it",
      isRemoved: true,
      state: "removed",
    },
  ])(
    "lists a record its renewal line named as $description",
    ({ isRemoved, state }) => {
      // Given - its renewal line, and no finding
      const files = changed([["kb/a.md", BLOB]]);

      if (isRemoved) {
        files.removed.add("kb/a.md");
      }

      const lines = new Map([
        [
          "kb/a.md",
          {
            blob: BLOB,
            commit: CHANGE_COMMIT,
            isRenewal: true,
            path: "kb/a.md",
          },
        ],
      ]);

      // When - listing
      const states = listRecordStates({ drafts: [], files, lines });

      // Then - its state
      expect(states).toStrictEqual([{ path: "kb/a.md", state }]);
    }
  );
});
