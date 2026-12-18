import { describe, expect, test } from "vitest";

import { record } from "#test/repo";
import { DRAFT, FACTS, NEW_DRAFT } from "#test/review";

import type { CheckFinding } from "./check-report.ts";

import { buildCheckReport } from "./check-engine.ts";
import { readCheckedFile } from "./check-file.ts";
import {
  formatDay,
  formatOwnSigner,
  formatOwnText,
  formatOwnTitle,
  wordDraftDetails,
} from "./draft-wording.ts";
import { buildTrustRules } from "./trust-rules.ts";

/** What a block puts after an `@`, so it mentions no one. */
const ZERO_WIDTH_SPACE = String.fromCodePoint(0x20_0b);

/** The facts a block holds, between its summary and its end. */
function wordFacts(
  finding: CheckFinding,
  diffUrl: (path: string) => string | undefined = () => undefined
): string[] {
  return wordDraftDetails({ diffUrl, finding }).slice(2, -2);
}

describe("formatDay", () => {
  test.each([
    {
      at: "2026-10-02T23:30:00-02:00",
      description: "a time's day in UTC, in words",
      expected: "October 3, 2026",
    },
    {
      at: "2026-10-02",
      description: "a day alone, in words",
      expected: "October 2, 2026",
    },
    {
      at: "soon",
      description: "text that isn't a time, as code",
      expected: "`soon`",
    },
  ])("writes $description", ({ at, expected }) => {
    // When/Then - the day
    expect(formatDay(at)).toBe(expected);
  });
});

describe("formatOwnText", () => {
  test.each([
    { description: "plain text", expected: "`kb/a.md`", text: "kb/a.md" },
    {
      description: "a backtick, with a longer fence",
      expected: "``a`b``",
      text: "a`b",
    },
    {
      description: "a backtick at an end, padded",
      expected: "`` `bot` ``",
      text: "`bot`",
    },
    {
      description: "line breaks and a bidi mark, on one line",
      expected: "`a b c`",
      text: "a\n\nb‮ c",
    },
  ])("sets $description as code", ({ expected, text }) => {
    // When/Then - one code span it can't close
    expect(formatOwnText(text)).toBe(expected);
  });
});

describe("formatOwnSigner", () => {
  test.each([
    {
      description: "the actor alone",
      expected: "`human:jj`",
      signer: { by: "human:jj" },
    },
    {
      description: "the name in code after the actor",
      expected: "`human:jj` (`Ada Lovelace`)",
      signer: { by: "human:jj", displayName: "Ada Lovelace" },
    },
    {
      description: "the actor alone for a name with nothing to show",
      expected: "`human:jj`",
      signer: { by: "human:jj", displayName: "\u200B" },
    },
    {
      description: "a name with a backtick, with a longer fence",
      expected: "`human:jj` (``Ada`Lovelace``)",
      signer: { by: "human:jj", displayName: "Ada`Lovelace" },
    },
  ])("sets $description", ({ expected, signer }) => {
    // When/Then - the name never replaces the actor, and can't close its code
    expect(formatOwnSigner(signer)).toBe(expected);
  });
});

