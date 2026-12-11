import fc from "fast-check";
import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";

import { DRAFT, HEAD_COMMIT, NEW_DRAFT } from "#test/review";
import { COMMENT_CASE_ARB, PULL_URL, wordCase } from "#test/sign-off-text";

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

/** The comment for many records that need a sign-off, each with facts. */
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
      isChanged: true,
      path,
      state: "sign-off" as const,
    })),
  });
}

/** Who left a record, and with which comment. */
const LEFT_BY = { commentId: 9, login: "ann" };

/** Two records that need a sign-off, in the diff at their blobs. */
const READY = {
  files: new Map([
    ["kb/a.md", "aaaa"],
    ["kb/b.md", "bbbb"],
  ]),
  states: [
    { blob: "aaaa", isChanged: false, path: "kb/a.md", state: "sign-off" },
    { blob: "bbbb", isChanged: true, path: "kb/b.md", state: "sign-off" },
  ] satisfies RecordState[],
};

describe("rewriteLeft", () => {
  test("marks each record left, its row, and the waiting count", () => {
    // Given - the comment for two records that need a sign-off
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
            isChanged: false,
            path: "kb/a.md",
            state: "sign-off",
          },
          { isChanged: true, left: LEFT_BY, path: "kb/b.md", state: "draft" },
        ],
      })
    );

    expect(rewritten).toContain(
      `**2 draft records**, 1 waiting for a sign-off, 2 ready to sign off here,`
    );
  });

  test("writes what the comments job would, whichever records are left", () => {
    fc.assert(
      fc.property(
        COMMENT_CASE_ARB,
        fc.infiniteStream(fc.boolean()),
        fc.boolean(),
        (cases, picks, hasCheckbox) => {
          const comment = { ...cases, hasCheckbox };

          // Given - some of the records that need a sign-off, to leave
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
                      isChanged: record.isChanged,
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

  test("drops a ticked checkbox once every record is left", () => {
    // Given - the comment with its checkbox ticked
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

    // Then - no checkbox, and nothing else of it
    expect(rewritten).toBeDefined();
    expect(readTicked(rewritten ?? "")).toBeUndefined();
    expect(rewritten).not.toContain("in one step");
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
          "✅ **Nothing is waiting for a sign-off**.",
          formatDraftLine({
            blob: "aaaa",
            commit: HEAD_COMMIT,
            path: "kb/a.md",
          }),
          formatHeadLine(HEAD_COMMIT),
          "<!-- okf-unreachable: 0 -->",
        ].join("\n"),
      description: "a comment with no summary to read the page from",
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
      body: () => wordCase(READY).replace(" 2 waiting for a sign-off,", ""),
      description: "a summary with no waiting count",
    },
    {
      body: () => wordCase(READY).replace("needs a new sign-off", "is edited"),
      description: "a record whose row isn't as the check wrote it",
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
      description: "the page from a summary of drafts",
      expected: PULL_URL,
    },
    {
      body: wordCase({ files: new Map(), states: [] }),
      description: "nothing from a summary with no draft",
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
      isChanged: true,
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
        { blob: "aaaa", isChanged: false, path: "kb/a.md", state: "sign-off" },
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
      states: [{ isChanged: false, left: LEFT_BY, path, state: "draft" }],
    });
    const read = readDraftLines(body);

    // Then - only the record's own line reads back
    expect(body.split("\n")).not.toContain(forged);
    expect(read.isOk && [...read.value.lines.keys()]).toStrictEqual([path]);
  });

  test.each<{
    /** What the row says. @example "needs a sign-off." */
    expected: string;

    /** The record's state. @example `{ path: "kb/a.md", … }` */
    record: RecordState;
  }>([
    {
      expected: "needs a sign-off.",
      record: {
        blob: "aaaa",
        isChanged: false,
        path: "kb/a.md",
        state: "sign-off",
      },
    },
    {
      expected: "needs a new sign-off.",
      record: {
        blob: "aaaa",
        isChanged: true,
        path: "kb/a.md",
        state: "sign-off",
      },
    },
    {
      expected: `left as a draft by \`ann\` ([comment](${PULL_URL}#issuecomment-9)). To sign it off anyway: \`/okf verify kb/a.md\`.`,
      record: {
        isChanged: true,
        left: LEFT_BY,
        path: "kb/a.md",
        state: "draft",
      },
    },
    {
      expected:
        "not changed by this pull request, so sign it off in a terminal: run `okf verify` and push.",
      record: { isChanged: true, path: "kb/a.md", state: "elsewhere" },
    },
    {
      expected: "✅ no longer a draft.",
      record: { isChanged: false, path: "kb/a.md", state: "settled" },
    },
    {
      expected: "no longer in this pull request.",
      record: { isChanged: false, path: "kb/a.md", state: "removed" },
    },
  ])("words a $record.state row: $expected", ({ expected, record }) => {
    // When - the comment for the record, in the diff
    const body = wordCase({
      files: new Map([["kb/a.md", "aaaa"]]),
      states: [record],
    });

    // Then - its row, linked into the diff
    expect(body.split("\n")).toContain(`- ${LINK} · ${expected}`);
  });

  test("folds each draft's facts under its row, indented, and none for a new one", () => {
    // Given - a draft signed off before, then one never signed off
    const drafts = [DRAFT, { ...NEW_DRAFT, path: "kb/b.md" }];

    // When - the comment is written
    const lines = wordCase({
      drafts,
      files: new Map([
        ["kb/a.md", "aaaa"],
        ["kb/b.md", "bbbb"],
      ]),
      states: [
        { blob: "aaaa", isChanged: true, path: "kb/a.md", state: "sign-off" },
        { blob: "bbbb", isChanged: false, path: "kb/b.md", state: "sign-off" },
      ],
    }).split("\n");
    const row = lines.findIndex((line) =>
      line.endsWith("needs a new sign-off.")
    );

    // Then - the block under the first row, a blank line after, then the
    // second row with none
    expect(lines.slice(row + 1, row + 9)).toStrictEqual([
      "  <details><summary>Why it needs a sign-off</summary>",
      "",
      "  - **Last sign-off:** October 2, 2026, 15:00 UTC, by `human:a`",
      "  - **Marked as changed:** October 3, 2026, 09:05 UTC",
      "",
      "  </details>",
      "",
      expect.stringMatching(/^- \[`kb\/b\.md`\]\(.*\) · needs a sign-off\.$/u),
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
    expect(body.match(/ · needs a new sign-off\.$/gmu)).toHaveLength(200);
    expect(body.match(/^<!-- okf-draft: /gmu)).toHaveLength(200);
  });

  test("leaves out rows once they don't fit even without blocks", () => {
    // When - the comment for more records than fit
    const body = wordMany(400);
    const rows = body.match(/ · needs a new sign-off\.$/gmu) ?? [];

    // Then - no block, and the rows left out counted, each kept with its line
    expect(body.length).toBeLessThanOrEqual(60_000);
    expect(body).not.toContain("<details>");

    expect(body).toContain(
      `- …and ${String(400 - rows.length)} more, left out for length.`
    );

    expect(body.match(/^<!-- okf-draft: /gmu)).toHaveLength(rows.length);
  });
});

describe("dropDetails", () => {
  test("drops each folded block and the blank line after it, and nothing else", () => {
    // Given - two rows with blocks, one ending the list, and one row without
    const block = [
      "  <details><summary>Why it needs a sign-off</summary>",
      "",
      '  - **Reason:** "why"',
      "",
      "  </details>",
    ];
    const body = [
      "- `kb/a.md` · needs a new sign-off.",
      ...block,
      "",
      "- `kb/b.md` · needs a sign-off.",
      "- `kb/c.md` · needs a new sign-off.",
      ...block,
      "**To sign off,** …",
    ].join("\n");

    // When - dropping them
    const dropped = dropDetails(body);

    // Then - the rows and the steps alone
    expect(dropped.split("\n")).toStrictEqual([
      "- `kb/a.md` · needs a new sign-off.",
      "- `kb/b.md` · needs a sign-off.",
      "- `kb/c.md` · needs a new sign-off.",
      "**To sign off,** …",
    ]);
  });
});
