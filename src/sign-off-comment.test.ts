import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";

import {
  BLOB,
  changed,
  DRAFT,
  NEW_DRAFT,
  NEXT_COMMIT,
  PULL_URL,
} from "#test/review";
import { NOW } from "#test/review-run";

import type { PullComment } from "./github-comments.ts";
import type { CommentHistory } from "./sign-off-history.ts";

import {
  type ExistingComment,
  findSignOffComment,
  planSignOffComment,
  planSignOffStatus,
} from "./sign-off-comment.ts";
import { formatDraftLine } from "./sign-off-lines.ts";

/** The hidden line that ends the comment. */
const MARKER = "<!-- okf-check: sign-off-comment -->";

/** The hidden line naming the head the comment is as of. */
const HEAD_LINE = `<!-- okf-head: ${"1234567890abcdef".repeat(2)}12345678 -->`;

/** The line saying no waiting record goes without a line. */
const UNREACHABLE_LINE = "<!-- okf-unreachable: 0 -->";

/** The hidden line for the fabricated record, written for the head. */
const A_LINE = `<!-- okf-draft: kb%2Fa.md ${BLOB} ${"1234567890abcdef".repeat(2)}12345678 -->`;

/** The head commit the run checked. */
const COMMIT = "1234567890abcdef1234567890abcdef12345678";

/** The fabricated record's link into the diff. */
const LINK = `[\`kb/a.md\`](${PULL_URL}/files#diff-${createHash("sha256").update("kb/a.md").digest("hex")})`;

/** The line saying which commit the comment's list is as of. */
const AS_OF = `As of [\`1234567\`](${PULL_URL}/commits/${COMMIT}). Updates on each CI run.`;

/** The row of kb/b.md, a draft never verified, linked into the diff. */
const B_EDITED = new RegExp(
  [
    String.raw`^- \[.kb\/b\.md.\]\(.*\) · `,
    "not verified: edited in this pull request$",
  ].join(""),
  "u"
);

/** What verifying says, which opens the steps, for one draft. */
const VERIFYING =
  "**Verifying says you read it and it's right.** It adds your name to the draft in a commit on this branch.";

/** What verifying says, for several drafts. */
const VERIFYING_SEVERAL =
  "**Verifying says you read them and they're right.** It adds your name to each draft in a commit on this branch.";

/** The steps a comment gives for one draft when `okf.signers` names someone. */
const COMMAND_STEPS = [
  VERIFYING,
  "",
  "**To verify, post a comment:**",
  "",
  "```text",
  "/okf verify all",
  "```",
  "",
  "**To merge it as a draft on purpose,** post this, with why on the next lines:",
  "",
  "```text",
  "/okf leave-draft all",
  "```",
  "",
  "- **For some drafts,** put their paths in place of `all`, split by commas.",
  "- **In a terminal,** run `okf verify` and push.",
];

/** The block of the fabricated draft's facts, indented under its row. */
const DETAILS = [
  "  <details><summary>Why it needs verifying again</summary>",
  "",
  "  - **Last verified:** October 2, 2026, 15:00 UTC, by `human:a`",
  "  - **Marked as changed:** October 3, 2026, 09:05 UTC",
  "",
  "  </details>",
  "",
];

/** The text a planned comment would post or edit, or nothing. */
function bodyOf(action: ReturnType<typeof planSignOffComment>): string[] {
  return action.kind === "none" ? [] : action.body.split("\n");
}

/** A comment on the conversation, by the bot unless given. */
function comment(params: Partial<PullComment>): PullComment {
  return {
    body: `Draft records.\n\n${MARKER}`,
    id: 1,
    login: "github-actions[bot]",
    nodeId: "IC_1",
    ...params,
  };
}

