import { describe, expect, test } from "vitest";

import { ISSUES } from "#test/house-rules";
import { record, VERIFIED_BY, verifiedRecord } from "#test/repo";
import {
  GROWTH_FACTOR,
  LINEAR_TIME_OPTIONS,
  MAX_GROWTH_RATIO,
  measureGrowth,
  RUN_LENGTH,
} from "#test/timing";

import { type CheckedFile, readCheckedFile } from "./check-file.ts";
import { checkIssueLinks, linkIssues } from "./issue-links.ts";
import { isTrivialRecordEdit } from "./trivial-edit.ts";

/** A record of the type `Decision`, whose body follows on line 9. */
const CONCEPT = record(["type: Decision"]);

/** A draft re-stamped after its sign-off, which no longer counts. */
const SIGNED_AFTER_EDIT = record([
  "type: Decision",
  "status: draft",
  "generated: { by: claude-code/1.0, at: 2026-10-02T00:00:00Z }",
  "verified: [{ by: human:x, at: 2026-10-01T00:00:00Z }]",
]);

/** Check a record's text, and keep the line of each finding. */
function findLines(params: {
  /** The record's text. @example "See #12." */
  text: string;

  /** The URL an issue's number follows. @example "https://x/issues/" */
  url?: string;
}): (null | number)[] {
  const { text, url = ISSUES } = params;

  return checkIssueLinks({ file: readRecord(text), url }).map(
    ({ line }) => line
  );
}

/** Read a text as the record `kb/a.md`, as `okf check` would. */
function readRecord(text: string): CheckedFile {
  return readCheckedFile({
    bundleDir: "kb",
    doesExist: () => true,
    filePath: "kb/a.md",
    text,
  });
}

/** Why `linkIssues` refuses `#12`, by default on the body's first line. */
function risk(params: {
  /** The refused mention's line. @example 11 */
  line?: number;

  /** Why it's refused. @example "a backslash escapes it" */
  why: string;
}): string {
  const { line = 9, why } = params;

  return `#12 on line ${String(line)} can't be linked safely, since ${why}; link it by hand`;
}

