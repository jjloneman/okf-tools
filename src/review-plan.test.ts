import { describe, expect, test } from "vitest";

import {
  BLOB,
  DRAFT,
  FACTS,
  HEAD_COMMIT,
  reviewThreadNode,
} from "#test/review";

import type { CheckFinding } from "./check-engine.ts";

import {
  planReviewComments,
  readReviewThread,
  type ReviewThread,
} from "./review-plan.ts";
import { withCommit, wordComment } from "./review-wording.ts";

/** The fabricated pull request's page. */
const PULL = "https://github.com/o/r/pull/1";

/** The anchor of `src/check.ts`'s diff: its path's SHA-256. */
const CHECK_TS_ANCHOR =
  "diff-4295313f2bea265fca91c3a1c1cab1a5926078b23aebc256a942944bdcc7e1b7";

/**
 * Why an outdated sign-off made a record a draft, as a resolved thread's
 * original report says it.
 */
const WAS_OUTDATED =
  "That sign-off no longer covered the record ([§5.3](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md)), so its status went back to **draft**.";

/** A thread as `readReviewThread` reads it. */
function thread(params: Partial<ReviewThread>): ReviewThread {
  const blob = params.blob ?? BLOB;

  return {
    blob,
    changedAt: undefined,
    code: "T001",
    commentBody: wordComment({ blob, commit: HEAD_COMMIT, finding: DRAFT }),
    commentId: 7,
    commit: HEAD_COMMIT,
    editor: undefined,
    id: "T1",
    isResolved: false,
    lastBody: undefined,
    path: "kb/a.md",
    threadPath: undefined,
    ...params,
  };
}

describe("readReviewThread", () => {
  test.each([
    { description: "a workflow's login", login: "github-actions" },
    { description: "a REST bot login", login: "github-actions[bot]" },
  ])("reads a comment made with $description", ({ login }) => {
    // When/Then - the thread, its path decoded
    expect(readReviewThread(reviewThreadNode({ login }))).toStrictEqual(
      thread({})
    );
  });

  test.each([
    {
      description: "someone else's comment",
      node: reviewThreadNode({ login: "x" }),
    },
    {
      description: "a comment with no marker",
      node: reviewThreadNode({ body: "x" }),
    },
    { description: "a node with no comments", node: { id: "T1" } },
    {
      description: "a node with no resolved state",
      node: { ...(reviewThreadNode({}) as object), isResolved: "no" },
    },
    { description: "a value that isn't a node", node: [] },
    {
      description: "a marker whose path isn't valid percent-encoding",
      node: reviewThreadNode({ body: "x\n<!-- okf-check: %E0 T001 abc -->" }),
    },
  ])("skips $description", ({ node }) => {
    // When/Then - nothing
    expect(readReviewThread(node)).toBeUndefined();
  });
});

