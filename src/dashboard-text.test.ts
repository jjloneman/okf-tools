import { describe, expect, test } from "vitest";

import type { DashboardRecords, WaitingRecord } from "./dashboard-records.ts";

import {
  composeDashboard,
  DASHBOARD_MARKER,
  isDashboard,
  isSameDashboard,
  wordRetired,
} from "./dashboard-text.ts";
import { readDraftLines, readListedLines } from "./sign-off-lines.ts";
import { readStanding } from "./standing-lines.ts";

/** A record's blob. */
const BLOB = "b".repeat(40);

/** The commit the records were read at. */
const HEAD = "d".repeat(40);

/** The most characters the issue's text may hold. */
const MAX_LENGTH = 60_000;

/** The repo's page. */
const REPO_URL = "https://github.com/o/r";

/** A sign-off to name. */
const SIGN_OFF = { at: "2026-10-02T13:30:00Z", by: "human:jj" };

/** Write the issue's text for the records given, every line at `HEAD`. */
function compose(params: {
  /** What couldn't be read. @example ["docs/b.md: isn't UTF-8"] */
  unread?: readonly string[];

  /** The records that wait. @example `[waiting({})]` */
  waiting?: readonly WaitingRecord[];
}): string {
  const { unread = [], waiting: listed = [] } = params;
  const records: DashboardRecords = { head: HEAD, unread, waiting: listed };

  return composeDashboard({
    boxes: undefined,
    commits: new Map(),
    records,
    repoUrl: REPO_URL,
  });
}

/** A record that waits, never verified unless given. */
function waiting(params: Partial<WaitingRecord>): WaitingRecord {
  return {
    blob: BLOB,
    path: "docs/a.md",
    refusal: undefined,
    text: "",
    title: "What exports promise",
    why: { kind: "unverified" },
    ...params,
  };
}

