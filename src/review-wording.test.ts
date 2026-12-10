import { describe, expect, test } from "vitest";

import { record } from "#test/repo";
import { BLOB, COMMANDS, DRAFT, FACTS, HEAD_COMMIT } from "#test/review";

import {
  buildCheckReport,
  type CheckFinding,
  readCheckedFile,
} from "./check-engine.ts";
import { isBlockedComment, wordComment } from "./review-wording.ts";
import { readReplyCommand } from "./sign-off-request.ts";
import { buildTrustRules } from "./trust-rules.ts";

/** The sign-off step a comment gives with the `/okf verify` line. */
const COMMAND_STEP =
  "post the line below as a new comment on the pull request's conversation, not as a reply here, with nothing before it; or run `okf verify` and push. The next CI run resolves this thread.";

/** The heading of a comment on a draft signed off before, in its alert. */
const HEADING =
  "> **Draft record: needs a new sign-off** · [`T001`](https://github.com/jjloneman/okf-tools#-trust-rules)";

/** Why an outdated sign-off makes a record a draft, as a comment says it. */
const OUTDATED =
  "That sign-off no longer covers the record ([§5.3](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md)), so its status is back to **draft**.";

/** The two steps that end a comment on a draft signed off before. */
const STEPS = [
  "**What to do next** (pick one):",
  "",
  "- **To sign off again,** run `okf verify` and push. The next CI run resolves this thread.",
  "- **To leave the record as a draft,** reply with the line below, adding why if it helps, then resolve this thread. It stays resolved until the record changes again.",
  "",
  "  ```text",
  "  📝 Leaving this record as a draft on purpose.",
  "  ```",
];

/** What a comment puts after an `@`, so it mentions no one. */
const ZERO_WIDTH_SPACE = String.fromCodePoint(0x20_0b);

