import fc from "fast-check";
import { describe, expect, test } from "vitest";

import { failed, fakeGh, ok, PULL_URL } from "#test/gh";
import { HEAD } from "#test/sign-off-lines";

import type { PullTarget } from "./leave-draft-pull.ts";
import type { DraftLine } from "./sign-off-lines.ts";

import {
  checkRequested,
  type DraftChoices,
  listDraftChoices,
  postComment,
  wordLeaveDraft,
} from "./leave-draft-post.ts";
import { GITHUB_COMMENT_LIMIT } from "./sign-off-comment-text.ts";
import { readCommentCommand } from "./sign-off-request.ts";

/** The fabricated pull request. */
const TARGET: PullTarget = {
  head: HEAD,
  host: "github.com",
  number: 147,
  owner: "acme",
  repo: "kb",
  url: PULL_URL,
};

/** Choices with the lists given and nothing unlisted. */
function choicesOf(fields: Partial<DraftChoices>): DraftChoices {
  return { alreadyLeft: [], blocked: [], open: [], unlisted: 0, ...fields };
}

/** A draft line for a path, with the other fields given. */
function lineOf(
  fields: Partial<DraftLine> & Pick<DraftLine, "path">
): [string, DraftLine] {
  return [fields.path, { blob: "aaaa", commit: HEAD, ...fields }];
}

describe("listDraftChoices", () => {
  test("sorts drafts into open, left and blocked, and skips renewals", () => {
    // Given - one line of each kind, out of order
    const lines = new Map<string, DraftLine>([
      lineOf({ isBlocked: true, path: "kb/c.md" }),
      lineOf({ isRenewal: true, path: "kb/d.md" }),
      lineOf({ left: { commentId: 5, login: "jj" }, path: "kb/b.md" }),
      lineOf({ path: "kb/a.md" }),
      lineOf({ path: "kb/z.md" }),
    ]);

    // When - they're sorted
    const choices = listDraftChoices({ head: HEAD, lines, unreachable: 2 });

    // Then - each is in its list, by path, and the renewal is in none
    expect(choices).toStrictEqual({
      alreadyLeft: ["kb/b.md"],
      blocked: ["kb/c.md"],
      open: ["kb/a.md", "kb/z.md"],
      unlisted: 2,
    });
  });

  test("reads an unknown unreachable count as none", () => {
    // Given - an older comment's lines, with no count
    const lines = new Map<string, DraftLine>();

    // When - they're sorted
    const choices = listDraftChoices({
      head: HEAD,
      lines,
      unreachable: undefined,
    });

    // Then - nothing is counted as unlisted
    expect(choices.unlisted).toBe(0);
  });
});

describe("checkRequested", () => {
  test.each([
    {
      choices: choicesOf({ open: ["kb/a.md"] }),
      description: "all, with an open draft",
      expected: { isOk: true, value: "all" },
      requested: "all" as const,
    },
    {
      choices: choicesOf({ alreadyLeft: ["kb/b.md"], open: ["kb/a.md"] }),
      description: "named drafts, open and left, sorted",
      expected: { isOk: true, value: ["kb/a.md", "kb/b.md"] },
      requested: ["kb/b.md", "kb/a.md"],
    },
    {
      choices: choicesOf({ blocked: ["kb/c.md"], open: ["kb/a.md"] }),
      description: "a blocked draft",
      expected: {
        isOk: false,
        reason:
          "kb/c.md can't merge as a draft, since this repo blocks drafts with `drafts: block` in its okf config; verify it instead.",
      },
      requested: ["kb/c.md"],
    },
    {
      choices: choicesOf({ open: ["kb/a.md", "kb/b.md"] }),
      description: "a path the comment doesn't list",
      expected: {
        isOk: false,
        reason:
          "kb/x.md isn't a draft the sign-off comment lists; name records by their path from the repo root, as `okf leave-draft` without --yes lists them.",
      },
      requested: ["kb/x.md"],
    },
  ])("$description", ({ choices, expected, requested }) => {
    // Given - the comment's drafts and what was asked

    // When - the request is checked
    const checked = checkRequested({ choices, requested });

    // Then - it holds, or says why not
    expect(checked).toStrictEqual(expected);
  });
});

