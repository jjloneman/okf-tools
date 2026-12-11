import { describe, expect, test } from "vitest";

import {
  BLOB,
  changed,
  DRAFT,
  NEW_DRAFT,
  NEXT_COMMIT,
  reviewThread,
} from "#test/review";

import type { CheckFinding } from "./check-engine.ts";

import {
  listRecordStates,
  type RecordState,
  settleThreads,
} from "./sign-off-states.ts";

describe("listRecordStates", () => {
  test.each<{
    /** What the row lists. @example "a draft outside the diff" */
    description: string;

    /** The drafts reported. @example `[DRAFT]` */
    drafts: CheckFinding[];

    /** The changed files and their blobs. @example `[["kb/a.md", BLOB]]` */
    files: [string, string][];

    /** The row listed, or none. @example `{ path: "kb/a.md", … }` */
    state: RecordState | undefined;

    /** The draft threads. @example `[reviewThread({})]` */
    threads: ReturnType<typeof reviewThread>[];
  }>([
    {
      description: "a changed draft with an open thread at its blob",
      drafts: [DRAFT],
      files: [["kb/a.md", BLOB]],
      state: {
        blob: BLOB,
        isChanged: true,
        path: "kb/a.md",
        state: "sign-off",
      },
      threads: [reviewThread({})],
    },
    {
      description: "a new draft with an open thread at its blob",
      drafts: [NEW_DRAFT],
      files: [["kb/a.md", BLOB]],
      state: {
        blob: BLOB,
        isChanged: false,
        path: "kb/a.md",
        state: "sign-off",
      },
      threads: [reviewThread({})],
    },
    {
      description: "a draft whose thread at its blob a person resolved",
      drafts: [DRAFT],
      files: [["kb/a.md", BLOB]],
      state: { isChanged: true, path: "kb/a.md", state: "draft" },
      threads: [reviewThread({ isResolved: true })],
    },
    {
      description: "a draft outside the diff",
      drafts: [DRAFT],
      files: [],
      state: { isChanged: true, path: "kb/a.md", state: "elsewhere" },
      threads: [],
    },
    {
      description: "a draft whose only thread names an older blob",
      drafts: [DRAFT],
      files: [["kb/a.md", BLOB]],
      state: { isChanged: true, path: "kb/a.md", state: "elsewhere" },
      threads: [reviewThread({ blob: "bbbb" })],
    },
    {
      description: "a draft whose thread someone else edited",
      drafts: [DRAFT],
      files: [["kb/a.md", BLOB]],
      state: { isChanged: true, path: "kb/a.md", state: "elsewhere" },
      threads: [reviewThread({ editor: "ann" })],
    },
    {
      description: "a record no longer reported, still changed",
      drafts: [],
      files: [["kb/a.md", "cccc"]],
      state: { isChanged: false, path: "kb/a.md", state: "settled" },
      threads: [reviewThread({ blob: "0", isResolved: true })],
    },
    {
      description: "a record no longer in the pull request",
      drafts: [],
      files: [],
      state: { isChanged: false, path: "kb/a.md", state: "removed" },
      threads: [reviewThread({ blob: "0", isResolved: true })],
    },
    {
      description: "a thread for another code",
      drafts: [],
      files: [["kb/a.md", BLOB]],
      state: undefined,
      threads: [reviewThread({ code: "W001" })],
    },
  ])("lists $description", ({ drafts, files, state, threads }) => {
    // When - listing
    const states = listRecordStates({
      drafts,
      files: changed(files),
      threads,
    });

    // Then - the one row, or none
    expect(states).toStrictEqual(state === undefined ? [] : [state]);
  });

  test("lists a record the pull request deletes as no longer in it", () => {
    // Given - the deleted record, with the base's blob GitHub lists for it
    const files = changed([["kb/a.md", BLOB]]);

    files.removed.add("kb/a.md");

    // When - listing
    const states = listRecordStates({
      drafts: [],
      files,
      threads: [reviewThread({ blob: "0", isResolved: true })],
    });

    // Then - removed, not settled
    expect(states).toStrictEqual([
      { isChanged: false, path: "kb/a.md", state: "removed" },
    ]);
  });

  test("lists one row per record, sorted by path", () => {
    // Given - two records, one with a superseded thread beside its own
    const drafts = [{ ...DRAFT, path: "kb/b.md" }, DRAFT];
    const threads = [
      reviewThread({ blob: "0", isResolved: true }),
      reviewThread({}),
      reviewThread({ path: "kb/b.md" }),
    ];

    // When - listing
    const states = listRecordStates({
      drafts,
      files: changed([
        ["kb/a.md", BLOB],
        ["kb/b.md", BLOB],
      ]),
      threads,
    });

    // Then - each once, in order
    expect(states.map(({ path, state }) => `${path} ${state}`)).toStrictEqual([
      "kb/a.md sign-off",
      "kb/b.md sign-off",
    ]);
  });
});

