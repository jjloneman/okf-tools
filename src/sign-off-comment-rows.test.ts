import { describe, expect, test } from "vitest";

import {
  linkDiff,
  wordRow,
  wordWaitingRowStart,
} from "./sign-off-comment-rows.ts";

/** The fabricated pull request's page. */
const PULL_URL = "https://github.com/acme/kb/pull/5";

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
    // Given - how a waiting row for kb/a.md starts, outside the diff
    const start = wordWaitingRowStart({
      files: new Map(),
      path: "kb/a.md",
      pullUrl: PULL_URL,
    });

    // When - its row, for a new draft
    const row = wordRow({
      files: new Map(),
      pullUrl: PULL_URL,
      record: {
        blob: "aaaa",
        isNew: true,
        path: "kb/a.md",
        state: "sign-off",
      },
    });

    // Then - the path as code, unlinked, then why it waits
    expect(start).toBe("- `kb/a.md` · not verified: ");
    expect(row).toBe(`${start}new in this pull request`);
  });
});