describe("planReviewComments", () => {
  const files = new Map([["kb/a.md", BLOB]]);

  test("posts a draft no thread names", () => {
    // When/Then - a new comment
    expect(
      planReviewComments({
        commitId: HEAD_COMMIT,
        drafts: [DRAFT],
        files,
        pullUrl: PULL,
        threads: [],
      })
    ).toStrictEqual([
      {
        blob: BLOB,
        body: wordComment({ blob: BLOB, commit: HEAD_COMMIT, finding: DRAFT }),
        commit: HEAD_COMMIT,
        finding: DRAFT,
        kind: "create",
      },
    ]);
  });

  test("links a cited file in the diff to its file, by its path's hash", () => {
    // Given - a draft naming a file the pull request changes, and one it
    // doesn't
    const finding: CheckFinding = {
      ...DRAFT,
      draft: { ...FACTS, change: "sources" },
      sources: [
        { path: "src/check.ts", resource: "../../src/check.ts" },
        { path: "src/old.ts", resource: "../../src/old.ts" },
      ],
    };

    // When - planning
    const [action] = planReviewComments({
      commitId: HEAD_COMMIT,
      drafts: [finding],
      files: new Map([...files, ["src/check.ts", "bbbb"]]),
      pullUrl: PULL,
      threads: [],
    });

    // Then - the first linked into the diff, the second only as code
    expect(action).toMatchObject({
      body: expect.stringContaining(
        `; [\`src/check.ts\`](${PULL}/files#${CHECK_TS_ANCHOR}) and \`src/old.ts\`, which the record cites, changed on this branch`
      ) as unknown,
    });
  });

  test.each([
    { description: "an open thread", isResolved: false },
    { description: "a resolved thread", isResolved: true },
  ])("keeps $description for the same blob as it is", ({ isResolved }) => {
    // When/Then - nothing to do
    expect(
      planReviewComments({
        commitId: HEAD_COMMIT,
        drafts: [DRAFT],
        files,
        pullUrl: PULL,
        threads: [thread({ isResolved })],
      })
    ).toStrictEqual([]);
  });

  test("edits a thread for the same blob when the wording changed", () => {
    // When/Then - an edit to the current wording
    expect(
      planReviewComments({
        commitId: HEAD_COMMIT,
        drafts: [DRAFT],
        files,
        pullUrl: PULL,
        threads: [thread({ commentBody: "old wording" })],
      })
    ).toStrictEqual([
      {
        blob: BLOB,
        body: wordComment({ blob: BLOB, commit: HEAD_COMMIT, finding: DRAFT }),
        commentId: 7,
        commit: HEAD_COMMIT,
        finding: DRAFT,
        kind: "update",
      },
    ]);
  });

  test("edits an open thread for an older blob, and resolves a stray one", () => {
    // Given - two open threads for older blobs
    const threads = [
      thread({ blob: "bbbb", id: "T1" }),
      thread({ blob: "cccc", commentId: 8, id: "T2" }),
    ];

    // When - planning
    const actions = planReviewComments({
      commitId: HEAD_COMMIT,
      drafts: [DRAFT],
      files,
      pullUrl: PULL,
      threads,
    });

    // Then - the newer one edited, the other resolved and released
    expect(actions.map(({ kind }) => kind)).toStrictEqual([
      "update",
      "resolve",
    ]);

    expect(actions[0]).toMatchObject({ commentId: 8 });

    const banner = String.raw`^> ↪️ \*\*Superseded\*\* at \[`;
    const sha = "`e8da364`";
    const host = String.raw`\]\(https:\/\/github\.com\/o\/r`;
    const commit = String.raw`\/pull\/1\/commits\/${HEAD_COMMIT}\)`;
    const marker = String.raw`[\s\S]*<!-- okf-check: kb%2Fa\.md T001 0 -->$`;

    expect(actions[1]).toMatchObject({
      body: expect.stringMatching(
        new RegExp(String.raw`${banner}${sha}${host}${commit}${marker}`, "u")
      ) as unknown,
      threadId: "T1",
    });
  });

  test("posts again when every thread for an older blob is resolved", () => {
    // When/Then - a new comment
    expect(
      planReviewComments({
        commitId: HEAD_COMMIT,
        drafts: [DRAFT],
        files,
        pullUrl: PULL,
        threads: [thread({ blob: "bbbb", isResolved: true })],
      }).map(({ kind }) => kind)
    ).toStrictEqual(["create"]);
  });

  test("annotates a draft outside the diff, leaving its thread open", () => {
    // When/Then - an annotation, and no resolve
    expect(
      planReviewComments({
        commitId: HEAD_COMMIT,
        drafts: [DRAFT],
        files: new Map(),
        pullUrl: PULL,
        threads: [thread({})],
      })
    ).toStrictEqual([{ finding: DRAFT, kind: "annotate" }]);
  });

  test("resolves an open thread whose draft is gone, and leaves a resolved one", () => {
    // When/Then - only the open one resolved
    expect(
      planReviewComments({
        commitId: HEAD_COMMIT,
        drafts: [],
        files,
        pullUrl: PULL,
        threads: [thread({ id: "T1" }), thread({ id: "T2", isResolved: true })],
      }).map((action) => action.kind === "resolve" && action.threadId)
    ).toStrictEqual(["T1"]);
  });

  test("keeps a resolved thread's bullet whole, and a record's > as text", () => {
    // Given - a thread whose reason spans lines, one of them `> [!CAUTION]`
    const finding: CheckFinding = {
      ...DRAFT,
      draft: { ...FACTS, reason: "checked it\n\n> [!CAUTION]" },
    };

    // When - its draft is no longer reported
    const [action] = planReviewComments({
      commitId: HEAD_COMMIT,
      drafts: [],
      files,
      pullUrl: PULL,
      threads: [
        thread({
          commentBody: wordComment({
            blob: BLOB,
            commit: HEAD_COMMIT,
            finding,
          }),
        }),
      ],
    });

    // Then - the bullet's lines still indented, the > escaped, ending the
    // report
    expect(
      action?.kind === "resolve" && action.body.split("\n").slice(9, 14)
    ).toStrictEqual([
      '- **Recorded reason:** "checked it',
      "",
      String.raw`  \> [!CAUTION]"`,
      "",
      "</details>",
    ]);
  });

  test("words a thread whose draft is gone as resolved, its report folded away", () => {
    // When - its draft is no longer reported
    const [action] = planReviewComments({
      commitId: HEAD_COMMIT,
      drafts: [],
      files,
      pullUrl: PULL,
      threads: [thread({})],
    });

    // Then - a quote on top, then the report as history, with no steps
    expect(action?.kind === "resolve" && action.body.split("\n")).toStrictEqual(
      [
        `> ✅ **Resolved by \`okf check\`** at [\`e8da364\`](${PULL}/commits/${HEAD_COMMIT}): the record is no longer reported as a draft.`,
        "",
        "<details>",
        "<summary>Original report: draft record needed a new sign-off · <code>T001</code></summary>",
        "",
        `This record was marked as changed after its last sign-off. ${WAS_OUTDATED}`,
        "",
        "- **Last sign-off:** October 2, 2026, 15:00 UTC, by `human:a`",
        "- **Marked as changed:** October 3, 2026, 09:05 UTC",
        "",
        "</details>",
        "",
        "<!-- okf-check: kb%2Fa.md T001 0 -->",
      ]
    );
  });

  test("words the report of a draft with no facts in the past tense", () => {
    // Given - a thread on a blocked draft whose finding carried no facts
    const finding: CheckFinding = {
      code: "T<1",
      line: DRAFT.line,
      message: DRAFT.message,
      path: DRAFT.path,
      rule: DRAFT.rule,
      severity: "error",
    };
    const commentBody = wordComment({
      blob: BLOB,
      commit: HEAD_COMMIT,
      finding,
    });

    // When - its draft is no longer reported
    const [action] = planReviewComments({
      commitId: HEAD_COMMIT,
      drafts: [],
      files,
      pullUrl: PULL,
      threads: [thread({ code: "T<1", commentBody })],
    });

    // Then - what it was, without its one step, its code safe in the summary
    expect(
      action?.kind === "resolve" && action.body.split("\n").slice(2, 8)
    ).toStrictEqual([
      "<details>",
      "<summary>Original report: draft record needed a sign-off · <code>T&lt;1</code></summary>",
      "",
      "This record's status was **draft**, so the record didn't count as signed off.",
      "",
      "</details>",
    ]);
  });

  test("keeps the text of a thread in a layout before, without its steps", () => {
    // Given - a thread an earlier version worded, its alert's own marker
    // followed by a line of the record's text that reads as one
    const commentBody = [
      "> [!IMPORTANT]",
      "> [!TIP]",
      "",
      "**What to do**, one or the other:",
      "",
      "- **Sign it off:** `okf verify` signs it off again.",
      "",
      "<!-- okf-check: kb%2Fa.md T001 aaaa1111 -->",
    ].join("\n");

    // When - its draft is no longer reported
    const [action] = planReviewComments({
      commitId: HEAD_COMMIT,
      drafts: [],
      files,
      pullUrl: PULL,
      threads: [thread({ commentBody })],
    });

    // Then - only the alert's own marker dropped, under a plain summary
    expect(
      action?.kind === "resolve" && action.body.split("\n").slice(2, 8)
    ).toStrictEqual([
      "<details>",
      "<summary>Original report · <code>T001</code></summary>",
      "",
      "[!TIP]",
      "",
      "</details>",
    ]);
  });

  test("keeps all of a thread that has no steps to leave out", () => {
    // Given - a thread whose comment is one line and its marker
    const commentBody = "a report\n<!-- okf-check: kb%2Fa.md T001 aaaa1111 -->";

    // When - its draft is no longer reported
    const [action] = planReviewComments({
      commitId: HEAD_COMMIT,
      drafts: [],
      files,
      pullUrl: PULL,
      threads: [thread({ commentBody })],
    });

    // Then - the line, folded away
    expect(
      action?.kind === "resolve" && action.body.split("\n").slice(4, 7)
    ).toStrictEqual(["", "a report", ""]);
  });
});