describe("checkIssueLinks", () => {
  test.each([
    {
      description: "an issue linked in the Links section",
      expected: [],
      text: `${CONCEPT}\nSee #12.\n\n## Links\n\n- [#12](${ISSUES}12) — it.\n`,
    },
    {
      description: "an unlinked issue, once, at its first mention",
      expected: [9],
      text: `${CONCEPT}\nSee #12.\n\nAgain #12, as (#12).\n`,
    },
    {
      description: "two unlinked issues on a line",
      expected: [9, 9],
      text: `${CONCEPT}\n#12 and #13.\n`,
    },
    {
      description: "an issue linked by its pull request's URL",
      expected: [],
      text: `${CONCEPT}\nPR #12 ([it](https://github.com/o/r/pull/12)).\n`,
    },
    {
      description: "an issue linked to a comment, by any text",
      expected: [],
      text: `${CONCEPT}\n#12, as [its comment](${ISSUES}12#issuecomment-1) says.\n`,
    },
    {
      description: "an issue linked by a reference definition",
      expected: [],
      text: `${CONCEPT}\n#12 [here][it].\n\n[it]: <${ISSUES}12>\n`,
    },
    {
      description: "an issue linked reference-style by its own number",
      expected: [],
      text: `${CONCEPT}\nSee [#12].\n\n[#12]: ${ISSUES}12\n`,
    },
    {
      description: "an issue in a shortcut link defined elsewhere",
      expected: [],
      text: `${CONCEPT}\nSee [#12].\n\n[#12]: https://x.test/12\n`,
    },
    {
      description: "an issue in a shortcut link's longer text",
      expected: [],
      text: `${CONCEPT}\nAs [the review #12] said.\n\n[the review #12]: https://x.test/r\n`,
    },
    {
      description: "an issue in brackets that no definition makes a link",
      expected: [9],
      text: `${CONCEPT}\nAs [the review #12] said.\n`,
    },
    {
      description: "an issue whose only definition is commented out",
      expected: [9],
      text: `${CONCEPT}\n#12\n\n<!--\n[#12]: ${ISSUES}12\n-->\n`,
    },
    {
      description: "an issue in a full reference no definition makes a link",
      expected: [9],
      text: `${CONCEPT}\nAs [the review #12][nope] said.\n`,
    },
    {
      description: "an issue in a collapsed reference the record defines",
      expected: [],
      text: `${CONCEPT}\nAs [the review #12][] said.\n\n[the review #12]: https://x.test/r\n`,
    },
    {
      description: "an issue linked only inside an HTML block",
      expected: [13],
      text: `${CONCEPT}\n<div>\n[#12](${ISSUES}12)\n</div>\n\n#12\n`,
    },
    {
      description: "an issue only in an HTML tag",
      expected: [],
      text: `${CONCEPT}\n<img alt="#12" src="a.png">\n`,
    },
    {
      description: "an issue only in an HTML comment",
      expected: [],
      text: `${CONCEPT}\nDone. <!-- TODO #12 -->\n`,
    },
    {
      description: "an issue only in an HTML comment over several lines",
      expected: [],
      text: `${CONCEPT}\n<!--\nTODO #12\n-->\n`,
    },
    {
      description: "an issue in a definition's title on its own line",
      expected: [],
      text: `${CONCEPT}\nSee [a].\n\n[a]: https://x.test/\n'fixes\n#12'\n`,
    },
    {
      description: "an issue linked only in a definition's title",
      expected: [9],
      text: `${CONCEPT}\nSee #12.\n\n[a]: https://x.test/\n'<${ISSUES}12>'\n`,
    },
    {
      description: "an issue on a title's line that heads a table",
      expected: [10],
      text: `${CONCEPT}\n[a]: https://x.test/\n'fixes #12'\n| - |\n`,
    },
    {
      description: "an issue only in raw HTML text",
      expected: [],
      text: `${CONCEPT}\n<pre>\n\nSee #12\n</pre>\n`,
    },
    {
      description: "an issue in an HTML block's text",
      expected: [10],
      text: `${CONCEPT}\n<div>\nSee #12\n</div>\n`,
    },
    {
      description: "an issue after a comment left open in a paragraph",
      expected: [11],
      text: `${CONCEPT}\nWrite <!-- to open one.\n\nSee #12.\n`,
    },
    {
      description: "an issue after text that only looks like a tag",
      expected: [9],
      text: `${CONCEPT}\nWhen count <limit we see #12.\n`,
    },
    {
      description: "a number written with a leading zero",
      expected: [],
      text: `${CONCEPT}\n#012\n\n[#12](${ISSUES}12)\n`,
    },
    {
      description: "a link to another repo's issue of that number",
      expected: [9],
      text: `${CONCEPT}\n#12, and [#12](https://github.com/o/other/issues/12).\n`,
    },
    {
      description: "a link whose number runs on past the issue's",
      expected: [9],
      text: `${CONCEPT}\n#12 [#123](${ISSUES}123)\n`,
    },
    {
      description: "a number only inside a link's text",
      expected: [],
      text: `${CONCEPT}\n[upstream #7](https://github.com/u/s/issues/7)\n`,
    },
    {
      description: "numbers in code, anchors, words, entities and paths",
      expected: [],
      text: `${CONCEPT}\n\`#1\` [A](a.md#2) C#3 &#4; o/r#5 #6a #7-b\n\n\`\`\`\n#8\n\`\`\`\n`,
    },
    {
      description: "a footnote definition, which is no link",
      expected: [9],
      text: `${CONCEPT}\n#12[^a]\n\n[^a]: ${ISSUES}12\n`,
    },
    {
      description: "a range of issues",
      expected: [9, 9],
      text: `${CONCEPT}\nas #12-#14 settled\n`,
    },
    {
      description: "an issue in brackets before a footnote",
      expected: [9],
      text: `${CONCEPT}\nin [#12][^a]\n\n[^a]: the review\n`,
    },
    {
      description: "a number too long for a float, linked",
      expected: [],
      text: `${CONCEPT}\n#12345678901234567890\n\n[x](${ISSUES}12345678901234567890)\n`,
    },
    {
      description: "an issue in emphasis",
      expected: [9],
      text: `${CONCEPT}\nas _#12_ settled\n`,
    },
    {
      description: "an issue linked by an autolink",
      expected: [],
      text: `${CONCEPT}\n#12\n\n- <${ISSUES}12>\n`,
    },
    {
      description: "a number only inside a reference-style link's text",
      expected: [],
      text: `${CONCEPT}\n[upstream #7][up]\n\n[up]: https://github.com/u/s/issues/7\n`,
    },
    {
      description: "an issue linked by a definition over two lines",
      expected: [],
      text: `${CONCEPT}\nSee [#12] and #12.\n\n[#12]:\n  ${ISSUES}12\n`,
    },
    {
      description: "an issue whose definition's next line starts a block",
      expected: [9],
      text: `${CONCEPT}\nSee [#12].\n\n[#12]:\n- ${ISSUES}12\n`,
    },
    {
      description: "a definition's target that is an anchor, on its next line",
      expected: [],
      text: `${CONCEPT}\nSee [it].\n\n[it]:\n#12\n`,
    },
    {
      description: "an issue after a quoted comment its quote's end closes",
      expected: [10],
      text: `${CONCEPT}\n> <!--\n#12\n`,
    },
    {
      description: "an issue after a list item's comment, past the item",
      expected: [10],
      text: `${CONCEPT}\n- <!--\n#12\n-->\n`,
    },
    {
      description: "an issue in a list item's comment, past a blank line",
      expected: [],
      text: `${CONCEPT}\n- <!--\n\n  #12\n  -->\n`,
    },
    {
      description: "an issue in code after a quoted HTML block",
      expected: [],
      text: `${CONCEPT}\n> <div>\n    code #12\n`,
    },
  ])("checks $description", ({ expected, text }) => {
    // When/Then - the lines it reports
    expect(findLines({ text })).toStrictEqual(expected);
  });

  test("links an issue by its URL alone when it isn't an issues page", () => {
    // Given - a URL with no `issues/` to swap for `pull/`
    const url = "https://example.com/tickets/";
    const text = `${CONCEPT}\n#12 and #13\n\n[x](${url}12) [y](https://example.com/pull/13)\n`;

    // When/Then - only the issue under the URL itself is linked
    expect(findLines({ text, url })).toStrictEqual([9]);
  });

  test("names the issue and how to link it", () => {
    // Given - an unlinked issue
    const file = readRecord(`${CONCEPT}\nSee #12.\n`);

    // When - checking it
    const hits = checkIssueLinks({ file, url: ISSUES });

    // Then - the message names the link okf format adds
    expect(hits).toStrictEqual([
      {
        line: 9,
        message: `#12 isn't linked; link it as [#12], with [#12]: ${ISSUES}12 at the end of the record, which okf format does where it's safe`,
      },
    ]);
  });

  test("names the link as the issue's number is written", () => {
    // Given - an unlinked issue written with a leading zero
    const file = readRecord(`${CONCEPT}\nSee #012.\n`);

    // When - checking it
    const [hit] = checkIssueLinks({ file, url: ISSUES });

    // Then - the label keeps the zero, the URL doesn't
    expect(hit?.message).toBe(
      `#12 isn't linked; link it as [#012], with [#012]: ${ISSUES}12 at the end of the record, which okf format does where it's safe`
    );
  });
});