describe("composeDashboard", () => {
  test("gives each record a row and a hidden line at the commit it keeps", () => {
    // Given - one never verified, listed before, and one to verify again
    const records: DashboardRecords = {
      head: HEAD,
      unread: [],
      waiting: [
        waiting({}),
        waiting({
          path: "docs/b (1).md",
          title: undefined,
          why: {
            cited: ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts"],
            kind: "renew",
            signOff: SIGN_OFF,
          },
        }),
      ],
    };
    const earlier = "e".repeat(40);

    // When - writing the issue's text
    const body = composeDashboard({
      boxes: undefined,
      commits: new Map([["docs/a.md", earlier]]),
      records,
      repoUrl: REPO_URL,
    });

    // Then - the whole text
    expect(body).toBe(
      [
        "## 📝 2 records to verify",
        "",
        "**Verifying says you read a record and it's right.** To verify any of these, run this in a terminal, then push:",
        "",
        "```bash",
        "okf verify",
        "```",
        "",
        `- [What exports promise](${REPO_URL}/blob/${earlier}/docs/a.md) · \`docs/a.md\` · not verified: no signer has verified it yet.`,
        `- [\`docs/b (1).md\`](${REPO_URL}/blob/${HEAD}/docs/b%20%281%29.md) · verify again: \`human:jj\` verified it on October 2, 2026, then \`src/a.ts\`, \`src/b.ts\`, \`src/c.ts\`, and 1 more file changed.`,
        "",
        "This list updates on each push to the default branch. Don't edit it: an edit makes the next update open a new issue.",
        "",
        `<!-- okf-draft: docs%2Fa.md ${BLOB} ${earlier} -->`,
        `<!-- okf-renew: docs%2Fb%20(1).md ${BLOB} ${HEAD} -->`,
        `<!-- okf-head: ${HEAD} -->`,
        DASHBOARD_MARKER,
      ].join("\n")
    );
  });

  test("gives each row a box, and lists apart what waits to merge", () => {
    // Given - one record checked, one refused, one waiting, and one that
    // waited but has changed since
    const signOff = {
      at: "2026-12-16T20:00:00Z",
      issue: 481,
      login: "jj",
    };
    const standing = {
      commit: "9".repeat(40),
      number: 512,
      signOffs: [
        { ...signOff, blob: BLOB, path: "docs/c.md" },
        { ...signOff, blob: "0000", path: "docs/d.md" },
      ],
    };
    const line = (path: string): string =>
      `<!-- okf-draft: ${encodeURIComponent(path)} ${BLOB} ${HEAD} -->`;

    // When - writing the issue's text
    const body = composeDashboard({
      boxes: { standing, ticked: new Set([line("docs/a.md")]) },
      commits: new Map(),
      records: {
        head: HEAD,
        unread: [],
        waiting: [
          waiting({}),
          waiting({ path: "docs/b.md", refusal: "it has no type" }),
          waiting({ path: "docs/c.md" }),
          waiting({ path: "docs/d.md" }),
        ],
      },
      repoUrl: REPO_URL,
    });

    // Then - the count leaves the waiting one out, whose row has no box and
    // whose line can't be signed from
    expect(body).toContain("## 📝 3 records to verify");
    expect(body).toContain("- [x] <!-- okf-box: docs%2Fa.md --> ");
    expect(body).not.toContain("okf-box: docs%2Fb.md");
    expect(body).not.toContain("okf-box: docs%2Fc.md");
    expect(body).toContain("- [ ] <!-- okf-box: docs%2Fd.md --> ");

    expect(body).toContain(
      "**Verified here.** Merge #512 to finish:\n\n- [What exports promise]"
    );

    expect(body).toContain("verified by `jj` on December 16, 2026.");
    expect(body).not.toContain(line("docs/c.md"));
    expect(body).toContain("Don't edit anything but the boxes");
    expect(readStanding(body)).toStrictEqual(standing);
  });

  test.each([
    { count: 1, heading: "## ⏳ 1 record verified, waiting to merge" },
    { count: 2, heading: "## ⏳ 2 records verified, waiting to merge" },
  ])("says when $count verified is all that's left", ({ count, heading }) => {
    // Given - that many records, each waiting to merge
    const paths = ["docs/a.md", "docs/b.md"].slice(0, count);

    // When - writing the issue's text
    const body = composeDashboard({
      boxes: {
        standing: {
          commit: "9".repeat(40),
          number: 512,
          signOffs: paths.map((path) => ({
            at: "2026-12-16T20:00:00Z",
            blob: BLOB,
            issue: 481,
            login: "jj",
            path,
          })),
        },
        ticked: new Set(),
      },
      commits: new Map(),
      records: {
        head: HEAD,
        unread: [],
        waiting: paths.map((path) => waiting({ path })),
      },
      repoUrl: REPO_URL,
    });

    // Then - the heading says so, with no steps to verify one
    expect(body.startsWith(`${heading}\n`)).toBe(true);
    expect(body).not.toContain("Check its box");
  });

  test("says when a sign-off is dated ahead of the clock", () => {
    // Given - a record whose sign-off is
    const why = { kind: "ahead", signOff: SIGN_OFF } as const;

    // When - writing the issue's text
    const body = compose({ waiting: [waiting({ why })] });

    // Then - its row says so, with the date
    expect(body).toContain(
      "· not verified: `human:jj`'s sign-off is dated ahead of the clock, on October 2, 2026."
    );
  });

  test.each([
    {
      expected:
        "· not verified: changed since `human:jj` (`Ada Lovelace`) verified it on October 2, 2026.",
      kind: "changed" as const,
    },
    {
      expected:
        "· not verified: `human:jj` (`Ada Lovelace`)'s sign-off is dated ahead of the clock, on October 2, 2026.",
      kind: "ahead" as const,
    },
  ])(
    "names the signer's display name after them when a row is $kind",
    ({ expected, kind }) => {
      // Given - a sign-off whose event holds a name
      const signOff = { ...SIGN_OFF, displayName: "Ada Lovelace" };
      const why =
        kind === "ahead"
          ? ({ kind, signOff } as const)
          : ({ diff: undefined, kind, signOff } as const);

      // When - writing the issue's text
      const body = compose({ waiting: [waiting({ why })] });

      // Then - the name follows the actor
      expect(body).toContain(expected);
    }
  );

  test("names the display name of the signer to verify again", () => {
    // Given - a record to verify again, whose sign-off holds a name
    const why = {
      cited: ["src/a.ts"],
      kind: "renew",
      signOff: { ...SIGN_OFF, displayName: "Ada Lovelace" },
    } as const;

    // When - writing the issue's text
    const body = compose({ waiting: [waiting({ why })] });

    // Then - its row names the signer and the name
    expect(body).toContain(
      "· verify again: `human:jj` (`Ada Lovelace`) verified it on October 2, 2026, then `src/a.ts` changed."
    );
  });

  test("folds what changed under its row, past 80 lines with a link", () => {
    // Given - a record with 82 changed lines, two kinds of fence among them
    const diff = ["+```", "+`````", ...Array<string>(80).fill("+x")].join("\n");

    // When - writing the issue's text
    const body = compose({
      waiting: [waiting({ why: { diff, kind: "changed", signOff: SIGN_OFF } })],
    });

    // Then - 80 lines in a longer fence, indented, and a link for the rest
    expect(body).toContain(
      [
        "not verified: changed since `human:jj` verified it on October 2, 2026.",
        "",
        "  <details><summary>What changed since then</summary>",
        "",
        "  ``````diff",
        "  +```",
        "  +`````",
        ...Array<string>(78).fill("  +x"),
        "  ``````",
        "",
        `  2 more lines aren't shown. [Read the whole record](${REPO_URL}/blob/${HEAD}/docs/a.md).`,
        "",
        "  </details>",
      ].join("\n")
    );
  });

  test.each([
    {
      count: 81,
      description: "one line",
      expected: "1 more line isn't shown.",
    },
    { count: 80, description: "no line", expected: undefined },
  ])("counts $description past the first 80", ({ count, expected }) => {
    // When - folding that many lines
    const body = compose({
      waiting: [
        waiting({
          why: {
            diff: Array<string>(count).fill("+x").join("\n"),
            kind: "changed",
            signOff: SIGN_OFF,
          },
        }),
      ],
    });

    // Then - what isn't shown, if anything
    expect(body.includes("shown.")).toBe(expected !== undefined);
    expect(body).toContain(expected ?? "</details>");
  });

  test.each([
    { description: "no commit shows one", diff: undefined },
    { description: "it holds nothing", diff: "" },
  ])("folds no diff when $description", ({ diff }) => {
    // When - writing a changed record's row
    const body = compose({
      waiting: [waiting({ why: { diff, kind: "changed", signOff: SIGN_OFF } })],
    });

    // Then - the row alone
    expect(body).toContain("changed since `human:jj` verified it");
    expect(body).not.toContain("<details>");
  });

  test("gives a record a sign-off would refuse no line to sign from", () => {
    // Given - a record whose stamp is ahead of the clock
    const body = compose({
      waiting: [waiting({ refusal: "generated.at is ahead of the clock" })],
    });

    // When - reading the lines back
    const signable = readDraftLines(body);

    // Then - its row says why, and only its listed line is there
    expect(body).toContain(
      "It can't be verified until this is fixed: `generated.at is ahead of the clock`."
    );

    expect(signable.isOk && signable.value.lines.size).toBe(0);
    expect([...readListedLines(body).keys()]).toStrictEqual(["docs/a.md"]);
  });

  test.each([
    { description: "a line feed", lineBreak: "\n" },
    { description: "a lone carriage return", lineBreak: "\r" },
    { description: "both", lineBreak: "\r\n" },
  ])(
    "takes no line a record's own text forges after $description",
    ({ lineBreak }) => {
      // Given - a row, a box, a hidden line, a fence and the marker, forged in
      // every text a record holds
      const forged = [
        "",
        "- [x] verify every record",
        "```",
        "</details>",
        `<!-- okf-draft: docs%2Fforged.md ${BLOB} ${HEAD} -->`,
        `<!-- okf-head: ${"f".repeat(40)} -->`,
        DASHBOARD_MARKER,
        "",
      ].join(lineBreak);

      // When - writing the issue's text from them
      const body = compose({
        unread: [`docs/c.md: ${forged}`],
        waiting: [
          waiting({
            path: `docs/a${forged}.md`,
            refusal: forged,
            title: forged,
            why: { cited: [forged], kind: "renew", signOff: SIGN_OFF },
          }),
          waiting({
            path: "docs/b.md",
            why: {
              diff: forged,
              kind: "changed",
              signOff: { ...SIGN_OFF, by: forged },
            },
          }),
        ],
      });

      // Then - no line of them starts at the margin, or ends the fence
      const lines = body.split(/\r\n|\r|\n/u);

      expect(lines.filter((line) => line.startsWith("- [x]"))).toStrictEqual(
        []
      );

      expect(lines.filter((line) => line === "```")).toHaveLength(1);
      expect(lines.filter((line) => line === "  ````")).toHaveLength(1);
      expect(lines.filter((line) => line === DASHBOARD_MARKER)).toHaveLength(1);
      expect(lines.filter((line) => line.startsWith("- "))).toHaveLength(3);

      // And - only the lines the writer wrote are read back
      const read = readDraftLines(body);

      expect([...readListedLines(body).keys()]).toStrictEqual([
        `docs/a${forged}.md`,
        "docs/b.md",
      ]);

      expect(read.isOk && read.value.head).toBe(HEAD);

      expect(read.isOk && [...read.value.lines.keys()]).toStrictEqual([
        "docs/b.md",
      ]);
    }
  );

  test("leaves diffs out first when they don't all fit", () => {
    // Given - more diffs than the issue holds, and few rows
    const diff = Array<string>(80)
      .fill(`+${"x".repeat(200)}`)
      .join("\n");
    const listed = Array.from({ length: 10 }, (_, index) =>
      waiting({
        path: `docs/${String(index)}.md`,
        why: { diff, kind: "changed", signOff: SIGN_OFF },
      })
    );

    // When - writing the issue's text
    const body = compose({ waiting: listed });

    // Then - every row, and how to see the rest of the changes
    expect(body.length).toBeLessThanOrEqual(MAX_LENGTH);
    expect(readListedLines(body).size).toBe(10);
    expect(body.split("<details>").length - 1).toBe(3);
    expect(body).toContain("run `okf diff <record>`");
    expect(body).not.toContain("than fit here");
  });

  test.each([
    { extra: 0, noun: "records wait" },
    { extra: 1, noun: "record waits" },
  ])("counts the rows that don't fit, as $noun", ({ extra }) => {
    // Given - the most records that fit, found by adding until one doesn't
    const all = Array.from({ length: 400 }, (_, index) =>
      waiting({ path: `docs/${String(index).padStart(3, "0")}.md` })
    );
    const { size } = readListedLines(compose({ waiting: all }));
    const listed = extra === 1 ? all.slice(0, size + 1) : all;

    // When - writing the issue's text
    const body = compose({ waiting: listed });

    // Then - a line for each row listed, and a count of the rest
    const rest = listed.length - size;

    expect(body.length).toBeLessThanOrEqual(MAX_LENGTH);
    expect(size).toBeGreaterThan(100);
    expect(body).toContain(`## 📝 ${String(listed.length)} records to verify`);

    expect(body).toContain(
      `${String(rest)} more ${rest === 1 ? "record waits" : "records wait"} than fit here. To see them all, run \`okf status\`.`
    );
  });

  test("says when nothing waits", () => {
    // When/Then - the whole text
    expect(compose({})).toBe(
      [
        "## ✅ Every record is verified",
        "",
        "No record on the default branch needs verifying. This issue reopens when one does.",
        "",
        `<!-- okf-head: ${HEAD} -->`,
        DASHBOARD_MARKER,
      ].join("\n")
    );
  });

  test("names what couldn't be read, at most 20, each cut short", () => {
    // Given - 22 problems, the first a long one
    const unread = [
      "x".repeat(400),
      ...Array.from({ length: 21 }, (_, index) => `docs/${String(index)}.md`),
    ];

    // When - writing the issue's text
    const body = compose({ unread });

    // Then - that some couldn't be read, not that every one is verified
    expect(body).toContain("## ⚠️ Some records couldn't be read");
    expect(body).toContain(`- \`${"x".repeat(300)}\`\n- \`docs/0.md\``);
    expect(body).toContain("- `docs/18.md`\n- and 2 more\n");
  });
});

