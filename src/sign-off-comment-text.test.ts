import fc from "fast-check";
import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";

import { DRAFT, FACTS, HEAD_COMMIT, NEW_DRAFT } from "#test/review";
import { COMMENT_CASE_ARB, PULL_URL, wordCase } from "#test/sign-off-text";

import type { CheckFinding } from "./check-report.ts";
import type { RecordState } from "./sign-off-states.ts";

import { formatCheckboxLine, readTicked } from "./sign-off-checkbox.ts";
import {
  dropDetails,
  readPullUrl,
  rewriteLeft,
} from "./sign-off-comment-text.ts";
import {
  formatDraftLine,
  formatHeadLine,
  readDraftLines,
} from "./sign-off-lines.ts";
import { listCandidates } from "./sign-off-plan.ts";

/** The fixed seed and run count of the property. */
const RUN_OPTIONS = { numRuns: 300, seed: 13 };

/** The comment's link to kb/a.md's file in the diff. */
const LINK = `[\`kb/a.md\`](${PULL_URL}/files#diff-${createHash("sha256").update("kb/a.md").digest("hex")})`;

/** The comment for many drafts changed since verified, each with facts. */
function wordMany(count: number): string {
  const paths = Array.from(
    { length: count },
    (_unused, index) => `kb/${String(index).padStart(3, "0")}.md`
  );

  return wordCase({
    drafts: paths.map((path) => ({ ...DRAFT, path })),
    files: new Map(paths.map((path) => [path, "aaaa"])),
    states: paths.map((path) => ({
      blob: "aaaa",
      isNew: false,
      path,
      state: "sign-off" as const,
    })),
  });
}

/** Who left a record, and with which comment. */
const LEFT_BY = { commentId: 9, login: "ann" };

/** Two drafts waiting to be verified, in the diff at their blobs. */
const READY = {
  files: new Map([
    ["kb/a.md", "aaaa"],
    ["kb/b.md", "bbbb"],
  ]),
  states: [
    {
      blob: "aaaa",
      isNew: true,
      path: "kb/a.md",
      state: "sign-off",
    },
    {
      blob: "bbbb",
      isNew: false,
      path: "kb/b.md",
      state: "sign-off",
    },
  ] satisfies RecordState[],
};

/**
 * The comment for `READY` as an older okf-check worded it, before
 * "verify" was the comment's one verb.
 */
const OLD_BODY = [
  "## 📝 Draft records",
  "",
  `**2 draft records**, 2 waiting for a sign-off, 2 ready to sign off here, as of [\`e8da364\`](${PULL_URL}/commits/${HEAD_COMMIT}).`,
  "",
  `- ${LINK} · needs a sign-off.`,
  "- `kb/b.md` · needs a new sign-off.",
  "",
  "**To sign off,** post this as a new comment, with nothing before it.",
  "",
  formatDraftLine({ blob: "aaaa", commit: HEAD_COMMIT, path: "kb/a.md" }),
  formatDraftLine({ blob: "bbbb", commit: HEAD_COMMIT, path: "kb/b.md" }),
  formatHeadLine(HEAD_COMMIT),
  "<!-- okf-unreachable: 0 -->",
  "<!-- okf-check: sign-off-comment -->",
].join("\n");

