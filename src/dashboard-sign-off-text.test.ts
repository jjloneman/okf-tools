import { describe, expect, test } from "vitest";

import type { StandingSignOff } from "./standing-lines.ts";

import {
  wordFailure,
  wordRefusals,
  wordStandingPull,
} from "./dashboard-sign-off-text.ts";
import { linkFile } from "./dashboard-text.ts";

/** Where the tests' records link. */
const PAGES = { commit: "4c2a", repoUrl: "https://github.com/o/r" };

/** GitHub's cap on a pull request's or a comment's text. */
const GITHUB_TEXT_LIMIT = 65_536;

/** The most sign-offs that wait at once, as `MAX_WAITING` says. */
const MAX_WAITING = 100;

/** A sign-off waiting on the pull request, by a person, of a record. */
function signOff(params: {
  /** Who checked it. @example "jj" */
  login: string;

  /** The record. @example "docs/a.md" */
  path: string;
}): StandingSignOff {
  return { ...params, at: "2026-12-16T20:00:00Z", blob: "3b18", issue: 1 };
}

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
  test("counts the records, and numbers each signer's under their login", () => {
    // Given - three records, checked by two people
    const signOffs = [
      signOff({ login: "jj", path: "docs/a.md" }),
      signOff({ login: "ann", path: "docs/b.md" }),
      signOff({ login: "jj", path: "docs/c.md" }),
    ];

    // When - writing the text
    const text = wordStandingPull({ ...PAGES, signOffs });

    // Then - the count leads, then each signer, sorted, with their records
    expect(text).toContain(
      [
        "Merge this to finish verifying these 3 records, checked on the dashboard.",
        "",
        "Verified by `ann`:",
        "",
        "1. [`docs/b.md`](https://github.com/o/r/blob/4c2a/docs/b.md)",
        "",
        "Verified by `jj`:",
        "",
        "1. [`docs/a.md`](https://github.com/o/r/blob/4c2a/docs/a.md)",
        "2. [`docs/c.md`](https://github.com/o/r/blob/4c2a/docs/c.md)",
        "",
        "- **Don't push to this branch.**",
      ].join("\n")
    );
  });

  test("names one record as this record", () => {
    // When - writing the text for one
    const text = wordStandingPull({
      ...PAGES,
      signOffs: [signOff({ login: "jj", path: "docs/a.md" })],
    });

    // Then - it reads as one
    expect(text).toMatch(/^Merge this to finish verifying this record, /u);
  });

  test("sets a path as code in a link to its page, so it pings no one", () => {
    // Given - a path with a backtick, a mention and parentheses
    const path = "docs/b`@ann (1).md";

    // When - writing the text
    const text = wordStandingPull({
      ...PAGES,
      signOffs: [signOff({ login: "jj", path })],
    });

    // Then - the path is fenced code, linked as the dashboard's rows link
    expect(text).toContain(
      `1. [\`\`${path}\`\`](${linkFile({ ...PAGES, path })})`
    );

    expect(linkFile({ ...PAGES, path })).toBe(
      "https://github.com/o/r/blob/4c2a/docs/b%60%40ann%20%281%29.md"
    );
  });

  test("leaves the links out when they'd take the text past GitHub's cap", () => {
    // Given - the most records that can wait, with long non-ASCII paths
    const paths = Array.from(
      { length: MAX_WAITING },
      (_, index) =>
        `docs/${"記録".repeat(40)}-${String(index).padStart(3, "0")}.md`
    );

    // When - writing the text
    const text = wordStandingPull({
      ...PAGES,
      signOffs: paths.map((path) => signOff({ login: "jj", path })),
    });

    // Then - every record is still numbered, as code, under the cap
    expect(text.length).toBeLessThan(GITHUB_TEXT_LIMIT);
    expect(text).not.toContain("](");
    expect(text).toContain(`100. \`${paths.at(-1) ?? ""}\``);
  });
});

describe("wordRefusals", () => {
  test("numbers and links what wasn't verified and what was taken off", () => {
    // When - wording one person's comment
    const text = wordRefusals({
      ...PAGES,
      dropped: [{ path: "docs/c.md", reason: "changed on main" }],
      files: new Set(["docs/a.md", "docs/b.md", "docs/c.md"]),
      login: "jj",
      refused: [
        { path: "docs/a.md", reason: "isn't listed as ready" },
        { path: "docs/b.md", reason: "changed after the dashboard listed it" },
      ],
    });

    // Then - each list is numbered from 1, each path linked
    expect(text).toBe(
      [
        "**OKF verify for `jj`**",
        "",
        "Not verified:",
        "",
        "1. [`docs/a.md`](https://github.com/o/r/blob/4c2a/docs/a.md) isn't listed as ready.",
        "2. [`docs/b.md`](https://github.com/o/r/blob/4c2a/docs/b.md) changed after the dashboard listed it.",
        "",
        "Taken off the pull request, so check the box again if it's still listed:",
        "",
        "1. [`docs/c.md`](https://github.com/o/r/blob/4c2a/docs/c.md) changed on main.",
      ].join("\n")
    );
  });

  test("leaves out a list with nothing in it", () => {
    // When - wording a comment with only a record taken off
    const text = wordRefusals({
      ...PAGES,
      dropped: [{ path: "docs/c.md", reason: "changed on main" }],
      files: new Set(["docs/c.md"]),
      login: "jj",
      refused: [],
    });

    // Then - there's no list of records not verified
    expect(text).not.toContain("Not verified:");
    expect(text).toContain("1. [`docs/c.md`]");
  });

  test("names a record that's no file at the commit without a link", () => {
    // When - wording a comment for a record deleted since
    const text = wordRefusals({
      ...PAGES,
      dropped: [{ path: "docs/c.md", reason: "changed on main" }],
      files: new Set(),
      login: "jj",
      refused: [],
    });

    // Then - it's code alone
    expect(text).toContain("1. `docs/c.md` changed on main.");
  });
});