describe("wordLeaveDraft", () => {
  test.each([
    {
      description: "all",
      expected: "/okf leave-draft all",
      requested: "all" as const,
    },
    {
      description: "paths, each set as code",
      expected: "/okf leave-draft `kb/a.md`, `kb/@me #1.md`",
      requested: ["kb/a.md", "kb/@me #1.md"],
    },
  ])("words $description", ({ expected, requested }) => {
    // Given - what to ask

    // When - it's worded
    const body = wordLeaveDraft(requested);

    // Then - it's the command alone on one line
    expect(body).toStrictEqual({ isOk: true, value: expected });
  });

  test.each([
    { description: "a comma", path: "kb/a,b.md" },
    { description: "a backtick at its end", path: "kb/a.md`" },
    { description: "a line break", path: "kb/a\nb.md" },
    { description: "a leading space", path: " kb/a.md" },
    { description: "a leading ./", path: "./kb/a.md" },
    { description: "the word all", path: "All" },
  ])("refuses a path with $description", ({ path }) => {
    // Given - a path a comment can't name as it is

    // When - it's worded
    const body = wordLeaveDraft([path]);

    // Then - it's refused, so nothing other than it is left
    expect(body).toStrictEqual({
      isOk: false,
      reason:
        "A comment can't name a record's path as it is, such as one holding a comma; leave it with all, or on GitHub.",
    });
  });

  test("refuses a comment GitHub wouldn't take", () => {
    // Given - more paths than a comment holds
    const paths = Array.from(
      { length: GITHUB_COMMENT_LIMIT / 20 },
      (_, index) => `kb/${String(index).padStart(12, "0")}.md`
    );

    // When - they're worded
    const body = wordLeaveDraft(paths);

    // Then - it says to name fewer
    expect(body).toStrictEqual({
      isOk: false,
      reason: `The comment would be longer than the ${GITHUB_COMMENT_LIMIT} characters GitHub takes; name fewer records, or pass all.`,
    });
  });

  test("any path it words reads back as itself", () => {
    // Given - generated paths, with spaces, symbols and accents
    const paths = fc.uniqueArray(
      fc.string({ minLength: 1, unit: "grapheme" }),
      { maxLength: 4, minLength: 1 }
    );

    fc.assert(
      fc.property(paths, (requested) => {
        // When - they're worded
        const body = wordLeaveDraft(requested);

        // Then - a comment's run reads the same paths, or it was refused
        if (!body.isOk) {
          return;
        }

        expect(readCommentCommand(body.value)).toStrictEqual({
          command: "leave-draft",
          requested: { isOk: true, value: requested },
        });
      }),
      { numRuns: 200, seed: 510 }
    );
  });
});

describe("postComment", () => {
  test("posts the comment as JSON and reads its URL", async () => {
    // Given - a gh that posts
    const url = `${PULL_URL}#issuecomment-9`;
    const { calls, gh } = fakeGh({ post: ok(`${url}\n`) });

    // When - the comment is posted
    const posted = await postComment({
      body: "/okf leave-draft all",
      gh,
      target: TARGET,
    });

    // Then - it went to the pull request's host and repo, with the body
    expect(posted).toStrictEqual({ isOk: true, value: url });

    expect(calls).toStrictEqual([
      {
        args: [
          "api",
          "--hostname",
          "github.com",
          "--method",
          "POST",
          "repos/acme/kb/issues/147/comments",
          "--input",
          "-",
          "--jq",
          ".html_url",
        ],
        input: '{"body":"/okf leave-draft all"}',
      },
    ]);
  });

  test("falls back to the pull request's URL when gh prints none", async () => {
    // Given - a gh that posts and prints nothing
    const { gh } = fakeGh({ post: ok("") });

    // When - the comment is posted
    const posted = await postComment({ body: "x", gh, target: TARGET });

    // Then - the pull request's URL stands in
    expect(posted).toStrictEqual({ isOk: true, value: PULL_URL });
  });

  test("says a failed post may have landed", async () => {
    // Given - a gh that fails
    const { gh } = fakeGh({ post: failed("HTTP 502") });

    // When - the comment is posted
    const posted = await postComment({ body: "x", gh, target: TARGET });

    // Then - it says to look before trying again
    expect(posted).toStrictEqual({
      isOk: false,
      reason: `Couldn't post the comment: HTTP 502. It may have been posted anyway; look at ${PULL_URL} before running this again.`,
    });
  });
});