describe("rewriteLeft", () => {
  test("marks each record left, its row, and the waiting count", () => {
    // Given - the comment for two drafts waiting to be verified
    const body = wordCase(READY);

    // When - one is left
    const rewritten = rewriteLeft({
      body,
      left: new Map([["kb/b.md", LEFT_BY]]),
    });

    // Then - the comment the comments job would write with it left
    expect(rewritten).toBe(
      wordCase({
        ...READY,
        states: [
          {
            blob: "aaaa",
            isNew: true,
            path: "kb/a.md",
            state: "sign-off",
          },
          { left: LEFT_BY, path: "kb/b.md", state: "draft" },
        ],
      })
    );

    expect(rewritten?.split("\n").slice(0, 3)).toStrictEqual([
      "## 📝 1 draft to verify",
      "",
      "`jj` needs to verify it, or leave it as a draft, before this pull request can merge. Until then the `⏳ OKF drafts` check fails.",
    ]);
  });

  test("says nothing waits once every draft is left", () => {
    // When - both drafts are left
    const rewritten = rewriteLeft({
      body: wordCase(READY),
      left: new Map([
        ["kb/a.md", LEFT_BY],
        ["kb/b.md", LEFT_BY],
      ]),
    });

    // Then - the heading and the line under it say so
    expect(rewritten?.split("\n").slice(0, 3)).toStrictEqual([
      "## 📝 Draft records",
      "",
      "✅ **Nothing blocks this pull request from merging.**",
    ]);
  });

  test("writes what the comments job would, whichever records are left", () => {
    fc.assert(
      fc.property(
        COMMENT_CASE_ARB,
        fc.infiniteStream(fc.boolean()),
        fc.boolean(),
        fc.constantFrom([], ["jj"], ["jj", "ann"], ["jj", "ann", "bo"]),
        (cases, picks, hasCheckbox, signers) => {
          const comment = { ...cases, hasCheckbox, signers };

          // Given - some of the drafts waiting to be verified, to leave
          const chosen = new Set(
            comment.states
              .filter((record) => record.state === "sign-off")
              .filter(() => picks.next().value === true)
              .map(({ path }) => path)
          );

          fc.pre(chosen.size > 0);

          // When - leaving them in the comment the states write
          const rewritten = rewriteLeft({
            body: wordCase(comment),
            left: new Map([...chosen].map((path) => [path, LEFT_BY])),
          });

          // Then - the comment the states write with them left
          expect(rewritten).toBe(
            wordCase({
              ...comment,
              states: comment.states.map((record) =>
                chosen.has(record.path)
                  ? {
                      left: LEFT_BY,
                      path: record.path,
                      state: "draft",
                    }
                  : record
              ),
            })
          );
        }
      ),
      RUN_OPTIONS
    );
  });

  test.each([
    { description: "unticked", isTicked: false },
    { description: "ticked", isTicked: true },
  ])(
    "keeps the checkbox $description while a record is left to sign",
    ({ isTicked }) => {
      // Given - the comment with its checkbox, as someone left it
      const body = wordCase({ ...READY, hasCheckbox: true }).replace(
        formatCheckboxLine(false),
        formatCheckboxLine(isTicked)
      );

      // When - one record is left
      const rewritten = rewriteLeft({
        body,
        left: new Map([["kb/b.md", LEFT_BY]]),
      });

      // Then - the checkbox as it was
      expect(rewritten === undefined ? undefined : readTicked(rewritten)).toBe(
        isTicked
      );
    }
  );

  test("drops a checked checkbox once every record is left", () => {
    // Given - the comment with its checkbox checked
    const body = wordCase({ ...READY, hasCheckbox: true }).replace(
      formatCheckboxLine(false),
      formatCheckboxLine(true)
    );

    // When - both records are left
    const rewritten = rewriteLeft({
      body,
      left: new Map([
        ["kb/a.md", LEFT_BY],
        ["kb/b.md", LEFT_BY],
      ]),
    });

    // Then - no checkbox, and the plain step in its place
    expect(rewritten).toBeDefined();
    expect(readTicked(rewritten ?? "")).toBeUndefined();
    expect(rewritten).not.toContain("**Or post a comment:**");
    expect(rewritten).toContain("**To verify, post a comment:**");
  });

  test("leaves a comment alone whose checkbox step was changed", () => {
    // Given - the comment with its checkbox's note reworded
    const body = wordCase({ ...READY, hasCheckbox: true }).replace(
      formatCheckboxLine(false),
      "- [ ] Something else"
    );

    // When - both records are left
    const rewritten = rewriteLeft({
      body,
      left: new Map([
        ["kb/a.md", LEFT_BY],
        ["kb/b.md", LEFT_BY],
      ]),
    });

    // Then - the changed line kept, as it was
    expect(rewritten).toContain("- [ ] Something else");
  });

  test.each([
    {
      body: () => wordCase(READY).replace(/<!-- okf-head: .* -->\n/u, ""),
      description: "a comment whose lines can't be read",
    },
    {
      body: () =>
        [
          "## 📝 1 draft to verify",
          "",
          "`jj` needs to verify it, or leave it as a draft, before this pull request can merge. Until then the `⏳ OKF drafts` check fails.",
          formatDraftLine({
            blob: "bbbb",
            commit: HEAD_COMMIT,
            path: "kb/b.md",
          }),
          formatHeadLine(HEAD_COMMIT),
          "<!-- okf-unreachable: 0 -->",
        ].join("\n"),
      description: "a comment with no link to read the page from",
    },
    {
      body: () =>
        wordCase(READY).replace(/<!-- okf-draft: kb%2Fb\.md .* -->\n/u, ""),
      description: "a record with no ready line",
    },
    {
      body: () => wordCase(READY).replace(/<!-- okf-unreachable: 0 -->\n/u, ""),
      description: "a comment that doesn't count the records with no line",
    },
    {
      body: () =>
        wordCase(READY).replace("## 📝 2 drafts to verify", "## 📝 Drafts"),
      description: "a heading with no waiting count",
    },
    {
      body: () =>
        wordCase(READY).replace("needs to verify them", "should verify them"),
      description: "a line under the heading that isn't as the check wrote it",
    },
    {
      body: () =>
        wordCase(READY).replace(
          "· not verified: edited in this pull request",
          "· is edited"
        ),
      description: "a record whose row isn't as the check wrote it",
    },
    {
      body: () => OLD_BODY,
      description: "a comment an older okf-check worded",
    },
  ])("gives nothing for $description", ({ body }) => {
    // When/Then - nothing to write
    expect(
      rewriteLeft({ body: body(), left: new Map([["kb/b.md", LEFT_BY]]) })
    ).toBeUndefined();
  });
});