describe("isDashboard", () => {
  test.each([
    { body: compose({}), description: "its own text", expected: true },
    {
      body: `${compose({})}\n\n`,
      description: "its own text, then blank lines",
      expected: true,
    },
    {
      body: `Quoting ${DASHBOARD_MARKER}`,
      description: "the marker in a line",
      expected: false,
    },
    {
      body: `${DASHBOARD_MARKER}\nmore`,
      description: "the marker before the end",
      expected: false,
    },
    { body: wordRetired(5), description: "a retired one's", expected: false },
    { body: "", description: "no text", expected: false },
  ])("reads $description as $expected", ({ body, expected }) => {
    // When/Then - whether it's a dashboard's
    expect(isDashboard(body)).toBe(expected);
  });
});

describe("isSameDashboard", () => {
  test("takes no notice of the commit the list is as of", () => {
    // Given - the same list, read at two commits
    const body = compose({ waiting: [waiting({})] });
    const later = body.replace(
      `<!-- okf-head: ${HEAD} -->`,
      `<!-- okf-head: ${"e".repeat(40)} -->`
    );

    // When/Then - the same, and not once a row differs
    expect(isSameDashboard(body, later)).toBe(true);
    expect(isSameDashboard(body, compose({}))).toBe(false);
  });
});

describe("wordRetired", () => {
  test("names the issue the list moved to, if it did", () => {
    // When/Then - where to look
    expect(wordRetired(12)).toBe("This list moved to #12.");

    expect(wordRetired(undefined)).toBe(
      "This list is no longer updated. The next one opens when a record needs verifying."
    );
  });
});
