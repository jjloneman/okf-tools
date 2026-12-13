import { describe, expect, test } from "vitest";

import {
  BLOB,
  changed,
  DRAFT,
  NEXT_COMMIT,
  PULL_URL,
  sourceChanged,
} from "#test/review";
import { NOW } from "#test/review-run";

import { formatCheckboxLine } from "./sign-off-checkbox.ts";
import { planSignOffComment, planSignOffStatus } from "./sign-off-comment.ts";
import {
  formatDraftLine,
  formatHeadLine,
  formatListedLine,
} from "./sign-off-lines.ts";

/** The hidden line that ends the comment. */
const MARKER = "<!-- okf-check: sign-off-comment -->";

/** The head commit the run checked. */
const COMMIT = "1234567890abcdef1234567890abcdef12345678";

/** What every plan below shares, past its drafts, files and comment. */
const PARTS = {
  commitId: COMMIT,
  hasCheckbox: true,
  now: NOW,
  pullUrl: PULL_URL,
  signers: ["jj"],
  titles: new Map<string, string>(),
};

/** kb/a.md's T007, signed off, for a change to src/a.ts. */
const RENEWAL = sourceChanged({ cited: "src/a.ts", isSignedOff: true });

/** An earlier comment the bot alone wrote, holding the given lines. */
function earlier(lines: readonly string[]): {
  /** Its text and history. @example `{ body: "…", revisions: [] }` */
  history: {
    /** Who posted it. @example "github-actions" */
    author: string;

    /** Its text. @example "Draft records…" */
    body: string;

    /** When it was posted. @example "2026-12-09T17:00:00Z" */
    createdAt: string;

    /** Its edits, none. @example [] */
    revisions: [];
  };

  /** Its ID. @example 1 */
  id: number;
} {
  return {
    history: {
      author: "github-actions",
      body: [
        "Draft records.",
        ...lines,
        formatHeadLine(NEXT_COMMIT),
        MARKER,
      ].join("\n"),
      createdAt: "2026-12-09T17:00:00Z",
      revisions: [],
    },
    id: 1,
  };
}

describe("planSignOffComment, for a record to verify again", () => {
  test("posts the first comment for a renewal with no draft", () => {
    // When - planning for a signed-off record whose cited file changed
    const action = planSignOffComment({
      ...PARTS,
      drafts: [RENEWAL],
      existing: undefined,
      files: changed([["kb/a.md", BLOB]]),
    });
    const lines = action.kind === "create" ? action.body.split("\n") : [];

    // Then - a renewal line, its row, nothing waiting, and the checkbox
    expect(action.kind).toBe("create");

    expect(lines).toStrictEqual(
      expect.arrayContaining([
        "## 📝 Draft records",
        "✅ **Nothing blocks this pull request from merging.**",
        expect.stringContaining(
          "· verify again: `human:a` verified it on October 2, 2026, then `src/a.ts` changed."
        ),
        formatCheckboxLine(false),
        formatDraftLine({
          blob: BLOB,
          commit: COMMIT,
          isRenewal: true,
          path: "kb/a.md",
        }),
        "<!-- okf-unreachable: 0 -->",
      ])
    );
  });

  test("posts nothing for a T007 on a record never signed off", () => {
    // When/Then - no comment for a draft under okf.drafts: allow
    expect(
      planSignOffComment({
        ...PARTS,
        drafts: [sourceChanged({ cited: "src/a.ts", isSignedOff: false })],
        existing: undefined,
        files: changed([["kb/a.md", BLOB]]),
      })
    ).toStrictEqual({ kind: "none" });
  });

  test("keeps a settled renewal's line, as no longer in the diff", () => {
    // Given - an earlier renewal line for a record outside the diff
    const line = formatDraftLine({
      blob: BLOB,
      commit: NEXT_COMMIT,
      isRenewal: true,
      path: "kb/a.md",
    });

    // When - planning with no finding for it
    const action = planSignOffComment({
      ...PARTS,
      drafts: [],
      existing: earlier([line]),
      files: changed([]),
    });
    const body = action.kind === "update" ? action.body : "";

    // Then - its row done, and its listed line, at the blob 0
    expect(body).toContain("· ✅ no longer needs verifying again.");

    expect(body).toContain(
      formatListedLine({
        blob: "0",
        commit: COMMIT,
        isRenewal: true,
        path: "kb/a.md",
      })
    );
  });

  test("gives a record behind the base branch a row and no line", () => {
    // When - planning for a change the head doesn't hold
    const action = planSignOffComment({
      ...PARTS,
      drafts: [
        DRAFT,
        sourceChanged({
          cited: "src/a.ts",
          isInHead: false,
          isSignedOff: true,
          path: "kb/b.md",
        }),
      ],
      existing: undefined,
      files: changed([
        ["kb/a.md", BLOB],
        ["kb/b.md", BLOB],
      ]),
    });
    const body = action.kind === "create" ? action.body : "";

    // Then - the row says to merge the base branch in, with no line
    expect(body).toContain(
      "`src/a.ts` changed on the base branch since it was verified, so merge the base branch in to verify it again here."
    );

    expect(body).not.toContain("kb%2Fb.md");
  });
});

describe("planSignOffComment's line commits", () => {
  /** kb/a.md's earlier line, at its blob, for an earlier commit. */
  const LINE = formatDraftLine({
    blob: BLOB,
    commit: NEXT_COMMIT,
    path: "kb/a.md",
  });

  test.each([
    {
      description: "keeps its commit while nothing it cites changed",
      expected: NEXT_COMMIT,
      movedPaths: new Set<string>(),
    },
    {
      description: "moves to the head once a file it cites changed",
      expected: COMMIT,
      movedPaths: new Set(["kb/a.md"]),
    },
  ])("$description", ({ expected, movedPaths }) => {
    // When - planning over the earlier line
    const action = planSignOffComment({
      ...PARTS,
      drafts: [DRAFT],
      existing: earlier([LINE]),
      files: changed([["kb/a.md", BLOB]]),
      movedPaths,
    });
    const body = action.kind === "update" ? action.body : "";

    // Then - the line's commit
    expect(body).toContain(
      formatDraftLine({ blob: BLOB, commit: expected, path: "kb/a.md" })
    );
  });
});

describe("planSignOffStatus, with T007s", () => {
  test.each([
    {
      description: "success for a renewal alone",
      drafts: [RENEWAL],
      expected: "No draft is waiting to be verified.",
    },
    {
      description: "not blocked by a T007 that's an error",
      drafts: [
        DRAFT,
        {
          ...sourceChanged({ cited: "src/a.ts", isSignedOff: false }),
          severity: "error" as const,
        },
      ],
      expected: "1 draft to verify or leave with /okf leave-draft.",
    },
  ])("posts $description", ({ drafts, expected }) => {
    // When - planning the status
    const status = planSignOffStatus({
      drafts,
      existing: undefined,
      files: changed([["kb/a.md", BLOB]]),
    });

    // Then - its description
    expect(status.description).toBe(expected);
  });
});