describe("readPullUrl", () => {
  test.each([
    {
      body: wordCase(READY),
      description: "the page from the link to the head it's as of",
      expected: PULL_URL,
    },
    {
      body: wordCase({ files: new Map(), states: [] }),
      description: "nothing from a comment with no draft",
      expected: undefined,
    },
    {
      body: OLD_BODY,
      description: "nothing from a comment an older okf-check worded",
      expected: undefined,
    },
  ])("reads $description", ({ body, expected }) => {
    // When/Then - the page
    expect(readPullUrl(body)).toBe(expected);
  });
});

describe("wordSignOffComment", () => {
  test("offers the checkbox exactly when /okf verify all would sign a line", () => {
    fc.assert(
      fc.property(COMMENT_CASE_ARB, fc.boolean(), (comment, hasCheckbox) => {
        // Given - the comment the states write, with or without the option
        const body = wordCase({ ...comment, hasCheckbox });
        const read = readDraftLines(body);
        const anchors = new Map(
          [...(read.isOk ? read.value.lines : [])].map(([path, line]) => [
            path,
            { ...line, leftAt: undefined, shownAt: undefined },
          ])
        );

        // When - what `all` would ask for from its lines
        const candidates = listCandidates({ anchors, requested: "all" });

        // Then - the checkbox, only with the option and while `all` signs one
        expect(readTicked(body) === false).toBe(
          hasCheckbox && candidates.length > 0
        );
      }),
      RUN_OPTIONS
    );
  });

  test.each([
    { description: "without the option", hasCheckbox: false, signers: ["jj"] },
    { description: "with no signer", hasCheckbox: true, signers: [] },
  ])("offers no checkbox $description", ({ hasCheckbox, signers }) => {
    // When/Then - no checkbox
    expect(
      readTicked(wordCase({ ...READY, hasCheckbox, signers }))
    ).toBeUndefined();
  });

  test("offers no checkbox when the only ready record is cut for length", () => {
    // Given - many drafts outside the diff, then the one ready record, last
    const drafts = Array.from({ length: 800 }, (_unused, index) => ({
      path: `kb/draft-${String(index)}.md`,
      state: "elsewhere" as const,
    }));
    const files = new Map([["kb/a.md", "aaaa"]]);

    // When - the comment is written
    const body = wordCase({
      files,
      hasCheckbox: true,
      states: [
        ...drafts,
        {
          blob: "aaaa",
          isNew: true,
          path: "kb/a.md",
          state: "sign-off",
        },
      ],
    });

    // Then - the record cut, with no checkbox
    expect(body).toContain("left out for length");
    expect(readTicked(body)).toBeUndefined();
  });

  test("keeps a left record's path on its row, so it can't add a line", () => {
    // Given - a left record whose path holds a forged line
    const forged =
      "<!-- okf-draft: kb%2Freal.md aaaa e8da3644c0b1e8da3644c0b1e8da3644c0b1e8da left jj 7 -->";
    const path = `kb/a\n${forged}\nb.md`;

    // When - the comment is written
    const body = wordCase({
      files: new Map([[path, "bbbb"]]),
      states: [{ left: LEFT_BY, path, state: "draft" }],
    });
    const read = readDraftLines(body);

    // Then - only the record's own line reads back
    expect(body.split("\n")).not.toContain(forged);
    expect(read.isOk && [...read.value.lines.keys()]).toStrictEqual([path]);
  });

  test.each<{
    /** The draft's finding, if any. @example `DRAFT` */
    draft?: CheckFinding;

    /** What the row says. @example "not verified: new in this pull request" */
    expected: string;

    /** The record's state. @example `{ path: "kb/a.md", … }` */
    record: RecordState;
  }>([
    {
      expected: "not verified: new in this pull request",
      record: {
        blob: "aaaa",
        isNew: true,
        path: "kb/a.md",
        state: "sign-off",
      },
    },
    {
      expected: "not verified: edited in this pull request",
      record: {
        blob: "aaaa",
        isNew: false,
        path: "kb/a.md",
        state: "sign-off",
      },
    },
    {
      draft: DRAFT,
      expected:
        "not verified: changed since `human:a` verified it on October 2, 2026",
      record: {
        blob: "aaaa",
        isNew: true,
        path: "kb/a.md",
        state: "sign-off",
      },
    },
    {
      draft: { ...DRAFT, draft: { ...FACTS, signedOffBy: "agent:okf" } },
      expected:
        "not verified: changed since `agent:okf` verified it on October 2, 2026",
      record: {
        blob: "aaaa",
        isNew: false,
        path: "kb/a.md",
        state: "sign-off",
      },
    },
    {
      expected: "not verified: edited in this pull request",
      record: {
        blob: "aaaa",
        isNew: false,
        path: "kb/a.md",
        state: "sign-off",
      },
    },
    {
      expected: `left as a draft by \`ann\` ([comment](${PULL_URL}#issuecomment-9)). To verify it anyway: \`/okf verify kb/a.md\`.`,
      record: {
        left: LEFT_BY,
        path: "kb/a.md",
        state: "draft",
      },
    },
    {
      expected:
        "not changed by this pull request, so verify it in a terminal: run `okf verify` and push.",
      record: { path: "kb/a.md", state: "elsewhere" },
    },
    {
      expected: "✅ no longer a draft.",
      record: { path: "kb/a.md", state: "settled" },
    },
    {
      expected: "no longer in this pull request.",
      record: { path: "kb/a.md", state: "removed" },
    },
  ])("words a $record.state row: $expected", ({ draft, expected, record }) => {
    // When - the comment for the record, in the diff
    const body = wordCase({
      drafts: draft === undefined ? [] : [draft],
      files: new Map([["kb/a.md", "aaaa"]]),
      states: [record],
    });

    // Then - its row, linked into the diff
    expect(body.split("\n")).toContain(`- ${LINK} · ${expected}`);
  });

  test("folds each draft's facts under its row, indented, and none for a new one", () => {
    // Given - a draft verified before, then one never verified
    const drafts = [DRAFT, { ...NEW_DRAFT, path: "kb/b.md" }];

    // When - the comment is written
    const lines = wordCase({
      drafts,
      files: new Map([
        ["kb/a.md", "aaaa"],
        ["kb/b.md", "bbbb"],
      ]),
      states: [
        {
          blob: "aaaa",
          isNew: false,
          path: "kb/a.md",
          state: "sign-off",
        },
        {
          blob: "bbbb",
          isNew: true,
          path: "kb/b.md",
          state: "sign-off",
        },
      ],
    }).split("\n");
    const row = lines.findIndex((line) =>
      line.endsWith("verified it on October 2, 2026")
    );

    // Then - the block under the first row, a blank line after, then the
    // second row with none
    expect(lines.slice(row + 1, row + 9)).toStrictEqual([
      "  <details><summary>Why it needs verifying again</summary>",
      "",
      "  - **Last verified:** October 2, 2026, 15:00 UTC, by `human:a`",
      "  - **Marked as changed:** October 3, 2026, 09:05 UTC",
      "",
      "  </details>",
      "",
      expect.stringMatching(
        /^- \[`kb\/b\.md`\]\(.*\) · not verified: new in this pull request$/u
      ),
    ]);

    expect(lines[row + 9]).toBe("");
  });

  test("drops every folded block before it leaves out a row", () => {
    // When - the comment for records whose rows fit, but not with blocks
    const body = wordMany(200);

    // Then - every row and line, and no block
    expect(body.length).toBeLessThanOrEqual(60_000);
    expect(wordMany(2)).toContain("<details>");
    expect(body).not.toContain("<details>");
    expect(body).not.toContain("left out for length");
    expect(body.match(/ · not verified: changed since /gmu)).toHaveLength(200);
    expect(body.match(/^<!-- okf-draft: /gmu)).toHaveLength(200);
  });

  test("leaves out rows once they don't fit even without blocks", () => {
    // When - the comment for more records than fit
    const body = wordMany(400);
    const rows = body.match(/ · not verified: changed since /gmu) ?? [];

    // Then - no block, and the rows left out counted, each kept with its line
    expect(body.length).toBeLessThanOrEqual(60_000);
    expect(body).not.toContain("<details>");

    expect(body).toContain(
      `- …and ${String(400 - rows.length)} more, left out for length.`
    );

    expect(body.match(/^<!-- okf-draft: /gmu)).toHaveLength(rows.length);
  });
});

