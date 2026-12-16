import { describe, expect, test } from "vitest";

import { wordFailure, wordStandingPull } from "./dashboard-sign-off-text.ts";

describe("wordFailure", () => {
  test.each([{ reason: "GitHub answered 502" }, { reason: "No bundles." }])(
    "ends $reason with one full stop",
    ({ reason }) => {
      // When - wording the comment
      const [line] = wordFailure(reason).split("\n");

      // Then - the reason ends the line as a sentence
      expect(line?.endsWith(`${reason.replace(/\.$/u, "")}.`)).toBe(true);
    }
  );
});

describe("wordStandingPull", () => {
  test("names who verified each record as code, so it pings no one", () => {
    // Given - two records, one path with a backtick
    const signOff = {
      at: "2026-12-16T20:00:00Z",
      blob: "3b18",
      issue: 1,
      login: "jj",
    };

    // When - writing the text
    const text = wordStandingPull([
      { ...signOff, path: "docs/a.md" },
      { ...signOff, path: "docs/b`@ann.md" },
    ]);

    // Then - each on its own line, as code
    expect(text).toContain("finish verifying these records");
    expect(text).toContain("- `docs/a.md`, verified by `jj`");
    expect(text).toContain("- ``docs/b`@ann.md``, verified by `jj`");
  });
});
