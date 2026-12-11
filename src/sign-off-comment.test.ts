import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";

import {
  BLOB,
  changed,
  DRAFT,
  NEW_DRAFT,
  NEXT_COMMIT,
  PULL_URL,
  reviewThread,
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

/** The listed line for the fabricated record, written for the head. */
const LISTED_LINE = `<!-- okf-listed: kb%2Fa.md ${BLOB} ${"1234567890abcdef".repeat(2)}12345678 -->`;

/** The head commit the run checked. */
const COMMIT = "1234567890abcdef1234567890abcdef12345678";

/** The fabricated record's link into the diff. */
const LINK = `[\`kb/a.md\`](${PULL_URL}/files#diff-${createHash("sha256").update("kb/a.md").digest("hex")})`;

/** The commit the summary line says its list is as of. */
const AS_OF = `as of [\`1234567\`](${PULL_URL}/commits/${COMMIT})`;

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
  "- **From a terminal:** run `okf verify` and push.",
  "",
  "**To leave them as drafts instead,** post this as a new comment on this conversation, with why on the lines after it if it helps. Each review comment gives its record's own `/okf leave-draft` line.",
  "",
  "```text",
  "/okf leave-draft all",
  "```",
  "",
  "**Who can:** `ann` and `jj`, with write access to this repo.",
  "",
  "The next CI run updates this comment, and `/okf leave-draft` updates it as soon as it leaves a record.",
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
      `**1 draft record**, 1 waiting for a sign-off, 1 ready to sign off here, ${AS_OF}.`,
      "",
      `- ${LINK} · needs a new sign-off: it changed after its last one.`,
      "",
      ...COMMAND_STEPS,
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
      threads: [reviewThread({}), reviewThread({ path: "kb/b.md" })],
    });

    // Then - the terminal step
    expect(bodyOf(action).slice(2, 9)).toStrictEqual([
      `**2 draft records**, 2 waiting for a sign-off, 2 ready to sign off here, ${AS_OF}.`,
      "",
      `- ${LINK} · needs a sign-off.`,
      expect.stringMatching(/^- \[`kb\/b\.md`\]\(.*\) · needs a sign-off\.$/u),
      "",
      "**To sign off,** run `okf verify` in a terminal and push. The next CI run updates this comment.",
      "",
    ]);
  });

  test("offers no way to leave drafts in a repo that blocks them", () => {
    // When - planning for a draft at error, with signers
    const body = bodyOf(
      plan({ drafts: [{ ...DRAFT, severity: "error" as const }] })
    );

    // Then - /okf verify all, but no /okf leave-draft
    expect(body).toContain("  /okf verify all");
    expect(body.join("\n")).not.toContain("/okf leave-draft");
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
      `**2 draft records**, 0 waiting for a sign-off, 0 ready to sign off here, ${AS_OF}.`,
      "",
      `- ${LINK} · left as a draft: its review comment is resolved. To sign it off from here, unresolve that comment first.`,
      "- `kb/z.md` · can't be signed off from this conversation, since it has no current review comment here: run `okf verify` in a terminal and push.",
      "",
      LISTED_LINE,
      HEAD_LINE,
      UNREACHABLE_LINE,
      MARKER,
    ]);
  });

  test("says when nothing is waiting any more, keeping the rows", () => {
    // Given - the record signed off, and one removed
    // When - planning
    const action = plan({
      drafts: [],
      existing: existing({ id: 4 }),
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
      threads: [reviewThread({ blob: "0", isResolved: true })],
    };
    const earlier = plan({
      ...settled,
      existing: existing({}),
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
    // Given - the comment for a record never signed off
    const path = "kb/has checked x.md";
    const parts = {
      files: changed([[path, BLOB]]),
      threads: [reviewThread({ path })],
    };
    const earlier = plan({ ...parts, drafts: [{ ...NEW_DRAFT, path }] });

    // When - the record now needs a new sign-off
    const action = plan({
      ...parts,
      drafts: [{ ...DRAFT, path }],
      existing: existing({ body: bodyOf(earlier).join("\n") }),
    });

    // Then - the row is edited
    expect(action.kind).toBe("update");

    expect(bodyOf(action)).toContainEqual(
      expect.stringContaining("needs a new sign-off")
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
        "keeps the commit an earlier listed line names, as once its thread is unresolved",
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
    // Given - an earlier run's line for the record, written for a later-named commit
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

  test("writes only a listed line for a record that can't be signed off here", () => {
    // When - the record left as a draft
    const body = bodyOf(
      plan({ threads: [reviewThread({ isResolved: true })] })
    );

    // Then - a listed line, which no sign-off reads, and the head line
    expect(body.filter((line) => line.startsWith("<!-- okf-"))).toStrictEqual([
      LISTED_LINE,
      HEAD_LINE,
      UNREACHABLE_LINE,
      MARKER,
    ]);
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

      // Then - a new comment, never with ann's commit, and the old one emptied of its marker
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
      threads: paths.map((path) => reviewThread({ path })),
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

    // When - planning, the thread still open
    const lines = bodyOf(plan({ existing: existing({ body }) }));

    // Then - the line kept, and the row saying who left it
    expect(lines).toContain(LEFT_LINE);

    expect(lines).toContainEqual(
      expect.stringContaining(
        `left as a draft by \`ann\` in [this comment](${PULL_URL}#issuecomment-7).`
      )
    );
  });

  test("drops a left line from a comment someone else edited", () => {
    // Given - the bot's comment with the line, then someone's edit
    const body = `Draft records.\n${LEFT_LINE}\n${HEAD_LINE}\n${MARKER}`;
    const edited = existing({
      body,
      revisions: [
        { body, editedAt: "2026-12-09T17:30:00Z", editor: "mallory" },
      ],
    });

    // When - planning
    const action = plan({ existing: edited });

    // Then - a new comment that needs a sign-off
    expect(action.kind).toBe("replace");
    expect(bodyOf(action).join("\n")).not.toContain(" left ann ");
  });
});

describe("planSignOffStatus", () => {
  test.each([
    {
      description: "failure while a draft needs a sign-off",
      drafts: [DRAFT],
      expected: {
        description: "1 draft waits for a sign-off or /okf leave-draft.",
        state: "failure",
      },
    },
    {
      description: "a blocked failure for a draft that's an error",
      drafts: [{ ...DRAFT, severity: "error" as const }],
      expected: {
        description: "1 draft waits for a sign-off; this repo blocks drafts.",
        state: "failure",
      },
    },
    {
      description: "success once no draft is reported",
      drafts: [],
      expected: {
        description: "No draft waits for a sign-off.",
        state: "success",
      },
    },
  ])("plans $description", ({ drafts, expected }) => {
    // When - planning from the open thread
    const status = planSignOffStatus({
      drafts,
      existing: undefined,
      files: changed([["kb/a.md", BLOB]]),
      threads: [reviewThread({})],
    });

    // Then - the status
    expect(status).toStrictEqual(expected);
  });
});
