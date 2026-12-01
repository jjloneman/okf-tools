import { describe, expect, test } from "vitest";

import { record } from "#test/repo";

import type { CheckFinding } from "./check-engine.ts";
import type { DraftFacts } from "./draft-facts.ts";
import type { ReviewThread } from "./review-plan.ts";

import { buildCheckReport, readCheckedFile } from "./check-engine.ts";
import {
  planReviewComments,
  readReviewThread,
  wordComment,
} from "./review-plan.ts";
import { buildTrustRules } from "./trust-rules.ts";

/** A blob the fabricated record holds at the head. */
const BLOB = "aaaa1111";

/** The head commit the fabricated run checked. */
const HEAD = "e8da3644c0b1";

/** The fabricated pull request's page. */
const PULL = "https://github.com/o/r/pull/1";

/** The anchor of `src/check.ts`'s diff: its path's SHA-256. */
const CHECK_TS_ANCHOR =
  "diff-4295313f2bea265fca91c3a1c1cab1a5926078b23aebc256a942944bdcc7e1b7";

/** The facts of the fabricated record's outdated sign-off. */
const FACTS: DraftFacts = {
  changedAt: "2026-10-03T09:05:00Z",
  signedOffAt: "2026-10-02T15:00:00Z",
  signedOffBy: "human:a",
};

/** A draft finding on the fabricated record. */
const DRAFT: CheckFinding = {
  code: "T001",
  draft: FACTS,
  line: 3,
  message:
    "the record was marked as changed at 2026-10-03T09:05:00Z, after human:a's sign-off at 2026-10-02T15:00:00Z, so that sign-off no longer covers the record (§5.3) and its status is back to draft; okf verify signs it off again",
  path: "kb/a.md",
  rule: "draft",
  severity: "info",
};

/** The heading of a comment on a draft signed off before, in its alert. */
const HEADING =
  "> **Draft record: needs a new sign-off** · [`T001`](https://github.com/jjloneman/okf-tools#-trust-rules)";

/** Why an outdated sign-off makes a record a draft, as a comment says it. */
const OUTDATED =
  "That sign-off no longer covers the record ([§5.3](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md)), so its status is back to **draft**.";

/** The same, as a resolved thread's original report says it. */
const WAS_OUTDATED =
  "That sign-off no longer covered the record ([§5.3](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md)), so its status went back to **draft**.";

/** The two steps that end a comment on a draft signed off before. */
const STEPS = [
  "**What to do next** (pick one):",
  "",
  "- **To sign off again,** run `okf verify` and push. The next CI run resolves this thread.",
  "- **To leave the record as a draft,** reply with the line below, adding why if it helps, then resolve this thread. It stays resolved until the record changes again.",
  "",
  "  ```text",
  "  📝 Leaving this record as a draft on purpose.",
  "  ```",
];

/** What a comment puts after an `@`, so it mentions no one. */
const ZERO_WIDTH_SPACE = String.fromCodePoint(0x20_0b);

/** A thread as `readReviewThread` reads it. */
function thread(params: Partial<ReviewThread>): ReviewThread {
  const blob = params.blob ?? BLOB;

  return {
    blob,
    changedAt: undefined,
    code: "T001",
    commentBody: wordComment({ blob, finding: DRAFT }),
    commentId: 7,
    editor: undefined,
    id: "T1",
    isResolved: false,
    path: "kb/a.md",
    threadPath: undefined,
    ...params,
  };
}

/** A review thread node, as GitHub's GraphQL API answers with it. */
function threadNode(params: {
  /** The blob its marker names. @example "aaaa1111" */
  blob?: string;

  /** Its first comment's text, when not the draft's. @example "x" */
  body?: string;

  /** Its node ID. @example "T2" */
  id?: string;

  /** Whether it's resolved. @example true */
  isResolved?: boolean;

  /** Who made its first comment. @example "github-actions" */
  login?: string;
}): unknown {
  const {
    blob = BLOB,
    body = wordComment({ blob, finding: DRAFT }),
    id = "T1",
    isResolved = false,
    login = "github-actions",
  } = params;

  return {
    comments: { nodes: [{ author: { login }, body, databaseId: 7 }] },
    id,
    isResolved,
  };
}