/** An earlier run's comment, with its history: the bot's alone unless given. */
function existing(params: {
  /** Its text now. @example "Draft records…" */
  body?: string;

  /** Its ID. @example 4 */
  id?: number;

  /** Its revisions, newest first. @example [] */
  revisions?: CommentHistory["revisions"];
}): ExistingComment {
  const {
    body = `Draft records.\n\n${HEAD_LINE}\n${MARKER}`,
    id = 1,
    revisions = [],
  } = params;

  return {
    history: {
      author: "github-actions",
      body,
      createdAt: "2026-12-09T17:00:00Z",
      revisions,
    },
    id,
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
    hasCheckbox: false,
    now: NOW,
    pullUrl: PULL_URL,
    signers: ["ann", "jj"],
    titles: new Map(),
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

describe("planSignOffComment", () => {
  test("posts nothing on a pull request that never had a draft", () => {
    // When/Then - nothing
    expect(plan({ drafts: [] })).toStrictEqual({ kind: "none" });
  });

  test("posts nothing for a draft the pull request doesn't change", () => {
    // When - a draft in scope only for citing a changed file
    const action = plan({
      drafts: [{ ...DRAFT, path: "kb/cites.md" }],
      files: changed([["src/x.ts", BLOB]]),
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
      "## 📝 1 draft to verify",
      "",
      "`ann` or `jj` needs to verify it, or leave it as a draft, before this pull request can merge. Until then the `⏳ OKF drafts` check fails.",
      "",
      `- ${LINK} · not verified: changed since \`human:a\` verified it on October 2, 2026`,
      ...DETAILS,
      "",
      ...COMMAND_STEPS,
      "",
      AS_OF,
      "",
      A_LINE,
      HEAD_LINE,
      UNREACHABLE_LINE,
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
    });

    // Then - the terminal step
    expect(bodyOf(action).slice(0, 13)).toStrictEqual([
      "## 📝 2 drafts to verify",
      "",
      "Verify them in a terminal before this pull request can merge. Until then the `⏳ OKF drafts` check fails.",
      "",
      `- ${LINK} · not verified: edited in this pull request`,
      expect.stringMatching(B_EDITED),
      "",
      VERIFYING_SEVERAL,
      "",
      "**To verify,** run `okf verify` in a terminal and push.",
      "",
      AS_OF,
      "",
    ]);
  });

  test("offers no way to leave drafts in a repo that blocks them", () => {
    // When - planning for a draft at error, with signers
    const body = bodyOf(
      plan({ drafts: [{ ...DRAFT, severity: "error" as const }] })
    );

    // Then - /okf verify all, but no /okf leave-draft
    expect(body).toContain("/okf verify all");
    expect(body.join("\n")).not.toContain("/okf leave-draft");
  });

  test("says a repo that blocks drafts can't merge them", () => {
    // Given - two drafts at error, one whose line says it was left
    const blocked = { ...NEW_DRAFT, severity: "error" as const };
    const left = formatDraftLine({
      blob: BLOB,
      commit: COMMIT,
      left: { commentId: 7, login: "ann" },
      path: "kb/b.md",
    });
    const action = plan({
      drafts: [blocked, { ...blocked, path: "kb/b.md" }],
      existing: existing({
        body: `Draft records.\n${left}\n${HEAD_LINE}\n${MARKER}`,
      }),
      files: changed([
        ["kb/a.md", BLOB],
        ["kb/b.md", BLOB],
      ]),
      signers: [],
    });

    // Then - both wait to be verified, and the line under the heading says
    // why
    expect(bodyOf(action).slice(0, 6)).toStrictEqual([
      "## 📝 2 drafts to verify",
      "",
      "Verify them in a terminal before this pull request can merge; this repo blocks drafts with `drafts: block` in its okf config, so they can't merge as drafts. Until then the `⏳ OKF drafts` check fails.",
      "",
      `- ${LINK} · not verified: edited in this pull request`,
      expect.stringMatching(B_EDITED),
    ]);
  });

  test("lists what can't be verified from the conversation, without steps", () => {
    // When - a draft outside the diff, on a comment an earlier run posted
    const action = plan({
      drafts: [{ ...NEW_DRAFT, path: "kb/z.md" }],
      existing: existing({}),
    });

    // Then - its row, no line or steps, and no ✅
    expect(bodyOf(action)).toStrictEqual([
      "## 📝 Draft records",
      "",
      "✅ **Nothing blocks this pull request from merging.**",
      "",
      "- `kb/z.md` · not changed by this pull request, so verify it in a terminal: run `okf verify` and push.",
      "",
      AS_OF,
      "",
      HEAD_LINE,
      UNREACHABLE_LINE,
      MARKER,
    ]);
  });

  test("says when nothing is waiting any more, keeping the rows", () => {
    // Given - the comment's lines for the record, now verified, and one
    // removed
    const body = [
      "Draft records.",
      A_LINE,
      formatDraftLine({ blob: BLOB, commit: NEXT_COMMIT, path: "kb/gone.md" }),
      HEAD_LINE,
      MARKER,
    ].join("\n");

    // When - planning
    const action = plan({
      drafts: [],
      existing: existing({ body, id: 4 }),
      files: changed([["kb/a.md", "cccc"]]),
    });

    // Then - an edit of that comment, with the commit and the time, and a
    // listed line for each: the settled one at its blob, the removed at `0`
    expect(action).toMatchObject({ commentId: 4, kind: "update" });

    expect(bodyOf(action)).toStrictEqual([
      "## 📝 Draft records",
      "",
      `✅ **Nothing to verify** at [\`1234567\`](${PULL_URL}/commits/${COMMIT}), checked December 9, 2026, 18:04 UTC.`,
      "",
      `- ${LINK} · ✅ no longer a draft.`,
      "- `kb/gone.md` · no longer in this pull request.",
      "",
      `<!-- okf-listed: kb%2Fa.md cccc ${COMMIT} -->`,
      `<!-- okf-listed: kb%2Fgone.md 0 ${COMMIT} -->`,
      HEAD_LINE,
      UNREACHABLE_LINE,
      MARKER,
    ]);
  });

  test("leaves a comment that differs only in when it was checked", () => {
    // Given - the comment a run an hour earlier edited to say so
    const settled = {
      drafts: [],
      files: changed([["kb/a.md", "cccc"]]),
    };
    const earlier = plan({
      ...settled,
      existing: existing({
        body: `Draft records.\n${A_LINE}\n${HEAD_LINE}\n${MARKER}`,
      }),
      now: NOW.minus({ hours: 1 }),
    });

    // When - planning again
    const action = plan({
      ...settled,
      existing: existing({ body: bodyOf(earlier).join("\n") }),
    });

    // Then - nothing to edit
    expect(earlier.kind).toBe("update");
    expect(action).toStrictEqual({ kind: "none" });
  });

  test("edits a row whose path reads like when it was checked", () => {
    // Given - the comment for a record never verified
    const path = "kb/has checked x.md";
    const parts = { files: changed([[path, BLOB]]) };
    const earlier = plan({ ...parts, drafts: [{ ...NEW_DRAFT, path }] });

    // When - the record now needs verifying again
    const action = plan({
      ...parts,
      drafts: [{ ...DRAFT, path }],
      existing: existing({ body: bodyOf(earlier).join("\n") }),
    });

    // Then - the row is edited
    expect(action.kind).toBe("update");

    expect(bodyOf(action)).toContainEqual(
      expect.stringContaining("not verified: changed since")
    );
  });

  test.each([
    {
      blob: BLOB,
      description:
        "keeps the commit an earlier line names while the blob is the same",
      expected: NEXT_COMMIT,
      kind: "draft",
    },
    {
      blob: BLOB,
      description:
        "keeps the commit an earlier listed line names, as once a settled record is a draft again",
      expected: NEXT_COMMIT,
      kind: "listed",
    },
    {
      blob: "ffff",
      description: "moves the commit to the head once the blob changed",
      expected: COMMIT,
      kind: "draft",
    },
  ])("$description", ({ blob, expected, kind }) => {
    // Given - an earlier run's line for the record, written for a later-named
    // commit
    const body = [
      "Draft records.",
      `<!-- okf-${kind}: kb%2Fa.md ${blob} ${NEXT_COMMIT} -->`,
      HEAD_LINE,
      MARKER,
    ].join("\n");

    // When - planning at the head
    const action = plan({ existing: existing({ body }) });

    // Then - the line names the expected commit
    expect(bodyOf(action)).toContain(
      `<!-- okf-draft: kb%2Fa.md ${BLOB} ${expected} -->`
    );
  });

  test.each([
    {
      description: "the bot's earlier text",
      expected: `<!-- okf-draft: kb%2Fa.md ${BLOB} ${NEXT_COMMIT} -->`,
      original: `<!-- okf-listed: kb%2Fa.md ${BLOB} ${NEXT_COMMIT} -->`,
    },
    {
      description: "nothing, when the bot's text had no line",
      expected: A_LINE,
      original: "",
    },
  ])(
    "replaces a comment someone else edited, keeping commits from $description",
    ({ expected, original }) => {
      // Given - the bot's comment, which ann edited to name a commit of her own
      const body = [
        "Draft records.",
        `<!-- okf-draft: kb%2Fa.md ${BLOB} ${"ab".repeat(20)} -->`,
        HEAD_LINE,
        MARKER,
      ].join("\n");
      const edited = existing({
        body,
        id: 6,
        revisions: [
          { body, editedAt: "2026-12-09T17:30:00Z", editor: "ann" },
          {
            body: `Draft records.\n${original}\n${HEAD_LINE}\n${MARKER}`,
            editedAt: "2026-12-09T17:00:00Z",
            editor: "github-actions",
          },
        ],
      });

      // When - planning
      const action = plan({ existing: edited });

      // Then - a new comment, never with ann's commit, and the old one emptied
      // of its marker
      expect(action).toMatchObject({ commentId: 6, kind: "replace" });
      expect(bodyOf(action)).toContain(expected);

      expect(action.kind === "replace" ? action.oldBody : "").not.toContain(
        MARKER
      );
    }
  );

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
    });
    const lines = bodyOf(action);

    // Then - under the cap, counting what's left out
    expect(lines.join("\n").length).toBeLessThanOrEqual(60_000);

    expect(lines).toContainEqual(
      expect.stringMatching(/^- …and \d+ more, left out for length\.$/u)
    );

    expect(lines.at(-1)).toBe(MARKER);

    // Then - a line for each listed record, and none for one left out
    const listed = lines.filter((line) => line.startsWith("- [`kb/"));
    const hidden = lines.filter((line) => line.startsWith("<!-- okf-draft:"));

    expect(hidden).toHaveLength(listed.length);
  });
});

