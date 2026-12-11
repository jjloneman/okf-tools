import { describe, expect, test } from "vitest";

import { BLOB, DRAFT, HEAD_COMMIT, PULL_URL, reviewThread } from "#test/review";
import { NOW } from "#test/review-run";

import type { ReviewThread } from "./review-plan.ts";

import { planLeaveDraft } from "./leave-draft-plan.ts";
import { planSignOffComment } from "./sign-off-comment.ts";
import { readAnchors } from "./sign-off-history.ts";
import { planSignOff } from "./sign-off-plan.ts";
import { listRecordStates } from "./sign-off-states.ts";

/** When the fabricated person asked, after every thread's comment. */
const ASKED_AT = "2026-12-10T00:00:00Z";

/** The records, each in a state a thread can leave it in. */
const PATHS = ["a", "b", "c", "d", "e", "f"].map((name) => `kb/${name}.md`);

/** Each record's blob at the head; kb/f.md is outside the diff. */
const BLOBS = new Map<string, string>(
  PATHS.slice(0, 5).map((path) => [path, BLOB])
);

/** A thread per state: current, resolved, outdated, edited, moved, outside. */
const THREADS: readonly ReviewThread[] = [
  reviewThread({ path: "kb/a.md" }),
  reviewThread({ isResolved: true, path: "kb/b.md" }),
  reviewThread({ blob: "bbbb", path: "kb/c.md" }),
  reviewThread({ editor: "ann", path: "kb/d.md" }),
  reviewThread({ path: "kb/e.md", threadPath: "kb/x.md" }),
  reviewThread({ path: "kb/f.md" }),
];

/** The drafts `okf check` reported, one per record. */
const DRAFTS = PATHS.map((path) => ({ ...DRAFT, path }));

/** The changed files, none removed. */
const FILES = { blobs: BLOBS, removed: new Set<string>() };

/** The records the sign-off comment lists as needing a sign-off here. */
function listReady(): string[] {
  return listRecordStates({ drafts: DRAFTS, files: FILES, threads: THREADS })
    .filter(({ state }) => state === "sign-off")
    .map(({ path }) => path);
}

/** The lines of the comment a run posts, read back as a sign-off reads them. */
function readPostedAnchors(): ReturnType<typeof readAnchors> {
  const action = planSignOffComment({
    commitId: HEAD_COMMIT,
    drafts: DRAFTS,
    existing: undefined,
    files: FILES,
    hasCheckbox: false,
    now: NOW,
    pullUrl: PULL_URL,
    signers: ["jj"],
    threads: THREADS,
  });

  return readAnchors({
    author: "github-actions",
    body: action.kind === "create" ? action.body : "",
    createdAt: "2026-12-09T00:00:00Z",
    revisions: [],
  });
}

describe("listRecordStates, against the commands it offers", () => {
  test("needs a sign-off for exactly the records /okf verify all signs", () => {
    // Given - the lines of the comment a run posts
    const anchors = readPostedAnchors();

    // When - planning `all` after every comment
    const signed = planSignOff({
      anchors: anchors.isOk ? anchors.value : new Map(),
      askedAt: ASKED_AT,
      files: BLOBS,
      requested: "all",
      retry: "",
      threads: THREADS,
      unread: new Map(),
    }).sign.map(({ path }) => path);

    // Then - the same records
    expect(listReady()).toStrictEqual(["kb/a.md"]);
    expect(listReady()).toStrictEqual(signed);
  });

  test("offers /okf leave-draft all for exactly the records it leaves", () => {
    // When - planning `all` after every comment
    const left = planLeaveDraft({
      askedAt: ASKED_AT,
      files: BLOBS,
      login: "jj",
      requested: "all",
      retry: "",
      threads: THREADS,
      unread: new Map(),
    }).leave.map(({ path }) => path);

    // Then - the same records
    expect(listReady()).toStrictEqual(left);
  });
});
