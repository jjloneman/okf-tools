import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";

import type { RecordState } from "./sign-off-states.ts";

import {
  linkDiff,
  readWaitingRowStart,
  wordRow,
  wordRowEnd,
} from "./sign-off-comment-rows.ts";

/** The fabricated pull request's page. */
const PULL_URL = "https://github.com/acme/kb/pull/5";

/** kb/a.md and kb/b.md, both in the diff. */
const FILES = new Map([
  ["kb/a.md", "aaaa"],
  ["kb/b.md", "bbbb"],
]);

/** Where kb/b.md is in the diff. */
const B_URL = `${PULL_URL}/files#diff-${createHash("sha256").update("kb/b.md").digest("hex")}`;

/** A draft new in the pull request, waiting to be verified. */
function waiting(path: string): RecordState {
  return { blob: "aaaa", isNew: true, path, state: "sign-off" };
}

describe("linkDiff", () => {
  test("links nothing for a file the diff doesn't hold", () => {
    // When/Then - no link
    expect(
      linkDiff({ files: new Map(), path: "kb/a.md", pullUrl: PULL_URL })
    ).toBeUndefined();
  });
});

describe("wordRow", () => {
  test("starts a waiting row as a leave-draft run finds it, whatever why", () => {
    // Given - kb/a.md's row, new, outside the diff
    const row = wordRow({
      files: new Map(),
      pullUrl: PULL_URL,
      record: waiting("kb/a.md"),
    });

    // When - finding where it starts
    const start = readWaitingRowStart({
      files: new Map(),
      path: "kb/a.md",
      pullUrl: PULL_URL,
      text: row,
    });

    // Then - the path as code, unlinked, then why it waits
    expect(start).toBe("- `kb/a.md` · ");
    expect(row).toBe(`${String(start)}not verified: new in this pull request`);
  });

  test("links the title into the diff, then names the path", () => {
    // When - kb/b.md's row, titled
    const row = wordRow({
      files: FILES,
      pullUrl: PULL_URL,
      record: waiting("kb/b.md"),
      title: "How rows\nare  worded",
    });

    // Then - the title on one line, linked, then the path as code
    expect(row).toBe(
      `- [How rows are worded](${B_URL}) · \`kb/b.md\` · not verified: new in this pull request`
    );
  });

  test.each([
    {
      description: "outside the diff",
      expected: "- `kb/c.md` · not verified: new in this pull request",
      path: "kb/c.md",
      title: "A title",
    },
    {
      description: "with a blank title",
      expected: `- [\`kb/b.md\`](${B_URL}) · not verified: new in this pull request`,
      path: "kb/b.md",
      title: " \t ",
    },
  ])("starts with the path alone $description", ({ expected, path, title }) => {
    // When/Then - no title on the row
    expect(
      wordRow({ files: FILES, pullUrl: PULL_URL, record: waiting(path), title })
    ).toBe(expected);
  });
});

describe("readWaitingRowStart", () => {
  test("finds a titled row's start, its escaped title included", () => {
    // Given - kb/b.md's row, its title full of markup
    const row = wordRow({
      files: FILES,
      pullUrl: PULL_URL,
      record: waiting("kb/b.md"),
      title: "a [b] `c` \\ d",
    });

    // When - finding where it starts
    const start = readWaitingRowStart({
      files: FILES,
      path: "kb/b.md",
      pullUrl: PULL_URL,
      text: row,
    });

    // Then - up to why it waits, the title escaped
    expect(start).toBe(
      `${String.raw`- [a \[b\] \`c\` \\ d]`}(${B_URL}) · \`kb/b.md\` · `
    );

    expect(row).toBe(`${String(start)}not verified: new in this pull request`);
  });

  test.each([
    {
      description: "another record's row whose title names this one's",
      text: wordRow({
        files: FILES,
        pullUrl: PULL_URL,
        record: waiting("kb/a.md"),
        title: `x](${B_URL}) · \`kb/b.md\` · not verified: `,
      }),
    },
    {
      description: "another record's row whose verifier names this one's",
      text: wordRow({
        draft: {
          changedAt: "2026-10-03T09:00:00Z",
          signedOffAt: "2026-10-02T15:00:00Z",
          signedOffBy: `](${B_URL}) · \`kb/b.md\` · not verified: `,
        },
        files: FILES,
        pullUrl: PULL_URL,
        record: {
          blob: "aaaa",
          isNew: false,
          path: "kb/a.md",
          state: "sign-off",
        },
        title: "A",
      }),
    },
    {
      description: "this record's row once it was left",
      text: wordRow({
        files: FILES,
        pullUrl: PULL_URL,
        record: {
          left: { commentId: 9, login: "ann" },
          path: "kb/b.md",
          state: "draft",
        },
        title: "B",
      }),
    },
    { description: "a line that isn't a row", text: "Draft records." },
  ])("finds nothing in $description", ({ text }) => {
    // When/Then - not kb/b.md's waiting row
    expect(
      readWaitingRowStart({
        files: FILES,
        path: "kb/b.md",
        pullUrl: PULL_URL,
        text,
      })
    ).toBeUndefined();
  });

  test("finds no titled row for a record outside the diff", () => {
    // When/Then - a titled row can't be outside the diff
    expect(
      readWaitingRowStart({
        files: new Map(),
        path: "kb/b.md",
        pullUrl: PULL_URL,
        text: `- [B](${B_URL}) · \`kb/b.md\` · not verified: new in this pull request`,
      })
    ).toBeUndefined();
  });
});