describe("wordComment", () => {
  test("lays a draft out in an alert, then its facts and its two steps", () => {
    // When - wording a draft signed off before, with no base copy
    const body = wordComment({ blob: BLOB, finding: DRAFT });

    // Then - the heading and why in a note, the rest outside it
    expect(body.split("\n")).toStrictEqual([
      "> [!NOTE]",
      HEADING,
      ">",
      `> This record was marked as changed after its last sign-off. ${OUTDATED}`,
      "",
      "- **Last sign-off:** October 2, 2026, 15:00 UTC, by `human:a`",
      "- **Marked as changed:** October 3, 2026, 09:05 UTC",
      "",
      ...STEPS,
      "",
      "<!-- okf-check: kb%2Fa.md T001 aaaa1111 -->",
    ]);
  });

  test.each([
    { alert: "> [!WARNING]", severity: "warning" as const },
    { alert: "> [!CAUTION]", severity: "error" as const },
  ])("picks $alert for a $severity", ({ alert, severity }) => {
    // When/Then - the alert by severity
    expect(
      wordComment({ blob: BLOB, finding: { ...DRAFT, severity } }).split(
        "\n"
      )[0]
    ).toBe(alert);
  });

  test("words a draft with no facts as a draft, whatever its sign-offs", () => {
    // Given - a draft's finding without `draft`, under a spec rule's code
    const finding: CheckFinding = {
      code: "W101",
      line: DRAFT.line,
      message: DRAFT.message,
      path: DRAFT.path,
      rule: DRAFT.rule,
      severity: DRAFT.severity,
    };

    // When - wording it
    const body = wordComment({ blob: BLOB, finding });

    // Then - no facts, and no claim about a sign-off it may still hold
    expect(body.split("\n")).toStrictEqual([
      "> [!NOTE]",
      "> **Draft record: needs a sign-off** · [`W101`](https://github.com/jjloneman/okf-tools#-rules)",
      ">",
      "> This record's status is **draft**, so the record doesn't count as signed off.",
      "",
      "**What to do next** (pick one):",
      "",
      "- **To sign the record off,** run `okf verify` and push. The next CI run resolves this thread.",
      ...STEPS.slice(3),
      "",
      "<!-- okf-check: kb%2Fa.md W101 aaaa1111 -->",
    ]);
  });

  test("says the text changed, without saying when it was edited", () => {
    // Given - a draft whose text differs from the base branch's, which a
    // sign-off on the branch may have covered before a later re-stamp
    const finding: CheckFinding = {
      ...DRAFT,
      draft: { ...FACTS, change: "text", changedBy: "claude-code/1.0" },
    };

    // When - wording it
    const body = wordComment({ blob: BLOB, finding });

    // Then - marked as changed, by whom, and the text as changed
    expect(body.split("\n").slice(3, 9)).toStrictEqual([
      `> This record was marked as changed after its last sign-off. ${OUTDATED}`,
      "",
      "- **Last sign-off:** October 2, 2026, 15:00 UTC, by `human:a`",
      "- **Marked as changed:** October 3, 2026, 09:05 UTC, by `claude-code/1.0`",
      "- **Record text:** changed since the base branch",
      "",
    ]);
  });

  test("gives a blocked draft the sign-off step alone", () => {
    // Given - a draft at error, as okf.drafts block makes it, citing a file
    const finding: CheckFinding = {
      ...DRAFT,
      draft: { ...FACTS, change: "sources" },
      severity: "error",
      sources: [{ path: "src/a.ts", resource: "../src/a.ts" }],
    };

    // When - wording it
    const body = wordComment({ blob: BLOB, finding });

    // Then - one step, and why there's no other
    expect(body.split("\n").slice(8)).toStrictEqual([
      "",
      "**What to do next:** check the record against `src/a.ts`, then run `okf verify` and push. The next CI run resolves this thread. This repo blocks drafts with `okf.drafts: block`, so the record can't merge as a draft.",
      "",
      "<!-- okf-check: kb%2Fa.md T001 aaaa1111 -->",
    ]);
  });

  test("leaves out a reason that's only white space", () => {
    // Given - a draft whose recorded reason is a line break
    const finding: CheckFinding = {
      ...DRAFT,
      draft: { ...FACTS, reason: "\n" },
    };

    // When/Then - the same comment as with no reason
    expect(wordComment({ blob: BLOB, finding })).toBe(
      wordComment({ blob: BLOB, finding: DRAFT })
    );
  });

  test("tells a warning's reader that --strict still fails", () => {
    // Given - a draft at warning, as okf.drafts warn makes it
    const finding: CheckFinding = { ...DRAFT, severity: "warning" };

    // When/Then - the second step says resolving may not be enough
    expect(wordComment({ blob: BLOB, finding }).split("\n")[11]).toBe(
      `${STEPS[3] ?? ""} A check run with \`--strict\` still fails until the record is signed off.`
    );
  });

  test("says a cited file changed when the finding names none", () => {
    // Given - a draft re-stamped for a cited file its finding doesn't list
    const finding: CheckFinding = {
      ...DRAFT,
      draft: { ...FACTS, change: "sources" },
    };

    // When/Then - the text bullet still says what changed
    expect(wordComment({ blob: BLOB, finding }).split("\n")[7]).toBe(
      "- **Record text:** unchanged since the base branch; a file the record cites changed on this branch"
    );
  });

  test("writes two times in the same minute to the second", () => {
    // Given - a re-stamp half a minute after the sign-off
    const finding: CheckFinding = {
      ...DRAFT,
      draft: {
        ...FACTS,
        changedAt: "2026-10-02T15:00:40Z",
        signedOffAt: "2026-10-02T15:00:10Z",
      },
    };

    // When/Then - the seconds show which came first
    expect(
      wordComment({ blob: BLOB, finding }).split("\n").slice(5, 7)
    ).toStrictEqual([
      "- **Last sign-off:** October 2, 2026, 15:00:10 UTC, by `human:a`",
      "- **Marked as changed:** October 2, 2026, 15:00:40 UTC",
    ]);
  });

  test("writes a day alone as a day, with no time it never had", () => {
    // Given - a sign-off dated by its day alone
    const finding: CheckFinding = {
      ...DRAFT,
      draft: { ...FACTS, signedOffAt: "2026-10-02" },
    };

    // When/Then - the day, and the change's time to the minute
    expect(
      wordComment({ blob: BLOB, finding }).split("\n").slice(5, 7)
    ).toStrictEqual([
      "- **Last sign-off:** October 2, 2026, by `human:a`",
      "- **Marked as changed:** October 3, 2026, 09:05 UTC",
    ]);
  });

  test("names the cited files a branch changed, linking each in the diff", () => {
    // Given - a draft re-stamped for two files, one in the diff, with a
    // reason
    const finding: CheckFinding = {
      ...DRAFT,
      draft: { ...FACTS, change: "sources", reason: "src/check.ts changed" },
      sources: [
        { path: "src/check.ts", resource: "../../src/check.ts" },
        { path: "src/old.ts", resource: "../../src/old.ts" },
      ],
    };

    // When - wording it
    const body = wordComment({
      blob: BLOB,
      diffUrl: (path) => (path === "src/check.ts" ? "https://d" : undefined),
      finding,
    });

    // Then - each by its path from the root, in the facts and the step
    expect(body.split("\n").slice(5, 12)).toStrictEqual([
      "- **Last sign-off:** October 2, 2026, 15:00 UTC, by `human:a`",
      "- **Marked as changed:** October 3, 2026, 09:05 UTC",
      '- **Recorded reason:** "src/check.ts changed"',
      "- **Record text:** unchanged since the base branch; [`src/check.ts`](https://d) and `src/old.ts`, which the record cites, changed on this branch",
      "",
      "**What to do next** (pick one):",
      "",
    ]);
    expect(body.split("\n")[12]).toBe(
      "- **To sign off again,** check the record against [`src/check.ts`](https://d) and `src/old.ts`, then run `okf verify` and push. The next CI run resolves this thread."
    );
  });

  test("links no cited file when it isn't told where the diff is", () => {
    // Given - a draft re-stamped for a file whose name holds a backtick
    // and a line break
    const finding: CheckFinding = {
      ...DRAFT,
      draft: { ...FACTS, change: "sources" },
      sources: [{ path: "src/`a\n.ts", resource: "../src/`a\n.ts" }],
    };

    // When/Then - the file as code it can't close, with no link
    expect(wordComment({ blob: BLOB, finding }).split("\n")[7]).toBe(
      "- **Record text:** unchanged since the base branch; ``src/`a .ts``, which the record cites, changed on this branch"
    );
  });

  test("says only the frontmatter changed when no cited file did", () => {
    // Given - a draft whose frontmatter alone differs from the base
    const finding: CheckFinding = {
      ...DRAFT,
      draft: { ...FACTS, change: "frontmatter" },
    };

    // When/Then - the text bullet names the frontmatter
    expect(wordComment({ blob: BLOB, finding }).split("\n")[7]).toBe(
      "- **Record text:** unchanged since the base branch; only its frontmatter changed"
    );
  });

  test("words the finding T001 itself makes, with every fact", () => {
    // Given - T001's own finding on a re-stamped draft with a reason
    const text = record([
      "type: Decision",
      "status: draft",
      "generated: { by: claude-code/1.0, at: 2026-10-03T15:00:00Z }",
      "x-okf-restamp-reason: checked it; still holds",
      "verified: [{ by: human:a, at: 2026-10-02T15:00:00Z }]",
    ]);
    const { findings } = buildCheckReport({
      bundles: [
        {
          bundleDir: "kb",
          files: [
            readCheckedFile({
              baseText: undefined,
              bundleDir: "kb",
              doesExist: () => true,
              filePath: "kb/a.md",
              text,
            }),
          ],
        },
      ],
      rules: buildTrustRules(undefined).filter(({ code }) => code === "T001"),
      skipped: [],
    });

    // When - wording it
    const facts = findings.map((finding) =>
      wordComment({ blob: BLOB, finding }).split("\n").slice(5, 9)
    );

    // Then - the sign-off, the change and who made it, and the reason whole
    expect(facts).toStrictEqual([
      [
        "- **Last sign-off:** October 2, 2026, 15:00 UTC, by `human:a`",
        "- **Marked as changed:** October 3, 2026, 15:00 UTC, by `claude-code/1.0`",
        '- **Recorded reason:** "checked it; still holds"',
        "",
      ],
    ]);
  });

  test.each([
    { description: "LF", ending: "\n" },
    { description: "CRLF", ending: "\r\n" },
    { description: "a lone CR", ending: "\r" },
  ])(
    "keeps a reason split by $description in one bullet, defused",
    ({ ending }) => {
      // Given - a reason that mentions someone, opens a comment, leaves a
      // line blank, opens a quote, and ends in a line break, as a block
      // scalar does
      const reason = ["cc @b <!-- x", "", "> [!CAUTION]", ""].join(ending);
      const finding: CheckFinding = { ...DRAFT, draft: { ...FACTS, reason } };

      // When - wording it
      const body = wordComment({ blob: BLOB, finding });

      // Then - one bullet, its later lines indented, nothing live in it
      expect(body.split("\n").slice(7, 11)).toStrictEqual([
        `- **Recorded reason:** "cc @${ZERO_WIDTH_SPACE}b &lt;!-- x`,
        "",
        String.raw`  \> [!CAUTION]"`,
        "",
      ]);
    }
  );

  test("sets an actor and a time that can't be read as code, on one line", () => {
    // Given - a signer whose name holds a line break, a backtick and a bidi
    // mark, and a time no one can read
    const finding: CheckFinding = {
      ...DRAFT,
      draft: {
        ...FACTS,
        changedBy: "`bot`",
        signedOffAt: "soon",
        signedOffBy: "human:a\n\n> `x`\u202E @b",
      },
    };

    // When/Then - each as code it can't close, the break a space
    expect(
      wordComment({ blob: BLOB, finding }).split("\n").slice(5, 7)
    ).toStrictEqual([
      "- **Last sign-off:** `soon`, by ``human:a > `x` @b``",
      "- **Marked as changed:** October 3, 2026, 09:05 UTC, by `` `bot` ``",
    ]);
  });

  test("reads a time in SQL form, and writes it in UTC", () => {
    // Given - a sign-off in SQL form, and a change with an offset
    const finding: CheckFinding = {
      ...DRAFT,
      draft: {
        ...FACTS,
        changedAt: "2026-10-03T09:05:00+02:00",
        signedOffAt: "2026-10-02 15:00:00",
      },
    };

    // When/Then - both in words, in UTC
    expect(
      wordComment({ blob: BLOB, finding }).split("\n").slice(5, 7)
    ).toStrictEqual([
      "- **Last sign-off:** October 2, 2026, 15:00 UTC, by `human:a`",
      "- **Marked as changed:** October 3, 2026, 07:05 UTC",
    ]);
  });
});