describe("wordSignOffComment's words", () => {
  /** One new draft, waiting to be verified, in the diff. */
  const ONE_NEW = {
    files: new Map([["kb/a.md", "aaaa"]]),
    states: [
      {
        blob: "aaaa",
        isNew: true,
        path: "kb/a.md",
        state: "sign-off",
      },
    ] satisfies RecordState[],
  };

  test("words one new draft, with the checkbox, for one signer", () => {
    // When - the comment for it
    const body = wordCase({ ...ONE_NEW, hasCheckbox: true });

    // Then - the whole comment
    expect(body).toBe(
      [
        "## 📝 1 draft to verify",
        "",
        "`jj` needs to verify it, or leave it as a draft, before this pull request can merge. Until then the `⏳ OKF drafts` check fails.",
        "",
        `- ${LINK} · not verified: new in this pull request`,
        "",
        "**Verifying says you read it and it's right.** It adds your name to the draft in a commit on this branch.",
        "",
        '- [ ] **Verify every record marked "not verified" or "verify again"**',
        "",
        "**Or post a comment:**",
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
        "",
        `As of [\`e8da364\`](${PULL_URL}/commits/${HEAD_COMMIT}). Updates on each CI run.`,
        "",
        formatDraftLine({ blob: "aaaa", commit: HEAD_COMMIT, path: "kb/a.md" }),
        formatHeadLine(HEAD_COMMIT),
        "<!-- okf-unreachable: 0 -->",
        "<!-- okf-check: sign-off-comment -->",
      ].join("\n")
    );
  });

  test.each([
    {
      description: "several signers, each as code",
      expected:
        "`jj`, `ann` or `bo` needs to verify them, or leave them as drafts, before this pull request can merge. Until then the `⏳ OKF drafts` check fails.",
      isBlocked: false,
      signers: ["jj", "ann", "bo"],
    },
    {
      description: "no signer, in a terminal",
      expected:
        "Verify them in a terminal before this pull request can merge. Until then the `⏳ OKF drafts` check fails.",
      isBlocked: false,
      signers: [],
    },
    {
      description: "a repo that blocks drafts",
      expected:
        "`jj` or `ann` needs to verify them before this pull request can merge; this repo blocks drafts with `drafts: block` in its okf config, so they can't merge as drafts. Until then the `⏳ OKF drafts` check fails.",
      isBlocked: true,
      signers: ["jj", "ann"],
    },
  ])(
    "says who needs to verify, for $description",
    ({ expected, isBlocked, signers }) => {
      // When - the comment for two waiting drafts
      const lines = wordCase({ ...READY, isBlocked, signers }).split("\n");

      // Then - the heading counts them, and the line under it says who
      expect(lines.slice(0, 3)).toStrictEqual([
        "## 📝 2 drafts to verify",
        "",
        expected,
      ]);
    }
  );

  test("says a blocked draft can't merge as one, alone", () => {
    // When - the comment for one waiting draft, in a repo that blocks them
    const lines = wordCase({ ...ONE_NEW, isBlocked: true }).split("\n");

    // Then - the line under the heading, and no way to leave it
    expect(lines[2]).toBe(
      "`jj` needs to verify it before this pull request can merge; this repo blocks drafts with `drafts: block` in its okf config, so it can't merge as a draft. Until then the `⏳ OKF drafts` check fails."
    );

    expect(lines).not.toContain("/okf leave-draft all");
  });

  test.each([
    {
      description: "with no signer, only the terminal",
      expected: [
        "**Verifying says you read it and it's right.** It adds your name to the draft in a commit on this branch.",
        "",
        "**To verify,** run `okf verify` in a terminal and push.",
        "",
      ],
      hasCheckbox: true,
      signers: [],
    },
    {
      description: "without the checkbox, a comment to post",
      expected: [
        "**Verifying says you read it and it's right.** It adds your name to the draft in a commit on this branch.",
        "",
        "**To verify, post a comment:**",
        "",
      ],
      hasCheckbox: false,
      signers: ["jj"],
    },
  ])("words the steps $description", ({ expected, hasCheckbox, signers }) => {
    // When - the comment for one waiting draft
    const lines = wordCase({ ...ONE_NEW, hasCheckbox, signers }).split("\n");
    const start = lines.indexOf(expected[0] ?? "");

    // Then - the steps
    expect(lines.slice(start, start + expected.length)).toStrictEqual(expected);
  });

  test("says nothing waits while a left draft is listed", () => {
    // When - the comment for one draft, left
    const lines = wordCase({
      files: new Map([["kb/a.md", "aaaa"]]),
      states: [{ left: LEFT_BY, path: "kb/a.md", state: "draft" }],
    }).split("\n");

    // Then - the heading, the line under it, and when it's as of
    expect(lines.slice(0, 3)).toStrictEqual([
      "## 📝 Draft records",
      "",
      "✅ **Nothing blocks this pull request from merging.**",
    ]);

    expect(lines).toContain(
      `As of [\`e8da364\`](${PULL_URL}/commits/${HEAD_COMMIT}). Updates on each CI run.`
    );
  });

  test("says nothing is left to verify once every draft is settled", () => {
    // When - the comment for one record, no longer a draft
    const lines = wordCase({
      files: new Map([["kb/a.md", "aaaa"]]),
      states: [{ path: "kb/a.md", state: "settled" }],
    }).split("\n");

    // Then - the heading and when it was checked, with no steps
    expect(lines.slice(0, 5)).toStrictEqual([
      "## 📝 Draft records",
      "",
      `✅ **Nothing to verify** at [\`e8da364\`](${PULL_URL}/commits/${HEAD_COMMIT}), checked December 9, 2026, 18:04 UTC.`,
      "",
      `- ${LINK} · ✅ no longer a draft.`,
    ]);

    expect(lines.join("\n")).not.toContain("Verifying says");
  });
});

describe("dropDetails", () => {
  test("drops each folded block and the blank line after it, and nothing else", () => {
    // Given - two rows with blocks, one ending the list, and one row without
    const block = [
      "  <details><summary>Why it needs verifying again</summary>",
      "",
      '  - **Reason:** "why"',
      "",
      "  </details>",
    ];
    const body = [
      "- `kb/a.md` · not verified: changed since …",
      ...block,
      "",
      "- `kb/b.md` · not verified: new in this pull request",
      "- `kb/c.md` · not verified: changed since …",
      ...block,
      "**To verify, post a comment:**",
    ].join("\n");

    // When - dropping them
    const dropped = dropDetails(body);

    // Then - the rows and the steps alone
    expect(dropped.split("\n")).toStrictEqual([
      "- `kb/a.md` · not verified: changed since …",
      "- `kb/b.md` · not verified: new in this pull request",
      "- `kb/c.md` · not verified: changed since …",
      "**To verify, post a comment:**",
    ]);
  });
});