describe("planReviewComments' comment commits", () => {
  /** The files the pull request changes, by path, at the head. */
  const files = new Map([["kb/a.md", BLOB]]);

  /** An earlier commit a thread was written for. */
  const EARLIER = "a".repeat(40);

  /** A comment's text with its commit line taken out, as an older okf wrote it. */
  const olderBody = wordComment({
    blob: BLOB,
    commit: HEAD_COMMIT,
    finding: DRAFT,
  }).replace(/\n<!-- okf-commit: [0-9a-f]+ -->/u, "");

  test("keeps a thread's commit when only the wording changed", () => {
    // Given - a thread at the same blob, written for an earlier commit
    const threads = [thread({ commentBody: "old wording", commit: EARLIER })];

    // When - planning at a later head
    const actions = planReviewComments({
      commitId: HEAD_COMMIT,
      drafts: [DRAFT],
      files,
      pullUrl: PULL,
      threads,
    });

    // Then - the new wording, still naming the earlier commit
    expect(actions).toStrictEqual([
      {
        blob: BLOB,
        body: wordComment({ blob: BLOB, commit: EARLIER, finding: DRAFT }),
        commentId: 7,
        commit: EARLIER,
        finding: DRAFT,
        kind: "update",
      },
    ]);
  });

  test("leaves a thread at the same blob and wording as it is at a new head", () => {
    // Given - a thread written for an earlier commit, worded as now
    const threads = [
      thread({
        commentBody: wordComment({
          blob: BLOB,
          commit: EARLIER,
          finding: DRAFT,
        }),
        commit: EARLIER,
      }),
    ];

    // When/Then - nothing to do at a later head
    expect(
      planReviewComments({
        commitId: HEAD_COMMIT,
        drafts: [DRAFT],
        files,
        pullUrl: PULL,
        threads,
      })
    ).toStrictEqual([]);
  });

  test("names the head in a thread edited to a new blob", () => {
    // Given - an open thread for an older blob, written for an earlier commit
    const threads = [thread({ blob: "0ld", commit: EARLIER })];

    // When - planning
    const [action] = planReviewComments({
      commitId: HEAD_COMMIT,
      drafts: [DRAFT],
      files,
      pullUrl: PULL,
      threads,
    });

    // Then - the head
    expect(action?.kind === "update" && action.commit).toBe(HEAD_COMMIT);
  });

  test("names the head once in a thread an older okf wrote", () => {
    // Given - a thread with no commit line, otherwise worded as now
    const threads = [thread({ commentBody: olderBody, commit: undefined })];

    // When - planning
    const actions = planReviewComments({
      commitId: HEAD_COMMIT,
      drafts: [DRAFT],
      files,
      pullUrl: PULL,
      threads,
    });

    // Then - an edit that adds the head
    expect(actions).toStrictEqual([
      {
        blob: BLOB,
        body: wordComment({ blob: BLOB, commit: HEAD_COMMIT, finding: DRAFT }),
        commentId: 7,
        commit: HEAD_COMMIT,
        finding: DRAFT,
        kind: "update",
      },
    ]);
  });

  test("adds the commit line to an older thread whose text it keeps", () => {
    // Given - an older thread, in wording the run won't rewrite
    const kept = olderBody.replace("This record", "Once, this record");
    const threads = [thread({ commentBody: kept, commit: undefined })];

    // When - planning while the sign-off step can't be read
    const actions = planReviewComments({
      commitId: HEAD_COMMIT,
      drafts: [DRAFT],
      files,
      pullUrl: PULL,
      shouldKeepText: true,
      threads,
    });

    // Then - its own text, with the head's commit line added
    expect(actions).toStrictEqual([
      {
        blob: BLOB,
        body: withCommit({ body: kept, commit: HEAD_COMMIT }),
        commentId: 7,
        commit: HEAD_COMMIT,
        finding: DRAFT,
        kind: "update",
      },
    ]);

    expect(actions[0]?.kind === "update" && actions[0].body).toContain(
      "Once, this record"
    );
  });

  test("leaves a thread whose text it keeps alone once it names a commit", () => {
    // Given - a thread in older wording that names a commit
    const threads = [
      thread({
        commentBody: withCommit({
          body: "x\n\n<!-- okf-check: kb%2Fa.md T001 " + BLOB + " -->",
          commit: EARLIER,
        }),
        commit: EARLIER,
      }),
    ];

    // When/Then - nothing to do
    expect(
      planReviewComments({
        commitId: HEAD_COMMIT,
        drafts: [DRAFT],
        files,
        pullUrl: PULL,
        shouldKeepText: true,
        threads,
      })
    ).toStrictEqual([]);
  });
});
