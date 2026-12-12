import { describe, expect, test } from "vitest";

import { BLOB, DRAFT, HEAD_COMMIT, PULL_URL } from "#test/review";
import { NOW } from "#test/review-run";

import { planLineLeave } from "./leave-draft-lines.ts";
import { MARKER } from "./sign-off-comment-text.ts";
import {
  type ExistingComment,
  planSignOffComment,
} from "./sign-off-comment.ts";
import { readAnchors } from "./sign-off-history.ts";
import {
  formatDraftLine,
  formatHeadLine,
  readListedLines,
} from "./sign-off-lines.ts";
import { planSignOff } from "./sign-off-plan.ts";
import { listRecordStates } from "./sign-off-states.ts";

/** When the fabricated person asked, after every comment. */
const ASKED_AT = "2026-12-10T00:00:00Z";

/** Who left a record. */
const LEFT_BY = { commentId: 9, login: "ann" };

/** Each record's blob at the head; kb/d.md is outside the diff. */
const BLOBS = new Map<string, string>(
  ["kb/a.md", "kb/b.md", "kb/c.md", "kb/e.md"].map((path) => [path, BLOB])
);

/** The drafts `okf check` reported; kb/e.md is no longer one. */
const DRAFTS = ["kb/a.md", "kb/b.md", "kb/c.md", "kb/d.md"].map((path) => ({
  ...DRAFT,
  path,
}));

/** The changed files, none removed. */
const FILES = {
  added: new Set<string>(),
  blobs: BLOBS,
  removed: new Set<string>(),
};

/**
 * An earlier run's comment: kb/b.md left at its blob, kb/c.md left before
 * it changed, and kb/e.md listed while it was a draft.
 */
const EXISTING: ExistingComment = {
  history: {
    author: "github-actions",
    body: [
      "Draft records.",
      formatDraftLine({
        blob: BLOB,
        commit: HEAD_COMMIT,
        left: LEFT_BY,
        path: "kb/b.md",
      }),
      formatDraftLine({
        blob: "bbbb",
        commit: HEAD_COMMIT,
        left: LEFT_BY,
        path: "kb/c.md",
      }),
      formatDraftLine({ blob: BLOB, commit: HEAD_COMMIT, path: "kb/e.md" }),
      formatHeadLine(HEAD_COMMIT),
      MARKER,
    ].join("\n"),
    createdAt: "2026-12-09T00:00:00Z",
    revisions: [],
  },
  id: 4,
};

/** The records the sign-off comment lists as needing a sign-off here. */
function listReady(): string[] {
  return listRecordStates({
    drafts: DRAFTS,
    files: FILES,
    lines: readListedLines(EXISTING.history.body),
  })
    .filter(({ state }) => state === "sign-off")
    .map(({ path }) => path);
}

/** The lines of the comment a run edits, read back as a sign-off reads them. */
function readPostedAnchors(): ReturnType<typeof readAnchors> {
  const action = planSignOffComment({
    commitId: HEAD_COMMIT,
    drafts: DRAFTS,
    existing: EXISTING,
    files: FILES,
    hasCheckbox: false,
    now: NOW,
    pullUrl: PULL_URL,
    signers: ["jj"],
    titles: new Map(),
  });

  return readAnchors({
    author: "github-actions",
    body: action.kind === "update" ? action.body : "",
    createdAt: "2026-12-09T00:00:00Z",
    revisions: [],
  });
}

describe("listRecordStates, against the commands it offers", () => {
  test("needs a sign-off for exactly the records /okf verify all signs", () => {
    // Given - the lines of the comment a run edits
    const anchors = readPostedAnchors();

    // When - planning `all` after the comment
    const signed = planSignOff({
      anchors: anchors.isOk ? anchors.value : new Map(),
      askedAt: ASKED_AT,
      files: BLOBS,
      requested: "all",
      retry: "",
      unread: new Map(),
    }).sign.map(({ path }) => path);

    // Then - the same records
    expect(listReady()).toStrictEqual(["kb/a.md", "kb/c.md"]);
    expect(signed).toStrictEqual(listReady());
  });

  test("offers /okf leave-draft all for exactly the records it leaves", () => {
    // Given - the lines of the comment a run edits
    const anchors = readPostedAnchors();

    // When - planning `all` after the comment
    const plan = planLineLeave({
      anchors: anchors.isOk ? anchors.value : new Map(),
      askedAt: ASKED_AT,
      files: BLOBS,
      requested: "all",
      retry: "",
      unread: new Map(),
    });

    // Then - the same records, and the one left already
    expect(plan.leave).toStrictEqual(listReady());
    expect(plan.already).toStrictEqual(["kb/b.md"]);
  });
});