describe("linkIssues", () => {
  test.each([
    {
      description: "a bare issue",
      expected: `${CONCEPT}\nSee [#12].\n\n[#12]: ${ISSUES}12\n`,
      text: `${CONCEPT}\nSee #12.\n`,
    },
    {
      description: "every mention, each issue defined once, by number",
      expected: `${CONCEPT}\n[#13] and [#12], again _[#12]_.\n\n[#12]: ${ISSUES}12\n[#13]: ${ISSUES}13\n`,
      text: `${CONCEPT}\n#13 and #12, again _#12_.\n`,
    },
    {
      description: "only what's unlinked, outside code and links",
      expected: `${CONCEPT}\n\`#1\` [A](a.md#2) #5 [#5](${ISSUES}5) [#12]\n\n[#12]: ${ISSUES}12\n`,
      text: `${CONCEPT}\n\`#1\` [A](a.md#2) #5 [#5](${ISSUES}5) #12\n`,
    },
    {
      description: "a number in brackets already, with no definition",
      expected: `${CONCEPT}\nSee [#12].\n\n[#12]: ${ISSUES}12\n`,
      text: `${CONCEPT}\nSee [#12].\n`,
    },
    {
      description: "a number with a leading zero, under its own label",
      expected: `${CONCEPT}\n[#12] and [#012]\n\n[#012]: ${ISSUES}12\n[#12]: ${ISSUES}12\n`,
      text: `${CONCEPT}\n#12 and #012\n`,
    },
    {
      description: "an issue after an HTML comment that closes",
      expected: `${CONCEPT}\nSee <!-- a --> [#12] <!-- b\nc --> [#13]\n\n[#12]: ${ISSUES}12\n[#13]: ${ISSUES}13\n`,
      text: `${CONCEPT}\nSee <!-- a --> #12 <!-- b\nc --> #13\n`,
    },
    {
      description: "an issue in a list item nested four spaces deep",
      expected: `${CONCEPT}\n- A\n    - [#12] nested\n\n[#12]: ${ISSUES}12\n`,
      text: `${CONCEPT}\n- A\n    - #12 nested\n`,
    },
    {
      description: "an issue before a colon mid-sentence",
      expected: `${CONCEPT}\nAs [#12]: it said.\n\n[#12]: ${ISSUES}12\n`,
      text: `${CONCEPT}\nAs #12: it said.\n`,
    },
    {
      description: "an issue after brackets closed on a later line",
      expected: `${CONCEPT}\n[a\nb] [#12]\n\n[#12]: ${ISSUES}12\n`,
      text: `${CONCEPT}\n[a\nb] #12\n`,
    },
    {
      description: "an issue after an HTML block",
      expected: `${CONCEPT}\n<div>\nA\n</div>\n\nSee [#12].\n\n[#12]: ${ISSUES}12\n`,
      text: `${CONCEPT}\n<div>\nA\n</div>\n\nSee #12.\n`,
    },
    {
      description: "a record that ends in reference definitions",
      expected: `${CONCEPT}\n[#12] and [spec].\n\n[spec]: https://x.test/\n\n[#12]: ${ISSUES}12\n`,
      text: `${CONCEPT}\n#12 and [spec].\n\n[spec]: https://x.test/\n`,
    },
    {
      description: "a record that ends in footnotes",
      expected: `${CONCEPT}\n[#12][^a]\n\n[^a]: A note.\n\n[#12]: ${ISSUES}12\n`,
      text: `${CONCEPT}\n#12[^a]\n\n[^a]: A note.\n`,
    },
    {
      description: "a record with no line break at its end",
      expected: `${CONCEPT}\nSee [#12].\n\n[#12]: ${ISSUES}12\n`,
      text: `${CONCEPT}\nSee #12.`,
    },
    {
      description: "a record with blank lines at its end",
      expected: `${CONCEPT}\nSee [#12].\n\n[#12]: ${ISSUES}12\n`,
      text: `${CONCEPT}\nSee #12.\n\n\n`,
    },
    {
      description: "a record with CRLF line endings",
      expected: `${CONCEPT}\nSee [#12].\n\n[#12]: ${ISSUES}12\n`.replaceAll(
        "\n",
        "\r\n"
      ),
      text: `${CONCEPT}\nSee #12.\n`.replaceAll("\n", "\r\n"),
    },
    {
      description: "an issue in a file with no frontmatter",
      expected: `See [#12].\n\n[#12]: ${ISSUES}12\n`,
      text: "See #12.\n",
    },
    {
      description: "an issue before a mix of LF and CRLF blank lines",
      expected: `See [#12].\r\n\r\n[#12]: ${ISSUES}12\r\n`,
      text: "See #12.\r\n\n\r\n\n",
    },
    {
      description: "an issue before a lone carriage return, which stays",
      expected: `See [#12].\r\r\n\r\n[#12]: ${ISSUES}12\r\n`,
      text: "See #12.\r\r\n",
    },
    {
      description: "an issue after a line of one tag inside a paragraph",
      expected: `${CONCEPT}\nText\n<span>\n[#12]\n\n[#12]: ${ISSUES}12\n`,
      text: `${CONCEPT}\nText\n<span>\n#12\n`,
    },
    {
      description: "an issue after a definition and a line of one tag",
      expected: `${CONCEPT}\n[a]: b.md\n<span>\n[#12]\n\n[#12]: ${ISSUES}12\n`,
      text: `${CONCEPT}\n[a]: b.md\n<span>\n#12\n`,
    },
    {
      description: "an issue in a draft re-stamped since its sign-off",
      expected: `${SIGNED_AFTER_EDIT}\nSee [#12].\n\n[#12]: ${ISSUES}12\n`,
      text: `${SIGNED_AFTER_EDIT}\nSee #12.\n`,
    },
  ])("links $description", ({ expected, text }) => {
    // When - linking its issues
    const linked = linkIssues({ file: readRecord(text), url: ISSUES });

    // Then - the text, which the rule then passes
    expect(linked).toStrictEqual({ isOk: true, value: expected });
    expect(findLines({ text: expected })).toStrictEqual([]);
  });

  test.each([
    {
      description: "a label defined already as a link elsewhere",
      reason:
        "[#12] is defined already, as a link somewhere else; link #12 by hand",
      text: `${CONCEPT}\nSee #12.\n\n[#12]: https://x.test/12\n`,
    },
    {
      description: "a code block left open at the end",
      reason:
        "#12 can't be linked at the end of the record, such as after a code block or a comment left open; link it by hand",
      text: `${CONCEPT}\nSee #12.\n\n\`\`\`sh\necho\n`,
    },
    {
      description: "an escaped number",
      reason: risk({ why: "a backslash escapes it" }),
      text: `${CONCEPT}\nNot \\#12.\n`,
    },
    {
      description: "a number after a !",
      reason: risk({ why: "the ! before it would make it an image" }),
      text: `${CONCEPT}\nWow!#12\n`,
    },
    {
      description: "a bracketed number after a !",
      reason: risk({ why: "the ! before it would make it an image" }),
      text: `${CONCEPT}\n![#12]\n`,
    },
    {
      description: "a number after a ]",
      reason: risk({ why: "the ] before it would make it a link's label" }),
      text: `${CONCEPT}\nDone in [WIP]#12.\n`,
    },
    {
      description: "a number in an HTML block",
      reason: risk({ line: 11, why: "it's inside HTML" }),
      text: `${CONCEPT}\n<details>\n<summary>Notes</summary>\nSee #12\n</details>\n`,
    },
    {
      description: "a number after a line of one tag",
      reason: risk({ line: 10, why: "it's inside HTML" }),
      text: `${CONCEPT}\n<span>\nSee #12\n`,
    },
    {
      description: "a number after a block's tag inside a paragraph",
      reason: risk({ line: 11, why: "it's inside HTML" }),
      text: `${CONCEPT}\nText\n<iframe src=x>\n#12\n`,
    },
    {
      description: "a number after a table and a line of one tag",
      reason: risk({ line: 12, why: "it's inside HTML" }),
      text: `${CONCEPT}\n| a |\n| - |\n<span>\n#12\n`,
    },
    {
      description: "a number after a comment that closes on its line",
      reason: risk({ why: "it's inside HTML" }),
      text: `${CONCEPT}\n<!-- a --> #12\n`,
    },
    {
      description: "a number on the line that closes a comment",
      reason: risk({ line: 10, why: "it's inside HTML" }),
      text: `${CONCEPT}\n<!--\n--> #12\n`,
    },
    {
      description: "a number in an HTML block, past a line of code",
      reason: risk({ line: 11, why: "it's inside HTML" }),
      text: `${CONCEPT}\n<div>\n\`code\`\n#12\n`,
    },
    {
      description: "a number in link text over two lines",
      reason: risk({
        line: 10,
        why: "it's inside brackets, which may be a link's text",
      }),
      text: `${CONCEPT}\n[the fix landed in\n#12](https://x.test/notes)\n`,
    },
    {
      description: "a comment left open at the end",
      reason:
        "#12 can't be linked at the end of the record, such as after a code block or a comment left open; link it by hand",
      text: `${CONCEPT}\nSee #12.\n\n<!-- TODO\n`,
    },
    {
      description: "a number before a (",
      reason: risk({ why: "the ( after it would join the link" }),
      text: `${CONCEPT}\nFixed in #12(merged).\n`,
    },
    {
      description: "a number before a [",
      reason: risk({ why: "the [ after it would join the link" }),
      text: `${CONCEPT}\n#12[spec]\n`,
    },
    {
      description: "a number before a colon at a line's start",
      reason: risk({ why: "it would become a link definition" }),
      text: `${CONCEPT}\n#12: the parser\n`,
    },
    {
      description: "a number before a colon at a list item's start",
      reason: risk({ why: "it would become a link definition" }),
      text: `${CONCEPT}\n> - #12: the parser\n`,
    },
    {
      description: "a number on an indented line continuing a paragraph",
      reason: risk({ line: 10, why: "its line may be an indented code block" }),
      text: `${CONCEPT}\nRun:\n    gh issue view #12\n`,
    },
    {
      description: "a number on a tab-indented line continuing a paragraph",
      reason: risk({ line: 10, why: "its line may be an indented code block" }),
      text: `${CONCEPT}\nRun:\n\tgh issue view #12\n`,
    },
    {
      description: "a number in brackets that may be a link's text",
      reason: risk({ why: "it's inside brackets, which may be a link's text" }),
      text: `${CONCEPT}\nAs [the review #12] said.\n`,
    },
    {
      description: "a number in a tag that runs past its line",
      reason: risk({ line: 10, why: "it's inside HTML" }),
      text: `${CONCEPT}\n<img src="a.png"\n alt="#12">\n`,
    },
    {
      description: "a number in link text past a line of inline HTML",
      reason: risk({
        line: 11,
        why: "it's inside brackets, which may be a link's text",
      }),
      text: `${CONCEPT}\n[see\n<span></span>\n#12 here](https://x.test)\n`,
    },
  ])("refuses $description", ({ reason, text }) => {
    // When - linking its issues
    const linked = linkIssues({ file: readRecord(text), url: ISSUES });

    // Then - why not
    expect(linked).toStrictEqual({ isOk: false, reason });
  });

  test(
    "links an issue before a long run of blank lines in linear time",
    LINEAR_TIME_OPTIONS,
    () => {
      /*
       * Given - #352's probe: blank lines inside the body, read first.
       *
       * - The larger size is half of `RUN_LENGTH`, since linking reads each
       *   line, which takes about a second on CI at the full length.
       */
      const run = "\n".repeat(RUN_LENGTH / 2);
      const file = readRecord(`${CONCEPT}\nSee #12.${run}More.\n`);

      // When - linking its issues, and timing it at two sizes
      const linked = linkIssues({ file, url: ISSUES });
      const growth = measureGrowth({
        call: (blanks) =>
          linkIssues({
            file: readRecord(
              `${CONCEPT}\nSee #12.${"\n".repeat(blanks)}More.\n`
            ),
            url: ISSUES,
          }),
        size: RUN_LENGTH / 2 / GROWTH_FACTOR,
      });

      // Then - linked, the run inside kept, and the time grew with the input
      expect(linked).toStrictEqual({
        isOk: true,
        value: `${CONCEPT}\nSee [#12].${run}More.\n\n[#12]: ${ISSUES}12\n`,
      });

      expect(growth).toBeLessThan(MAX_GROWTH_RATIO);
    }
  );

  test("leaves a record with nothing to link as it is", () => {
    // Given - a record whose only issue is linked
    const text = `${CONCEPT}\nSee [#12](${ISSUES}12).\n`;

    // When - linking its issues
    const linked = linkIssues({ file: readRecord(text), url: ISSUES });

    // Then - its text, unchanged
    expect(linked).toStrictEqual({ isOk: true, value: text });
  });

  test.each([
    { description: "indented code", text: "Run:\n\n    gh issue view #12\n" },
    { description: "tab-indented code", text: "Run:\n\n\tgh issue view #12\n" },
    { description: "a quoted fence", text: "> ```\n> see #12\n> ```\n" },
    {
      description: "a fence four columns into a list item",
      text: "- a\n\n    ```\n    see #12\n    ```\n",
    },
    {
      description: "a definition-shaped line inside a paragraph",
      text: `Text\n[#12]: ${ISSUES}12\n`,
    },
  ])("leaves a number in $description as it is", ({ text }) => {
    // Given - a record whose only issue is in code, or a line read as text
    const record = `${CONCEPT}\n${text}`;

    // When - linking its issues
    const linked = linkIssues({ file: readRecord(record), url: ISSUES });

    // Then - its text, unchanged
    expect(linked).toStrictEqual({ isOk: true, value: record });
  });

  test("links a record whose sign-off is current, as a trivial edit", () => {
    // Given - a signed-off record that cites an issue with no link
    const text = `${verifiedRecord({ by: VERIFIED_BY, title: "A" })}\nSee #12.\n`;

    // When - linking its issues
    const linked = linkIssues({ file: readRecord(text), url: ISSUES });

    // Then - linked, its frontmatter kept, and the body edit trivial
    expect(linked).toStrictEqual({
      isOk: true,
      value: `${text.replace("See #12.", "See [#12].")}\n[#12]: ${ISSUES}12\n`,
    });

    expect(
      isTrivialRecordEdit({
        after: linked.isOk ? linked.value : "",
        before: text,
      })
    ).toBe(true);
  });
});