describe("wordComment", () => {
  test("lays a draft out in an alert, then its facts and its two steps", () => {
    // When - wording a draft signed off before, with no base copy
    const body = wordComment({
      blob: BLOB,
      commit: HEAD_COMMIT,
      finding: DRAFT,
    });

    // Then - the heading and why in a note, the rest outside it
    expect(body.split("\n")).toStrictEqual([
      "> [!NOTE]",
      HEADING,
      ">",
      `> This record was marked as changed after its last sign-off. ${OUTDATED}`,
      "",
      "- **Last sign-off:** October 2, 2026, 15:00 UTC, by `human:a`",
      "- **Marked as changed:** October 3, 2026, 09:05 UTC",
      "",
      ...STEPS,
      "",
      `<!-- okf-commit: ${HEAD_COMMIT} -->`,
      "<!-- okf-check: kb%2Fa.md T001 aaaa1111 -->",
    ]);
  });

  test.each([
    { alert: "> [!WARNING]", severity: "warning" as const },
    { alert: "> [!CAUTION]", severity: "error" as const },
  ])("picks $alert for a $severity", ({ alert, severity }) => {
    // When/Then - the alert by severity
    expect(
      wordComment({
        blob: BLOB,
        commit: HEAD_COMMIT,
        finding: { ...DRAFT, severity },
      }).split("\n")[0]
    ).toBe(alert);
  });

  test("words a draft with no facts as a draft, whatever its sign-offs", () => {
    // Given - a draft's finding without `draft`, under a spec rule's code
    const finding: CheckFinding = {
      code: "W101",
      line: DRAFT.line,
      message: DRAFT.message,
      path: DRAFT.path,
      rule: DRAFT.rule,
      severity: DRAFT.severity,
    };

    // When - wording it
    const body = wordComment({ blob: BLOB, commit: HEAD_COMMIT, finding });

    // Then - no facts, and no claim about a sign-off it may still hold
    expect(body.split("\n")).toStrictEqual([
      "> [!NOTE]",
      "> **Draft record: needs a sign-off** · [`W101`](https://github.com/jjloneman/okf-tools#-rules)",
      ">",
      "> This record's status is **draft**, so the record doesn't count as signed off.",
      "",
      "**What to do next** (pick one):",
      "",
      "- **To sign the record off,** run `okf verify` and push. The next CI run resolves this thread.",
      ...STEPS.slice(3),
      "",
      `<!-- okf-commit: ${HEAD_COMMIT} -->`,
      "<!-- okf-check: kb%2Fa.md W101 aaaa1111 -->",
    ]);
  });

  test("says the text changed, without saying when it was edited", () => {
    // Given - a draft whose text differs from the base branch's, which a
    // sign-off on the branch may have covered before a later re-stamp
    const finding: CheckFinding = {
      ...DRAFT,
      draft: { ...FACTS, change: "text", changedBy: "claude-code/1.0" },
    };

    // When - wording it
    const body = wordComment({ blob: BLOB, commit: HEAD_COMMIT, finding });

    // Then - marked as changed, by whom, and the text as changed
    expect(body.split("\n").slice(3, 9)).toStrictEqual([
      `> This record was marked as changed after its last sign-off. ${OUTDATED}`,
      "",
      "- **Last sign-off:** October 2, 2026, 15:00 UTC, by `human:a`",
      "- **Marked as changed:** October 3, 2026, 09:05 UTC, by `claude-code/1.0`",
      "- **Record text:** changed since the base branch",
      "",
    ]);
  });

  test("gives a blocked draft the sign-off step alone", () => {
    // Given - a draft at error, as okf.drafts block makes it, citing a file
    const finding: CheckFinding = {
      ...DRAFT,
      draft: { ...FACTS, change: "sources" },
      severity: "error",
      sources: [{ path: "src/a.ts", resource: "../src/a.ts" }],
    };

    // When - wording it
    const body = wordComment({ blob: BLOB, commit: HEAD_COMMIT, finding });

    // Then - one step, and why there's no other
    expect(body.split("\n").slice(8)).toStrictEqual([
      "",
      "**What to do next:** check the record against `src/a.ts`, then run `okf verify` and push. The next CI run resolves this thread. This repo blocks drafts with `okf.drafts: block`, so the record can't merge as a draft.",
      "",
      `<!-- okf-commit: ${HEAD_COMMIT} -->`,
      "<!-- okf-check: kb%2Fa.md T001 aaaa1111 -->",
    ]);
  });

  test("leaves out a reason that's only white space", () => {
    // Given - a draft whose recorded reason is a line break
    const finding: CheckFinding = {
      ...DRAFT,
      draft: { ...FACTS, reason: "\n" },
    };

    // When/Then - the same comment as with no reason
    expect(wordComment({ blob: BLOB, commit: HEAD_COMMIT, finding })).toBe(
      wordComment({ blob: BLOB, commit: HEAD_COMMIT, finding: DRAFT })
    );
  });

  test("tells a warning's reader that --strict still fails", () => {
    // Given - a draft at warning, as okf.drafts warn makes it
    const finding: CheckFinding = { ...DRAFT, severity: "warning" };

    // When/Then - the second step says resolving may not be enough
    expect(
      wordComment({ blob: BLOB, commit: HEAD_COMMIT, finding }).split("\n")[11]
    ).toBe(
      `${STEPS[3] ?? ""} A check run with \`--strict\` still fails until the record is signed off.`
    );
  });

  test("says a cited file changed when the finding names none", () => {
    // Given - a draft re-stamped for a cited file its finding doesn't list
    const finding: CheckFinding = {
      ...DRAFT,
      draft: { ...FACTS, change: "sources" },
    };

    // When/Then - the text bullet still says what changed
    expect(
      wordComment({ blob: BLOB, commit: HEAD_COMMIT, finding }).split("\n")[7]
    ).toBe(
      "- **Record text:** unchanged since the base branch; a file the record cites changed on this branch"
    );
  });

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
    expect(
      wordComment({ blob: BLOB, commit: HEAD_COMMIT, finding })
        .split("\n")
        .slice(5, 7)
    ).toStrictEqual([
      "- **Last sign-off:** October 2, 2026, 15:00:10 UTC, by `human:a`",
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
    expect(
      wordComment({ blob: BLOB, commit: HEAD_COMMIT, finding })
        .split("\n")
        .slice(5, 7)
    ).toStrictEqual([
      "- **Last sign-off:** October 2, 2026, by `human:a`",
      "- **Marked as changed:** October 3, 2026, 09:05 UTC",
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

    // When - wording it
    const body = wordComment({
      blob: BLOB,
      commit: HEAD_COMMIT,
      diffUrl: (path) => (path === "src/check.ts" ? "https://d" : undefined),
      finding,
    });

    // Then - each by its path from the root, in the facts and the step
    expect(body.split("\n").slice(5, 12)).toStrictEqual([
      "- **Last sign-off:** October 2, 2026, 15:00 UTC, by `human:a`",
      "- **Marked as changed:** October 3, 2026, 09:05 UTC",
      '- **Recorded reason:** "src/check.ts changed"',
      "- **Record text:** unchanged since the base branch; [`src/check.ts`](https://d) and `src/old.ts`, which the record cites, changed on this branch",
      "",
      "**What to do next** (pick one):",
      "",
    ]);

    expect(body.split("\n")[12]).toBe(
      "- **To sign off again,** check the record against [`src/check.ts`](https://d) and `src/old.ts`, then run `okf verify` and push. The next CI run resolves this thread."
    );
  });

  test("links no cited file when it isn't told where the diff is", () => {
    // Given - a draft re-stamped for a file whose name holds a backtick
    // and a line break
    const finding: CheckFinding = {
      ...DRAFT,
      draft: { ...FACTS, change: "sources" },
      sources: [{ path: "src/`a\n.ts", resource: "../src/`a\n.ts" }],
    };

    // When/Then - the file as code it can't close, with no link
    expect(
      wordComment({ blob: BLOB, commit: HEAD_COMMIT, finding }).split("\n")[7]
    ).toBe(
      "- **Record text:** unchanged since the base branch; ``src/`a .ts``, which the record cites, changed on this branch"
    );
  });

  test("says only the frontmatter changed when no cited file did", () => {
    // Given - a draft whose frontmatter alone differs from the base
    const finding: CheckFinding = {
      ...DRAFT,
      draft: { ...FACTS, change: "frontmatter" },
    };

    // When/Then - the text bullet names the frontmatter
    expect(
      wordComment({ blob: BLOB, commit: HEAD_COMMIT, finding }).split("\n")[7]
    ).toBe(
      "- **Record text:** unchanged since the base branch; only its frontmatter changed"
    );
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

    // When - wording it
    const facts = findings.map((finding) =>
      wordComment({ blob: BLOB, commit: HEAD_COMMIT, finding })
        .split("\n")
        .slice(5, 9)
    );

    // Then - the sign-off, the change and who made it, and the reason whole
    expect(facts).toStrictEqual([
      [
        "- **Last sign-off:** October 2, 2026, 15:00 UTC, by `human:a`",
        "- **Marked as changed:** October 3, 2026, 15:00 UTC, by `claude-code/1.0`",
        '- **Recorded reason:** "checked it; still holds"',
        "",
      ],
    ]);
  });

  test.each([
    { description: "LF", ending: "\n" },
    { description: "CRLF", ending: "\r\n" },
    { description: "a lone CR", ending: "\r" },
  ])(
    "keeps a reason split by $description in one bullet, defused",
    ({ ending }) => {
      /*
       * Given - a reason that mentions someone, opens a comment, leaves a
       * line blank, opens a quote, and ends in a line break, as a block
       * scalar does
       */
      const reason = ["cc @b <!-- x", "", "> [!CAUTION]", ""].join(ending);
      const finding: CheckFinding = { ...DRAFT, draft: { ...FACTS, reason } };

      // When - wording it
      const body = wordComment({ blob: BLOB, commit: HEAD_COMMIT, finding });

      // Then - one bullet, its later lines indented, nothing live in it
      expect(body.split("\n").slice(7, 11)).toStrictEqual([
        `- **Recorded reason:** "cc @${ZERO_WIDTH_SPACE}b &lt;!-- x`,
        "",
        String.raw`  \> [!CAUTION]"`,
        "",
      ]);
    }
  );

  test("sets an actor and a time that can't be read as code, on one line", () => {
    // Given - a signer whose name holds a line break, a backtick and a bidi
    // mark, and a time no one can read
    const finding: CheckFinding = {
      ...DRAFT,
      draft: {
        ...FACTS,
        changedBy: "`bot`",
        signedOffAt: "soon",
        signedOffBy: "human:a\n\n> `x`\u202E @b",
      },
    };

    // When/Then - each as code it can't close, the break a space
    expect(
      wordComment({ blob: BLOB, commit: HEAD_COMMIT, finding })
        .split("\n")
        .slice(5, 7)
    ).toStrictEqual([
      "- **Last sign-off:** `soon`, by ``human:a > `x` @b``",
      "- **Marked as changed:** October 3, 2026, 09:05 UTC, by `` `bot` ``",
    ]);
  });

  test("reads a time in SQL form, and writes it in UTC", () => {
    // Given - a sign-off in SQL form, and a change with an offset
    const finding: CheckFinding = {
      ...DRAFT,
      draft: {
        ...FACTS,
        changedAt: "2026-10-03T09:05:00+02:00",
        signedOffAt: "2026-10-02 15:00:00",
      },
    };

    // When/Then - both in words, in UTC
    expect(
      wordComment({ blob: BLOB, commit: HEAD_COMMIT, finding })
        .split("\n")
        .slice(5, 7)
    ).toStrictEqual([
      "- **Last sign-off:** October 2, 2026, 15:00 UTC, by `human:a`",
      "- **Marked as changed:** October 3, 2026, 07:05 UTC",
    ]);
  });
});

describe("wordComment, with comment lines", () => {
  test("gives the /okf verify line in a code block under the sign-off step", () => {
    // When - wording a draft with the lines
    const lines = wordComment({
      blob: BLOB,
      commands: COMMANDS,
      commit: HEAD_COMMIT,
      finding: DRAFT,
    }).split("\n");
    const step = lines.indexOf(`- **To sign off again,** ${COMMAND_STEP}`);

    // Then - the block, indented into the step's bullet, before the draft step
    expect(step).toBeGreaterThan(0);

    expect(lines.slice(step + 1, step + 6)).toStrictEqual([
      "",
      "  ```text",
      `  ${COMMANDS.verify}`,
      "  ```",
      expect.stringMatching(/^- \*\*To leave the record as a draft,\*\* /u),
    ]);
  });

  test("gives the /okf leave-draft line under the draft step, with the hand route", () => {
    // When - wording a draft at warning with the lines
    const lines = wordComment({
      blob: BLOB,
      commands: COMMANDS,
      commit: HEAD_COMMIT,
      finding: { ...DRAFT, severity: "warning" },
    }).split("\n");
    const step = lines.findIndex((line) =>
      line.startsWith("- **To leave the record as a draft,** ")
    );

    // Then - where to post it and the hand route, then the block
    expect(lines[step]).toBe(
      "- **To leave the record as a draft,** post the line below as a new comment on the pull request's conversation, not as a reply here, with why on the lines after it if it helps; to leave several, name them in one comment, split by commas. Or reply `📝 Leaving this record as a draft on purpose.` and resolve this thread. It stays resolved until the record changes again. A check run with `--strict` still fails until the record is signed off."
    );

    expect(lines.slice(step + 1)).toStrictEqual([
      "",
      "  ```text",
      `  ${COMMANDS.leaveDraft}`,
      "  ```",
      "",
      `<!-- okf-commit: ${HEAD_COMMIT} -->`,
      expect.stringMatching(/^<!-- okf-check: /u),
    ]);
  });

  test("gives the /okf verify line alone after the one step of a draft a repo blocks", () => {
    // When - wording a draft at error
    const body = wordComment({
      blob: BLOB,
      commands: COMMANDS,
      commit: HEAD_COMMIT,
      finding: { ...DRAFT, severity: "error" },
    });
    const lines = body.split("\n");
    const step = lines.findIndex((line) =>
      line.startsWith(
        `**What to do next:** ${COMMAND_STEP} This repo blocks drafts`
      )
    );

    // Then - the block, not indented, and no way to leave it a draft
    expect(step).toBeGreaterThan(0);

    expect(lines.slice(step + 1, step + 5)).toStrictEqual([
      "",
      "```text",
      COMMANDS.verify,
      "```",
    ]);

    expect(body).not.toContain("/okf leave-draft");
  });
});

describe("wordComment, with thread replies", () => {
  /** The comment for a draft at warning whose thread runs a reply. */
  const LINES = wordComment({
    blob: BLOB,
    commands: { ...COMMANDS, canReply: true },
    commit: HEAD_COMMIT,
    finding: { ...DRAFT, severity: "warning" },
  }).split("\n");

  test("offers a reply first in each step, then the line to post", () => {
    // Then - the reply, then the conversation's line, in each step
    expect(LINES).toContain(
      "- **To sign off again,** reply `/okf verify` here, alone on its first line; or post the line below as a new comment on the pull request's conversation, with nothing before it; or run `okf verify` and push. The next CI run resolves this thread."
    );

    expect(LINES).toContain(
      "- **To leave the record as a draft,** reply `/okf leave-draft` here, alone on its first line, or post the line below as a new comment on the pull request's conversation, with why on the lines after it if it helps; to leave several, name them in one comment, split by commas. Or reply `📝 Leaving this record as a draft on purpose.` and resolve this thread. It stays resolved until the record changes again. A check run with `--strict` still fails until the record is signed off."
    );
  });

  test("offers replies a relay run reads as the thread's own record", () => {
    // Given - each reply the comment offers
    const offered = LINES.flatMap((line) => [
      ...line.matchAll(/reply `(?<reply>\/okf [^`]+)` here/gu),
    ]).map((match) => String(match.groups?.reply));

    // Then - both commands, each asking for its thread's record alone
    expect(offered.map((reply) => readReplyCommand(reply))).toStrictEqual([
      { command: "verify", hasPaths: false },
      { command: "leave-draft", hasPaths: false },
    ]);
  });
});

describe("isBlockedComment", () => {
  test.each([
    { description: "a draft at error", expected: true, severity: "error" },
    { description: "a draft at warning", expected: false, severity: "warning" },
    { description: "a draft at info", expected: false, severity: "info" },
  ] as const)(
    "reads $description as blocked: $expected",
    ({ expected, severity }) => {
      // Given - the comment a run words for the draft
      const body = wordComment({
        blob: BLOB,
        commit: HEAD_COMMIT,
        finding: { ...DRAFT, severity },
      });

      // When/Then - blocked only for the one-step kind
      expect(isBlockedComment(body)).toBe(expected);
    }
  );
});