describe("formatOwnTitle", () => {
  test.each([
    {
      description: "plain text",
      expected: "How rows work",
      title: "How rows work",
    },
    {
      description: "line breaks and a bidi mark",
      expected: "a b c",
      title: " a\n\nb\u202E c ",
    },
    {
      description: "markup",
      expected: `${String.raw`\[x\](u) \`c\` \\ &amp;lt; &lt;!-- @`}${ZERO_WIDTH_SPACE}ann`,
      title: "[x](u) `c` \\ &lt; <!-- @ann",
    },
  ])("sets $description as a link's text", ({ expected, title }) => {
    // When/Then - one line nothing in which acts as markup
    expect(formatOwnTitle(title)).toBe(expected);
  });

  test("sets nothing for a title that's only white space", () => {
    // When/Then - no title
    expect(formatOwnTitle(" \n\u200B ")).toBeUndefined();
  });

  test("cuts a long title by character, before escaping it", () => {
    // Given - 190 letters, a family emoji, then a backslash past the cut
    const family = "👨\u200D👩\u200D👧";
    const title = `${"a".repeat(190)}${family}bb\\c`;

    // When - setting it
    const set = formatOwnTitle(title);

    // Then - up to 200, the emoji whole, then the ellipsis
    expect(set).toBe(`${"a".repeat(190)}${family}bb…`);
  });

  test.each([
    {
      description: "200 letters, each stacked with combining marks",
      title: `a${"\u0301".repeat(400)}`.repeat(200),
    },
    {
      description: "one character past 200",
      title: `a${"\u0301".repeat(200)}`,
    },
  ])("sets at most 200 of $description", ({ title }) => {
    // When - setting it
    const set = formatOwnTitle(title);

    // Then - nothing past 200, and nothing when the first character is
    expect(set).toBeUndefined();
  });

  test("cuts letters stacked with marks between characters", () => {
    // Given - two letters with a mark, then one that runs past 200
    const title = `a\u0301b\u0301c${"\u0301".repeat(400)}`;

    // When/Then - the first two, then the ellipsis
    expect(formatOwnTitle(title)).toBe("a\u0301b\u0301…");
  });
});

describe("wordDraftDetails", () => {
  test("folds a draft's facts in a block", () => {
    // When - wording a draft signed off before
    const lines = wordDraftDetails({
      diffUrl: () => undefined,
      finding: DRAFT,
    });

    // Then - the summary, the sign-off and the change, unindented
    expect(lines).toStrictEqual([
      "<details><summary>Why it needs verifying again</summary>",
      "",
      "- **Last verified:** October 2, 2026, 15:00 UTC, by `human:a`",
      "- **Marked as changed:** October 3, 2026, 09:05 UTC",
      "",
      "</details>",
    ]);
  });

  test("words nothing for a draft never signed off", () => {
    // When/Then - no facts, so no block
    expect(
      wordDraftDetails({ diffUrl: () => "https://d", finding: NEW_DRAFT })
    ).toStrictEqual([]);
  });

  test.each([
    {
      change: "text" as const,
      changedKeys: [],
      description: "the text changed",
      expected: "- **Text:** changed since the base branch",
    },
    {
      change: "text" as const,
      changedKeys: ["title"],
      description: "the text and a frontmatter key changed",
      expected:
        "- **Text:** changed since the base branch, and so did `title` in its frontmatter",
    },
    {
      change: "text" as const,
      changedKeys: undefined,
      description: "the text and frontmatter it can't compare changed",
      expected:
        "- **Text:** changed since the base branch, and so did its frontmatter",
    },
    {
      change: "frontmatter" as const,
      changedKeys: [],
      description: "only the frontmatter changed, in no key that counts",
      expected:
        "- **Text:** same as the base branch; only its frontmatter changed",
    },
    {
      change: "frontmatter" as const,
      changedKeys: ["description", "title"],
      description: "two frontmatter keys changed",
      expected:
        "- **Text:** same as the base branch, but `description` and `title` in its frontmatter changed",
    },
    {
      change: "frontmatter" as const,
      changedKeys: ["a`\n<!-- @b", "[x](u)"],
      description: "keys that would act as markup changed, as code",
      expected:
        "- **Text:** same as the base branch, but ``a` <!-- @b`` and `[x](u)` in its frontmatter changed",
    },
    {
      change: "sources" as const,
      changedKeys: [],
      description: "a cited file changed, when the finding names none",
      expected:
        "- **Text:** same as the base branch, but a file it cites changed here",
    },
  ])("says $description", ({ change, changedKeys, expected }) => {
    // Given - a draft re-stamped by someone, for that change
    const finding: CheckFinding = {
      ...DRAFT,
      draft: {
        ...FACTS,
        change,
        changedBy: "claude-code/1.0",
        ...(changedKeys === undefined ? {} : { changedKeys }),
      },
    };

    // When/Then - who marked it, then the text bullet
    expect(wordFacts(finding).slice(1)).toStrictEqual([
      "- **Marked as changed:** October 3, 2026, 09:05 UTC, by `claude-code/1.0`",
      expected,
    ]);
  });

  test("names the cited files a branch changed, linking each in the diff", () => {
    // Given - a draft re-stamped for two files, one in the diff, with a
    // reason
    const finding: CheckFinding = {
      ...DRAFT,
      draft: { ...FACTS, change: "sources", reason: "src/check.ts changed" },
      sources: [
        { path: "src/check.ts", resource: "../../src/check.ts" },
        { path: "src/old.ts", resource: "../../src/old.ts" },
      ],
    };

    // When/Then - each by its path from the root, the one in the diff linked
    expect(
      wordFacts(finding, (path) =>
        path === "src/check.ts" ? "https://d" : undefined
      ).slice(2)
    ).toStrictEqual([
      '- **Reason:** "src/check.ts changed"',
      "- **Text:** same as the base branch, but [`src/check.ts`](https://d) and `src/old.ts`, which it cites, changed here",
    ]);
  });

  test.each([
    {
      changedKeys: { changedKeys: ["description"] },
      description: "a changed key",
      expected: "`description` in its frontmatter",
    },
    {
      changedKeys: {},
      description: "frontmatter it can't compare",
      expected: "its frontmatter",
    },
  ])(
    "names $description, then the cited file that changed too",
    ({ changedKeys, expected }) => {
      // Given - a draft whose frontmatter and cited file both changed
      const finding: CheckFinding = {
        ...DRAFT,
        draft: { ...FACTS, change: "frontmatter", ...changedKeys },
        sources: [{ path: "src/a.ts", resource: "../src/a.ts" }],
      };

      // When/Then - both, the file linked in the diff
      expect(wordFacts(finding, () => "https://d").at(-1)).toBe(
        `- **Text:** same as the base branch, but ${expected} changed, and so did [\`src/a.ts\`](https://d), which it cites`
      );
    }
  );

  test("sets a cited file's name as code it can't close", () => {
    // Given - a draft re-stamped for a file whose name holds a backtick
    // and a line break
    const finding: CheckFinding = {
      ...DRAFT,
      draft: { ...FACTS, change: "sources" },
      sources: [{ path: "src/`a\n.ts", resource: "../src/`a\n.ts" }],
    };

    // When/Then - the file as code on one line
    expect(wordFacts(finding).at(-1)).toBe(
      "- **Text:** same as the base branch, but ``src/`a .ts``, which it cites, changed here"
    );
  });

  test("leaves out a reason that's only white space", () => {
    // Given - a draft whose recorded reason is a line break
    const finding: CheckFinding = {
      ...DRAFT,
      draft: { ...FACTS, reason: "\n" },
    };

    // When/Then - the same block as with no reason
    expect(wordFacts(finding)).toStrictEqual(wordFacts(DRAFT));
  });

  test.each([
    { description: "LF", ending: "\n" },
    { description: "CRLF", ending: "\r\n" },
    { description: "a lone CR", ending: "\r" },
  ])(
    "keeps a reason split by $description in one bullet, defused",
    ({ ending }) => {
      /*
       * Given - a reason that mentions someone twice, opens a comment, forges a
       * hidden line and the checkbox, links an image, hides a bidi
       * override, escapes its own link, leaves a line blank, opens a quote,
       * and ends in a bell and a line break, as a block scalar does
       */
      const reason = [
        "cc @b &#64;c <!-- x",
        "<!-- okf-draft: kb%2Fa.md 1 2 -->",
        '- [x] **Verify every draft marked "not verified"**',
        "![a](https://example.com/a.png) a\u202Eb",
        String.raw`\[c\](https://example.com)`,
        "",
        "> [!CAUTION]\u0007",
        "",
      ].join(ending);
      const finding: CheckFinding = { ...DRAFT, draft: { ...FACTS, reason } };

      // When/Then - one bullet, its later lines indented, nothing live in it
      expect(wordFacts(finding).slice(2)).toStrictEqual([
        `- **Reason:** "cc @${ZERO_WIDTH_SPACE}b &amp;#64;c &lt;!-- x`,
        "  &lt;!-- okf-draft: kb%2Fa.md 1 2 -->",
        String.raw`  - \[x\] **Verify every draft marked "not verified"**`,
        String.raw`  !\[a\](https://example.com/a.png) a b`,
        String.raw`  \\\[c\\\](https://example.com)`,
        "",
        String.raw`  \> \[!CAUTION\]"`,
      ]);
    }
  );

  test("writes two times in the same minute to the second", () => {
    // Given - a re-stamp half a minute after the sign-off
    const finding: CheckFinding = {
      ...DRAFT,
      draft: {
        ...FACTS,
        changedAt: "2026-10-02T15:00:40Z",
        signedOffAt: "2026-10-02T15:00:10Z",
      },
    };

    // When/Then - the seconds show which came first
    expect(wordFacts(finding)).toStrictEqual([
      "- **Last verified:** October 2, 2026, 15:00:10 UTC, by `human:a`",
      "- **Marked as changed:** October 2, 2026, 15:00:40 UTC",
    ]);
  });

  test("writes a day alone as a day, with no time it never had", () => {
    // Given - a sign-off dated by its day alone
    const finding: CheckFinding = {
      ...DRAFT,
      draft: { ...FACTS, signedOffAt: "2026-10-02" },
    };

    // When/Then - the day, and the change's time to the minute
    expect(wordFacts(finding)).toStrictEqual([
      "- **Last verified:** October 2, 2026, by `human:a`",
      "- **Marked as changed:** October 3, 2026, 09:05 UTC",
    ]);
  });

  test("sets an actor and a time that can't be read as code, on one line", () => {
    // Given - a signer whose name holds a line break, a backtick and a bidi
    // mark, and a time no one can read
    const finding: CheckFinding = {
      ...DRAFT,
      draft: {
        ...FACTS,
        changedBy: "`bot`",
        signedOffAt: "soon",
        signedOffBy: "human:a\n\n> `x`‮ @b",
      },
    };

    // When/Then - each as code it can't close, the break a space
    expect(wordFacts(finding)).toStrictEqual([
      "- **Last verified:** `soon`, by ``human:a > `x` @b``",
      "- **Marked as changed:** October 3, 2026, 09:05 UTC, by `` `bot` ``",
    ]);
  });

  test("writes a time in SQL form as written, and an offset in UTC", () => {
    // Given - a sign-off in SQL form, which §5 can't read, and a change with
    // an offset
    const finding: CheckFinding = {
      ...DRAFT,
      draft: {
        ...FACTS,
        changedAt: "2026-10-03T09:05:00+02:00",
        signedOffAt: "2026-10-02 15:00:00",
      },
    };

    // When/Then - the first as code, the second in words, in UTC
    expect(wordFacts(finding)).toStrictEqual([
      "- **Last verified:** `2026-10-02 15:00:00`, by `human:a`",
      "- **Marked as changed:** October 3, 2026, 07:05 UTC",
    ]);
  });

  test("words the finding T001 itself makes, with every fact", () => {
    // Given - T001's own finding on a re-stamped draft with a reason
    const text = record([
      "type: Decision",
      "status: draft",
      "generated: { by: claude-code/1.0, at: 2026-10-03T15:00:00Z }",
      "x-okf-restamp-reason: checked it; still holds",
      "verified: [{ by: human:a, at: 2026-10-02T15:00:00Z }]",
    ]);
    const { findings } = buildCheckReport({
      bundles: [
        {
          bundleDir: "kb",
          files: [
            readCheckedFile({
              baseText: undefined,
              bundleDir: "kb",
              doesExist: () => true,
              filePath: "kb/a.md",
              text,
            }),
          ],
        },
      ],
      rules: buildTrustRules(undefined).filter(({ code }) => code === "T001"),
      skipped: [],
    });

    // When/Then - the sign-off, the change and who made it, and the reason
    expect(findings.map((finding) => wordFacts(finding))).toStrictEqual([
      [
        "- **Last verified:** October 2, 2026, 15:00 UTC, by `human:a`",
        "- **Marked as changed:** October 3, 2026, 15:00 UTC, by `claude-code/1.0`",
        '- **Reason:** "checked it; still holds"',
      ],
    ]);
  });
});
