import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";

import { BLOB, DRAFT, PULL_URL, reviewThread } from "#test/review";
import { NOW } from "#test/review-run";

import type { CheckFinding } from "./check-engine.ts";
import type { PullComment } from "./github-comments.ts";
import type { ChangedFiles } from "./github-files.ts";

import {
  findSignOffComment,
  listRecordStates,
  planSignOffComment,
  type RecordState,
  settleThreads,
} from "./sign-off-comment.ts";
import { planSignOff } from "./sign-off-plan.ts";

/** The hidden line that ends the comment. */
const MARKER = "<!-- okf-check: sign-off-comment -->";

/** The head commit the run checked. */
const COMMIT = "1234567890abcdef";

/** A draft on the fabricated record that was never signed off. */
const NEW_DRAFT: CheckFinding = {
  code: DRAFT.code,
  line: DRAFT.line,
  message: "the record's status is draft",
  path: DRAFT.path,
  rule: DRAFT.rule,
  severity: DRAFT.severity,
};

/** The fabricated record's link into the diff. */
const LINK = `[\`kb/a.md\`](${PULL_URL}/files#diff-${createHash("sha256").update("kb/a.md").digest("hex")})`;

/** The steps a comment gives when `okf.signers` names someone. */
const COMMAND_STEPS = [
  "**To sign off,** post one of these as a new comment on this conversation, with nothing before it. A reply in a review thread doesn't sign anything off.",
  "",
  "- **Every record that needs a sign-off:**",
  "",
  "  ```text",
  "  /okf verify all",
  "  ```",
  "",
  "- **One record:** the `/okf verify` line its review comment gives, when it gives one.",
  "- **Who can:** `ann` and `jj`, with write access to this repo.",
  "- **From a terminal:** run `okf verify` and push.",
  "",
  "The next CI run updates this comment.",
];

/** The text a planned comment would post or edit, or nothing. */
function bodyOf(action: ReturnType<typeof planSignOffComment>): string[] {
  return action.kind === "none" ? [] : action.body.split("\n");
}

/** The changed files, with their blobs, none removed. */
function changed(entries: readonly [string, string][]): ChangedFiles {
  return { blobs: new Map(entries), removed: new Set() };
}

/** A comment on the conversation, by the bot unless given. */
function comment(params: Partial<PullComment>): PullComment {
  return {
    body: `Draft records.\n\n${MARKER}`,
    id: 1,
    login: "github-actions[bot]",
    ...params,
  };
}

/** Plan the comment for the fabricated pull request, over the given parts. */
function plan(
  params: Partial<Parameters<typeof planSignOffComment>[0]>
): ReturnType<typeof planSignOffComment> {
  return planSignOffComment({
    commitId: COMMIT,
    drafts: [DRAFT],
    existing: undefined,
    files: changed([["kb/a.md", BLOB]]),
    now: NOW,
    pullUrl: PULL_URL,
    signers: ["ann", "jj"],
    threads: [reviewThread({})],
    ...params,
  });
}

describe("findSignOffComment", () => {
  test("finds the newest comment the bot made with the marker", () => {
    // Given - the bot's two, someone else's copy, and others without it
    const comments = [
      comment({ id: 3 }),
      comment({ id: 9, login: "mallory" }),
      comment({ id: 5, login: "github-actions" }),
      comment({ id: 4 }),
      comment({ body: "Thanks!", id: 8 }),
      comment({ id: 7, login: undefined }),
    ];

    // When/Then - the bot's newest
    expect(findSignOffComment(comments)?.id).toBe(5);
  });

  test("finds nothing when no comment holds the marker", () => {
    // When/Then - nothing
    expect(findSignOffComment([comment({ body: "Hi" })])).toBeUndefined();
  });
});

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
      state: { isChanged: true, path: "kb/a.md", state: "sign-off" },
      threads: [reviewThread({})],
    },
    {
      description: "a new draft with an open thread at its blob",
      drafts: [NEW_DRAFT],
      files: [["kb/a.md", BLOB]],
      state: { isChanged: false, path: "kb/a.md", state: "sign-off" },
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

  test("needs a sign-off for exactly the records /okf verify all signs", () => {
    // Given - drafts in every state a thread can leave them in
    const paths = ["a", "b", "c", "d", "e", "f"].map((name) => `kb/${name}.md`);
    const drafts = paths.map((path) => ({ ...DRAFT, path }));
    const files = changed(paths.slice(0, 5).map((path) => [path, BLOB]));
    const threads = [
      reviewThread({ path: "kb/a.md" }),
      reviewThread({ isResolved: true, path: "kb/b.md" }),
      reviewThread({ blob: "bbbb", path: "kb/c.md" }),
      reviewThread({ editor: "ann", path: "kb/d.md" }),
      reviewThread({ path: "kb/e.md", threadPath: "kb/x.md" }),
      reviewThread({ path: "kb/f.md" }),
    ];

    // When - listing, and planning `all` after every comment
    const listed = listRecordStates({ drafts, files, threads })
      .filter(({ state }) => state === "sign-off")
      .map(({ path }) => path);
    const signed = planSignOff({
      askedAt: "2026-12-10T00:00:00Z",
      files: files.blobs,
      requested: "all",
      retry: "",
      threads,
      unread: new Map(),
    }).sign;

    // Then - the same records
    expect(listed).toStrictEqual(["kb/a.md"]);
    expect(listed).toStrictEqual(signed);
  });
});

