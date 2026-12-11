import fc from "fast-check";
import { describe, expect, test } from "vitest";

import { HEAD_COMMIT } from "#test/review";
import { COMMENT_CASE_ARB, PULL_URL, wordCase } from "#test/sign-off-text";

import type { RecordState } from "./sign-off-states.ts";

import { formatCheckboxLine, readTicked } from "./sign-off-checkbox.ts";
import { readPullUrl, rewriteLeft } from "./sign-off-comment-text.ts";
import {
  formatDraftLine,
  formatHeadLine,
  readDraftLines,
} from "./sign-off-lines.ts";
import { listCandidates } from "./sign-off-plan.ts";

/** The fixed seed and run count of the property. */
const RUN_OPTIONS = { numRuns: 300, seed: 13 };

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
    // Given - many drafts, then the one ready record, last
    const drafts = Array.from({ length: 800 }, (_unused, index) => ({
      isChanged: true,
      path: `kb/draft-${String(index)}.md`,
      state: "draft" as const,
    }));
    const files = new Map([
      ...drafts.map(({ path }): [string, string] => [path, "cccc"]),
      ["kb/a.md", "aaaa"],
    ]);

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
});