describe("wordRowEnd, for a cited file's change", () => {
  test.each<{
    /** What the row says. @example "a renewal" */
    description: string;

    /** The row's end. @example "verify again: …" */
    expected: string;

    /** The record's state. @example `{ state: "renew", … }` */
    record: RecordState;
  }>([
    {
      description: "a renewal, linking a cited file the diff holds",
      expected: `verify again: \`human:a\` verified it on October 2, 2026, then [\`kb/b.md\`](${B_URL}) and \`src/a.ts\` changed.`,
      record: {
        blob: "aaaa",
        cited: ["kb/b.md", "src/a.ts"],
        path: "kb/a.md",
        signedOffAt: "2026-10-02T15:00:00Z",
        signedOffBy: "human:a",
        state: "renew",
      },
    },
    {
      description: "a renewal, naming the signer's display name after them",
      expected:
        "verify again: `human:a` (`Ada Lovelace`) verified it on October 2, 2026, then a file it cites changed.",
      record: {
        blob: "aaaa",
        cited: [],
        path: "kb/a.md",
        signedOffAt: "2026-10-02T15:00:00Z",
        signedOffBy: "human:a",
        signedOffByDisplayName: "Ada Lovelace",
        state: "renew",
      },
    },
    {
      description: "a renewal whose findings named no cited file",
      expected:
        "verify again: `human:a` verified it on October 2, 2026, then a file it cites changed.",
      record: {
        blob: "aaaa",
        cited: [],
        path: "kb/a.md",
        signedOffAt: "2026-10-02T15:00:00Z",
        signedOffBy: "human:a",
        state: "renew",
      },
    },
    {
      description: "a renewal done",
      expected: "✅ no longer needs verifying again.",
      record: { path: "kb/a.md", state: "renewed" },
    },
    {
      description: "a record behind the base branch",
      expected:
        "`src/a.ts` changed on the base branch since it was verified, so merge the base branch in to verify it again here.",
      record: { cited: ["src/a.ts"], path: "kb/a.md", state: "behind" },
    },
    {
      description: "a draft whose cited files changed, counting past three",
      expected:
        "not verified: new in this pull request; `src/a.ts`, `src/b.ts`, `src/c.ts`, and 1 more file, which it cites, changed since it was written",
      record: {
        blob: "aaaa",
        cited: ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts"],
        isNew: true,
        path: "kb/a.md",
        state: "sign-off",
      },
    },
    {
      description: "a draft whose cited files changed, counting files",
      expected:
        "not verified: new in this pull request; `src/a.ts`, `src/b.ts`, `src/c.ts`, and 2 more files, which it cites, changed since it was written",
      record: {
        blob: "aaaa",
        cited: ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts", "src/e.ts"],
        isNew: true,
        path: "kb/a.md",
        state: "sign-off",
      },
    },
    {
      description: "a draft with an empty list of cited files",
      expected: "not verified: new in this pull request",
      record: {
        blob: "aaaa",
        cited: [],
        isNew: true,
        path: "kb/a.md",
        state: "sign-off",
      },
    },
  ])("words $description", ({ expected, record }) => {
    // When/Then - the row's end
    expect(wordRowEnd({ files: FILES, pullUrl: PULL_URL, record })).toBe(
      expected
    );
  });

  test("links no cited file when given no files", () => {
    // When/Then - the path as code alone
    expect(
      wordRowEnd({
        pullUrl: PULL_URL,
        record: { cited: ["kb/b.md"], path: "kb/a.md", state: "behind" },
      })
    ).toContain("`kb/b.md` changed on the base branch");
  });
});