describe("planSignOffComment", () => {
  test("posts nothing on a pull request that never had a draft", () => {
    // When/Then - nothing
    expect(plan({ drafts: [], threads: [] })).toStrictEqual({ kind: "none" });
  });

  test("posts nothing for a draft the pull request doesn't change", () => {
    // When - a draft in scope only for citing a changed file
    const action = plan({
      drafts: [{ ...DRAFT, path: "kb/cites.md" }],
      files: changed([["src/x.ts", BLOB]]),
      threads: [],
    });

    // Then - nothing
    expect(action).toStrictEqual({ kind: "none" });
  });

  test("posts the drafts and the commands when okf.signers names anyone", () => {
    // When - planning the first comment
    const action = plan({});

    // Then - a new comment, listing the record and the commands
    expect(action.kind).toBe("create");

    expect(bodyOf(action)).toStrictEqual([
      "## 📝 Draft records",
      "",
      "**1 draft record**, 1 ready to sign off here.",
      "",
      `- ${LINK} · needs a new sign-off: it changed after its last one.`,
      "",
      ...COMMAND_STEPS,
      "",
      MARKER,
    ]);
  });

  test("gives okf verify alone when okf.signers names no one", () => {
    // When - planning with no signers, two drafts
    const action = plan({
      drafts: [NEW_DRAFT, { ...NEW_DRAFT, path: "kb/b.md" }],
      files: changed([
        ["kb/a.md", BLOB],
        ["kb/b.md", BLOB],
      ]),
      signers: [],
      threads: [reviewThread({}), reviewThread({ path: "kb/b.md" })],
    });

    // Then - the terminal step
    expect(bodyOf(action).slice(2, 9)).toStrictEqual([
      "**2 draft records**, 2 ready to sign off here.",
      "",
      `- ${LINK} · needs a sign-off.`,
      expect.stringMatching(/^- \[`kb\/b\.md`\]\(.*\) · needs a sign-off\.$/u),
      "",
      "**To sign off,** run `okf verify` in a terminal and push. The next CI run updates this comment.",
      "",
    ]);
  });

  test("says a repo that blocks drafts can't merge them", () => {
    // Given - one draft to sign, one left as a draft, both errors
    const blocked = { ...DRAFT, severity: "error" as const };
    const action = plan({
      drafts: [blocked, { ...blocked, path: "kb/b.md" }],
      files: changed([
        ["kb/a.md", BLOB],
        ["kb/b.md", BLOB],
      ]),
      signers: [],
      threads: [
        reviewThread({}),
        reviewThread({ isResolved: true, path: "kb/b.md" }),
      ],
    });

    // Then - both rows and the steps say so
    const item = String.raw`^- \[`;
    const file = "`kb\\/b\\.md`";
    const link = String.raw`\]\(.*\) · left as a draft:`;
    const resolved = String.raw` its review comment is resolved\.`;
    const unresolve = String.raw` To sign it off from here,`;
    const first = String.raw` unresolve that comment first\.`;
    const blocks = String.raw` This repo blocks drafts,`;
    const merge = String.raw` so it can't merge until it's signed off\.$`;

    expect(bodyOf(action)).toStrictEqual(
      expect.arrayContaining([
        expect.stringMatching(
          new RegExp(
            [item, file, link, resolved, unresolve, first, blocks, merge].join(
              ""
            ),
            "u"
          )
        ),
        "This repo blocks drafts with `okf.drafts: block`, so these records can't merge as drafts.",
      ])
    );
  });

  test("lists what can't be signed off from the conversation, without steps", () => {
    // When - a draft outside the diff, and one left as a draft
    const action = plan({
      drafts: [DRAFT, { ...DRAFT, path: "kb/z.md" }],
      threads: [reviewThread({ isResolved: true })],
    });

    // Then - no steps, and no ✅
    expect(bodyOf(action)).toStrictEqual([
      "## 📝 Draft records",
      "",
      "**2 draft records**, 0 ready to sign off here.",
      "",
      `- ${LINK} · left as a draft: its review comment is resolved. To sign it off from here, unresolve that comment first.`,
      "- `kb/z.md` · can't be signed off from this conversation, since it has no current review comment here: run `okf verify` in a terminal and push.",
      "",
      MARKER,
    ]);
  });

  test("says when nothing is waiting any more, keeping the rows", () => {
    // Given - the record signed off, and one removed
    const existing = comment({ id: 4 });

    // When - planning
    const action = plan({
      drafts: [],
      existing,
      files: changed([["kb/a.md", "cccc"]]),
      threads: [
        reviewThread({ blob: "0", isResolved: true }),
        reviewThread({ blob: "0", isResolved: true, path: "kb/gone.md" }),
      ],
    });

    // Then - an edit of that comment, with the commit and the time
    expect(action).toMatchObject({ commentId: 4, kind: "update" });

    expect(bodyOf(action)).toStrictEqual([
      "## 📝 Draft records",
      "",
      `✅ **Nothing is waiting for a sign-off** at [\`1234567\`](${PULL_URL}/commits/${COMMIT}), checked December 9, 2026, 18:04 UTC.`,
      "",
      `- ${LINK} · ✅ no longer a draft.`,
      "- `kb/gone.md` · no longer in this pull request.",
      "",
      MARKER,
    ]);
  });

  test("leaves a comment that differs only in when it was checked", () => {
    // Given - the comment a run an hour earlier edited to say so
    const settled = {
      drafts: [],
      files: changed([["kb/a.md", "cccc"]]),
      threads: [reviewThread({ blob: "0", isResolved: true })],
    };
    const earlier = plan({
      ...settled,
      existing: comment({}),
      now: NOW.minus({ hours: 1 }),
    });
    const existing = comment({ body: bodyOf(earlier).join("\n") });

    // When - planning again
    const action = plan({ ...settled, existing });

    // Then - nothing to edit
    expect(earlier.kind).toBe("update");
    expect(action).toStrictEqual({ kind: "none" });
  });

  test("edits a row whose path reads like when it was checked", () => {
    // Given - the comment for a record never signed off
    const path = "kb/has checked x.md";
    const parts = {
      files: changed([[path, BLOB]]),
      threads: [reviewThread({ path })],
    };
    const earlier = plan({ ...parts, drafts: [{ ...NEW_DRAFT, path }] });
    const existing = comment({ body: bodyOf(earlier).join("\n") });

    // When - the record now needs a new sign-off
    const action = plan({ ...parts, drafts: [{ ...DRAFT, path }], existing });

    // Then - the row is edited
    expect(action.kind).toBe("update");

    expect(bodyOf(action)).toContainEqual(
      expect.stringContaining("needs a new sign-off")
    );
  });

  test("leaves out rows past what GitHub takes, keeping the marker", () => {
    // Given - more long records than fit
    const paths = Array.from(
      { length: 400 },
      (_, index) => `kb/${String(index).padStart(3, "0")}-${"x".repeat(200)}.md`
    );

    // When - planning
    const action = plan({
      drafts: paths.map((path) => ({ ...DRAFT, path })),
      files: changed(paths.map((path) => [path, BLOB])),
      threads: paths.map((path) => reviewThread({ path })),
    });
    const lines = bodyOf(action);

    // Then - under the cap, counting what's left out
    expect(lines.join("\n").length).toBeLessThanOrEqual(60_000);

    expect(lines).toContainEqual(
      expect.stringMatching(/^- …and \d+ more, left out for length\.$/u)
    );

    expect(lines.at(-1)).toBe(MARKER);
  });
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
        { blob: BLOB, body: "posted", finding: posted, kind: "create" },
        { finding: DRAFT, kind: "annotate" },
      ],
      threads: [edited, resolved, left],
    });

    // Then - each as GitHub now holds it, and the new one open at its blob
    expect(threads).toStrictEqual([
      { ...edited, blob: BLOB, commentBody: "new", editor: undefined },
      { ...resolved, blob: "0", isResolved: true },
      left,
      {
        blob: BLOB,
        changedAt: undefined,
        code: "T001",
        commentBody: "posted",
        commentId: 0,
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