describe("planSignOffComment's left lines", () => {
  /** kb/a.md's line, at its blob, once ann left it. */
  const LEFT_LINE = formatDraftLine({
    blob: BLOB,
    commit: COMMIT,
    left: { commentId: 7, login: "ann" },
    path: "kb/a.md",
  });

  test("keeps a left line from a trusted comment, with its row", () => {
    // Given - the bot's comment, saying ann left kb/a.md
    const body = `Draft records.\n${LEFT_LINE}\n${HEAD_LINE}\n${MARKER}`;

    // When - planning
    const lines = bodyOf(plan({ existing: existing({ body }) }));

    // Then - the line kept, and the row saying who left it
    expect(lines).toContain(LEFT_LINE);

    expect(lines).toContainEqual(
      expect.stringContaining(
        `· left as a draft by \`ann\` ([comment](${PULL_URL}#issuecomment-7)). To verify it anyway: \`/okf verify kb/a.md\`.`
      )
    );
  });

  test("drops a left line from a comment someone else edited", () => {
    // Given - the bot's comment with the line, then someone's edit
    const original = `Draft records.\n${LEFT_LINE}\n${HEAD_LINE}\n${MARKER}`;
    const body = `Mine now.\n${LEFT_LINE}\n${HEAD_LINE}\n${MARKER}`;
    const edited = existing({
      body,
      revisions: [
        { body, editedAt: "2026-12-09T17:30:00Z", editor: "mallory" },
        {
          body: original,
          editedAt: "2026-12-09T17:00:00Z",
          editor: "github-actions",
        },
      ],
    });

    // When - planning
    const action = plan({ existing: edited });
    const lines = bodyOf(action);

    // Then - a new comment, the record back to waiting at the bot's commit
    expect(action.kind).toBe("replace");
    expect(lines).toContain(A_LINE);

    expect(lines).toContain(
      `- ${LINK} · not verified: changed since \`human:a\` verified it on October 2, 2026`
    );

    expect(lines.join("\n")).not.toContain(" left ann ");
  });
});

describe("planSignOffStatus", () => {
  test.each([
    {
      description: "failure while a draft needs a sign-off",
      drafts: [DRAFT],
      expected: {
        description: "1 draft to verify or leave with /okf leave-draft.",
        state: "failure",
      },
    },
    {
      description: "a blocked failure for a draft that's an error",
      drafts: [{ ...DRAFT, severity: "error" as const }],
      expected: {
        description: "1 draft to verify; this repo blocks drafts.",
        state: "failure",
      },
    },
    {
      description: "success once no draft is reported",
      drafts: [],
      expected: {
        description: "No draft is waiting to be verified.",
        state: "success",
      },
    },
  ])("plans $description", ({ drafts, expected }) => {
    // When - planning for the draft in the diff
    const status = planSignOffStatus({
      drafts,
      existing: undefined,
      files: changed([["kb/a.md", BLOB]]),
    });

    // Then - the status
    expect(status).toStrictEqual(expected);
  });
});