describe("listRecordStates, with the sign-off comment's lines", () => {
  /** Who left kb/a.md. */
  const LEFT_BY = { commentId: 9, login: "ann" };

  test.each([
    {
      description: "left at its blob, whatever its thread says",
      expected: {
        isChanged: true,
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
        isChanged: true,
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
        isChanged: true,
        path: "kb/a.md",
        state: "sign-off",
      },
      isBlocked: true,
      lineBlob: BLOB,
    },
  ])(
    "lists a record whose line says left as $description",
    ({ expected, isBlocked, lineBlob }) => {
      // Given - a left line, and an open thread at the record's blob
      const lines = new Map([
        [
          "kb/a.md",
          {
            blob: lineBlob,
            commit: NEXT_COMMIT,
            left: LEFT_BY,
            path: "kb/a.md",
          },
        ],
      ]);

      // When - listing
      const states = listRecordStates({
        drafts: [DRAFT],
        files: changed([["kb/a.md", BLOB]]),
        isBlocked,
        lines,
        threads: [reviewThread({})],
      });

      // Then - its state
      expect(states).toStrictEqual([expected]);
    }
  );
});

describe("settleThreads", () => {
  test("applies each action GitHub took, without reading the threads back", () => {
    // Given - a thread to edit, one to resolve, one left, and a new draft
    const edited = reviewThread({ blob: "bbbb", editor: "ann" });
    const resolved = reviewThread({ commentId: 8, path: "kb/b.md" });
    const left = reviewThread({ commentId: 9, path: "kb/c.md" });
    const posted = { ...DRAFT, path: "kb/d.md" };

    // When - settling
    const threads = settleThreads({
      actions: [
        {
          blob: BLOB,
          body: "new",
          commentId: 7,
          commit: NEXT_COMMIT,
          finding: DRAFT,
          kind: "update",
        },
        {
          body: "done",
          commentId: 8,
          kind: "resolve",
          path: "kb/b.md",
          threadId: resolved.id,
        },
        {
          blob: BLOB,
          body: "posted",
          commit: NEXT_COMMIT,
          finding: posted,
          kind: "create",
        },
        { finding: DRAFT, kind: "annotate" },
      ],
      threads: [edited, resolved, left],
    });

    // Then - each as GitHub now holds it, and the new one open at its blob
    expect(threads).toStrictEqual([
      {
        ...edited,
        blob: BLOB,
        commentBody: "new",
        commit: NEXT_COMMIT,
        editor: undefined,
      },
      { ...resolved, blob: "0", isResolved: true },
      left,
      {
        blob: BLOB,
        changedAt: undefined,
        code: "T001",
        commentBody: "posted",
        commentId: 0,
        commit: NEXT_COMMIT,
        editor: undefined,
        id: "posted:kb/d.md",
        isResolved: false,
        path: "kb/d.md",
        threadPath: "kb/d.md",
      },
    ]);

    expect(
      listRecordStates({
        drafts: [DRAFT, posted],
        files: changed([
          ["kb/a.md", BLOB],
          ["kb/d.md", BLOB],
        ]),
        threads,
      }).map(({ state }) => state)
    ).toStrictEqual(["sign-off", "removed", "removed", "sign-off"]);
  });
});