describe("readReviewThread", () => {
  test.each([
    { description: "a workflow's login", login: "github-actions" },
    { description: "a REST bot login", login: "github-actions[bot]" },
  ])("reads a comment made with $description", ({ login }) => {
    // When/Then - the thread, its path decoded
    expect(readReviewThread(threadNode({ login }))).toStrictEqual(thread({}));
  });

  test.each([
    { description: "someone else's comment", node: threadNode({ login: "x" }) },
    {
      description: "a comment with no marker",
      node: threadNode({ body: "x" }),
    },
    { description: "a node with no comments", node: { id: "T1" } },
    {
      description: "a node with no resolved state",
      node: { ...(threadNode({}) as object), isResolved: "no" },
    },
    { description: "a value that isn't a node", node: [] },
    {
      description: "a marker whose path isn't valid percent-encoding",
      node: threadNode({ body: "x\n<!-- okf-check: %E0 T001 abc -->" }),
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
        commitId: HEAD,
        drafts: [DRAFT],
        files,
        pullUrl: PULL,
        threads: [],
      })
    ).toStrictEqual([
      {
        body: wordComment({ blob: BLOB, finding: DRAFT }),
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
      commitId: HEAD,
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
        commitId: HEAD,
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
        commitId: HEAD,
        drafts: [DRAFT],
        files,
        pullUrl: PULL,
        threads: [thread({ commentBody: "old wording" })],
      })
    ).toStrictEqual([
      {
        body: wordComment({ blob: BLOB, finding: DRAFT }),
        commentId: 7,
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
      commitId: HEAD,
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
    expect(actions[1]).toMatchObject({
      body: expect.stringMatching(
        /^> ↪️ \*\*Superseded\*\* at \[`e8da364`\]\(https:\/\/github\.com\/o\/r\/pull\/1\/commits\/e8da3644c0b1\)[\s\S]*<!-- okf-check: kb%2Fa\.md T001 0 -->$/u
      ) as unknown,
      threadId: "T1",
    });
  });

  test("posts again when every thread for an older blob is resolved", () => {
    // When/Then - a new comment
    expect(
      planReviewComments({
        commitId: HEAD,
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
        commitId: HEAD,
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
        commitId: HEAD,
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
      commitId: HEAD,
      drafts: [],
      files,
      pullUrl: PULL,
      threads: [thread({ commentBody: wordComment({ blob: BLOB, finding }) })],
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
      commitId: HEAD,
      drafts: [],
      files,
      pullUrl: PULL,
      threads: [thread({})],
    });

    // Then - a quote on top, then the report as history, with no steps
    expect(action?.kind === "resolve" && action.body.split("\n")).toStrictEqual(
      [
        `> ✅ **Resolved by \`okf check\`** at [\`e8da364\`](${PULL}/commits/e8da3644c0b1): the record is no longer reported as a draft.`,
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
    const commentBody = wordComment({ blob: BLOB, finding });

    // When - its draft is no longer reported
    const [action] = planReviewComments({
      commitId: HEAD,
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
      commitId: HEAD,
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
      commitId: HEAD,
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
