import { describe, expect, test } from "vitest";

import { history } from "#test/comment-history";

import type { CommentHistory, CommentRevision } from "./sign-off-history.ts";

import { formatBox, formatRowName } from "./dashboard-box.ts";
import { DASHBOARD_MARKER } from "./dashboard-text.ts";
import { createTickReader, findTicks } from "./dashboard-ticks.ts";
import { formatDraftLine, formatHeadLine } from "./sign-off-lines.ts";

/** The records each text lists. */
const PATHS = ["docs/a.md", "docs/b.md"];

/** The repo's page. */
const REPO_URL = "https://github.com/o/r";

/** One step of an issue's history, oldest first. */
type Step = {
  /** The boxes checked, by the record's letter. @example "ab" */
  checked: string;

  /** Who made it, `jj` unless given. @example "github-actions" */
  editor?: string;

  /** Whether GitHub kept its text; it does unless given. @example false */
  hasText?: boolean;

  /** Whether GitHub says who edits is a person. @example false */
  isPerson?: boolean;

  /** The records whose sign-offs wait, so have no box. @example "a" */
  standing?: string;
};

/** Build an issue's history from its steps, opened by the bot unchecked. */
function historyOf(steps: readonly Step[]): CommentHistory {
  const revisions = [{ checked: "", editor: "github-actions" }, ...steps].map(
    (step: Step, index): CommentRevision => {
      const {
        checked,
        editor = "jj",
        hasText = true,
        isPerson,
        standing,
      } = step;

      return {
        body: hasText ? textOf(checked, standing) : undefined,
        editedAt: timeOf(index),
        editor,
        isPerson: isPerson ?? editor !== "github-actions",
      };
    }
  );

  return history({
    body: textOf(steps.at(-1)?.checked ?? "", steps.at(-1)?.standing),
    createdAt: timeOf(0),
    revisions: revisions.reverse(),
  });
}

/** Name each check as who, the record's letter, and the step. */
function nameTicks(steps: readonly Step[], eventBody?: string): string[] {
  return findTicks({ eventBody, history: historyOf(steps) }).map(
    ({ askedAt, login, path }) =>
      `${login} ${path.charAt(5)} ${askedAt.charAt(15)}`
  );
}

/** Write a dashboard's text with these boxes checked, and these with none. */
function textOf(checked: string, standing = ""): string {
  return [
    ...PATHS.filter((path) => !standing.includes(path.charAt(5))).map(
      (path) =>
        `${formatBox({ isTicked: checked.includes(path.charAt(5)), path })}${formatRowName({ path, title: "X", url: `https://github.com/o/r/blob/${"c".repeat(40)}/${path}` })} · not verified.`
    ),
    ...PATHS.map((path) =>
      formatDraftLine({ blob: "aaaa", commit: "c".repeat(40), path })
    ),
    formatHeadLine("c".repeat(40)),
    DASHBOARD_MARKER,
  ].join("\n");
}

/** The minute of a step, as GitHub dates it. */
function timeOf(step: number): string {
  return `2026-12-16T10:0${String(step)}:00Z`;
}

describe("findTicks", () => {
  test.each<{
    /** The table row's name. @example "one check" */
    description: string;

    /** The checks found. @example ["jj a 1"] */
    expected: readonly string[];

    /** The issue's steps. @example `[{ checked: "a" }]` */
    steps: readonly Step[];
  }>([
    { description: "no edit", expected: [], steps: [] },
    {
      description: "one check",
      expected: ["jj a 1"],
      steps: [{ checked: "a" }],
    },
    {
      description: "each person's own check",
      expected: ["jj a 1", "ann b 2"],
      steps: [{ checked: "a" }, { checked: "ab", editor: "ann" }],
    },
    {
      description: "both boxes one person's edit checks",
      expected: ["jj a 1", "jj b 1"],
      steps: [{ checked: "ab" }],
    },
    {
      description: "a check that stays through the bot's refresh",
      expected: ["jj a 1"],
      steps: [{ checked: "a" }, { checked: "a", editor: "github-actions" }],
    },
    {
      description: "the first person's check when another saves no change",
      expected: ["jj a 1"],
      steps: [{ checked: "a" }, { checked: "a", editor: "ann" }],
    },
    {
      description: "the latest of a box checked twice",
      expected: ["ann a 3"],
      steps: [
        { checked: "a" },
        { checked: "" },
        { checked: "a", editor: "ann" },
      ],
    },
    {
      description: "a box checked again with others unchanged",
      expected: ["ann a 3"],
      steps: [
        { checked: "a" },
        { checked: "", editor: "github-actions" },
        { checked: "a", editor: "ann" },
      ],
    },
  ])("finds $description", ({ expected, steps }) => {
    // When/Then - who checked which, and when
    expect(nameTicks(steps)).toStrictEqual(expected);
  });

  test.each<{
    /** The table row's name. @example "a box the bot checked" */
    description: string;

    /** The issue's steps. @example `[{ checked: "a" }]` */
    steps: readonly Step[];
  }>([
    {
      description: "a box the bot checked",
      steps: [{ checked: "a", editor: "github-actions" }],
    },
    {
      description: "a box the bot checked, saved by a person as it was",
      steps: [{ checked: "a", editor: "github-actions" }, { checked: "a" }],
    },
    {
      description: "a box an app named like a person checked",
      steps: [{ checked: "a", isPerson: false }],
    },
    {
      description: "a check whose text GitHub didn't keep",
      steps: [{ checked: "a", hasText: false }],
    },
    {
      description: "a check after a text GitHub didn't keep",
      steps: [
        { checked: "", editor: "github-actions", hasText: false },
        { checked: "a" },
      ],
    },
  ])("finds nothing in $description", ({ steps }) => {
    // When/Then - no check
    expect(nameTicks(steps)).toStrictEqual([]);
  });

  test("finds nothing in a box the issue was opened with", () => {
    // Given - the bot's first text with a box checked, never edited
    const read = history({ body: textOf("a"), revisions: [] });

    // When/Then - no one checked it
    expect(findTicks({ eventBody: undefined, history: read })).toStrictEqual(
      []
    );
  });

  test("leaves out a check a stale page brought back beside another", () => {
    // Given - jj's check taken off, then ann's on a page that still had it
    const steps = [
      { checked: "a" },
      { checked: "", editor: "github-actions" },
      { checked: "ab", editor: "ann" },
    ];

    // When/Then - ann's own alone
    expect(nameTicks(steps)).toStrictEqual(["ann b 3"]);
  });

  test("adds the event's check when a refresh overwrote it", () => {
    // Given - a check, then the bot's text without it
    const steps = [{ checked: "a" }, { checked: "", editor: "github-actions" }];

    // When/Then - found only by the event's text
    expect(nameTicks(steps)).toStrictEqual([]);
    expect(nameTicks(steps, textOf("a"))).toStrictEqual(["jj a 1"]);
  });

  test("finds the event's check past the bot's save of the same text", () => {
    // Given - a check, the bot saving the same text, then taking it off
    const steps = [
      { checked: "a" },
      { checked: "a", editor: "github-actions" },
      { checked: "", editor: "github-actions" },
    ];

    // When/Then - the person's
    expect(nameTicks(steps, textOf("a"))).toStrictEqual(["jj a 1"]);
  });

  test("gives the event's person only the box they checked", () => {
    // Given - jj checks a, ann checks b beside it, and the bot takes both off
    const steps = [
      { checked: "a" },
      { checked: "ab", editor: "ann" },
      { checked: "", editor: "github-actions" },
    ];

    // When/Then - ann's event is a check of b alone
    expect(nameTicks(steps, textOf("ab"))).toStrictEqual(["ann b 2"]);
  });

  test("leaves out the event's check when a person unchecked it", () => {
    // Given - a check, then its person unchecking it
    const steps = [{ checked: "a" }, { checked: "" }];

    // When/Then - nothing
    expect(nameTicks(steps, textOf("a"))).toStrictEqual([]);
  });
});

describe("createTickReader's readAnchors", () => {
  /** The check jj made at step 1. */
  const TICK = { askedAt: timeOf(1), login: "jj", path: "docs/a.md" };

  test("reads the rows as they were, whatever the issue says since", () => {
    // Given - a check, then someone's edit that loses the issue its trust
    const read = historyOf([{ checked: "a" }]);
    const edited = {
      ...read,
      body: "gone",
      revisions: [
        { body: "gone", editedAt: timeOf(5), editor: "eve", isPerson: true },
        ...read.revisions,
      ],
    };

    // When - reading the lines at that check
    const anchors = createTickReader({
      history: edited,
      repoUrl: REPO_URL,
    }).readAnchors(TICK);

    // Then - each record's line, first shown when the issue opened
    expect([...(anchors?.keys() ?? [])]).toStrictEqual(PATHS);
    expect(anchors?.get("docs/a.md")?.blob).toBe("aaaa");
  });

  test("reads the rows as of the check, not the bot's later ones", () => {
    // Given - a check, then the bot's text naming another commit for the row
    const read = historyOf([{ checked: "a" }]);
    const body = textOf("a").replaceAll("c".repeat(40), "d".repeat(40));
    const later = {
      ...read,
      body,
      revisions: [
        {
          body,
          editedAt: timeOf(2),
          editor: "github-actions",
          isPerson: false,
        },
        ...read.revisions,
      ],
    };

    // When - reading the lines at that check
    const anchors = createTickReader({
      history: later,
      repoUrl: REPO_URL,
    }).readAnchors(TICK);

    // Then - the commit the person was shown
    expect(anchors?.get("docs/a.md")?.commit).toBe("c".repeat(40));
  });

  test.each<{
    /** The table row's name. @example "another person" */
    description: string;

    /** The issue's steps, one check unless given. @example [] */
    steps?: readonly Step[];

    /** What differs from jj's check. @example `{ login: "ann" }` */
    tick?: Partial<typeof TICK>;
  }>([
    { description: "another person", tick: { login: "ann" } },
    { description: "another record", tick: { path: "docs/b.md" } },
    { description: "another time", tick: { askedAt: timeOf(0) } },
    {
      description: "a check since taken back",
      steps: [{ checked: "a" }, { checked: "" }],
    },
    {
      description: "a check listed again after its sign-off waited",
      steps: [
        { checked: "a" },
        { checked: "", editor: "github-actions", standing: "a" },
        { checked: "", editor: "github-actions" },
        { checked: "", editor: "github-actions", standing: "a" },
      ],
    },
    {
      description: "a check followed by a text GitHub didn't keep",
      steps: [
        { checked: "a" },
        { checked: "", editor: "github-actions", hasText: false },
        { checked: "", editor: "github-actions", standing: "a" },
      ],
    },
    {
      description: "an issue edited before it",
      steps: [{ checked: "", hasText: false }, { checked: "a" }],
      tick: { askedAt: timeOf(2) },
    },
  ])("reads nothing for $description", ({ steps, tick }) => {
    // When/Then - no such check
    expect(
      createTickReader({
        history: historyOf(steps ?? [{ checked: "a" }]),
        repoUrl: REPO_URL,
      }).readAnchors({ ...TICK, ...tick })
    ).toBeUndefined();
  });

  test.each<{
    /** The table row's name. @example "its sign-off waits" */
    description: string;

    /** The issue's steps. @example [] */
    steps: readonly Step[];
  }>([
    {
      description: "its sign-off waits",
      steps: [
        { checked: "a" },
        { checked: "", editor: "github-actions", standing: "a" },
      ],
    },
    {
      description: "a refresh overwrote it, and its sign-off waits",
      steps: [
        { checked: "a" },
        { checked: "", editor: "github-actions" },
        { checked: "", editor: "github-actions", standing: "a" },
      ],
    },
  ])("still reads a check while $description", ({ steps }) => {
    // When/Then - its row
    expect(
      createTickReader({ history: historyOf(steps), repoUrl: REPO_URL })
        .readAnchors(TICK)
        ?.has(TICK.path)
    ).toBe(true);
  });

  test.each([
    {
      description: "another site",
      from: REPO_URL,
      to: "https://evil.test/o/r",
    },
    {
      description: "another commit",
      from: `blob/${"c".repeat(40)}`,
      to: `blob/${"d".repeat(40)}`,
    },
    {
      description: "another file whose path ends the same",
      from: "/docs/a.md)",
      to: "/old/docs/a.md)",
    },
  ])("reads nothing when its row links to $description", ({ from, to }) => {
    // Given - a check on a row a workflow changed the link of
    const read = historyOf([{ checked: "a" }]);
    const forge = (body: string | undefined): string =>
      (body ?? "").replace(from, to);

    // When/Then - no lines to judge by, though the check is there
    const history = {
      ...read,
      body: forge(read.body),
      revisions: read.revisions.map((revision) => ({
        ...revision,
        body: forge(revision.body),
      })),
    };

    expect(findTicks({ eventBody: undefined, history })).toHaveLength(1);

    expect(
      createTickReader({ history, repoUrl: REPO_URL }).readAnchors(TICK)
    ).toBeUndefined();
  });

  test("reads nothing from a text with no head line", () => {
    // Given - a dashboard whose text names no commit
    const read = historyOf([{ checked: "a" }]);
    const strip = (body: string | undefined): string =>
      (body ?? "").replace(/<!-- okf-head.*\n/u, "");

    // When/Then - no lines to judge by
    expect(
      createTickReader({
        history: {
          ...read,
          body: strip(read.body),
          revisions: read.revisions.map((revision) => ({
            ...revision,
            body: strip(revision.body),
          })),
        },
        repoUrl: REPO_URL,
      }).readAnchors(TICK)
    ).toBeUndefined();
  });

  test("reads nothing from an issue that wasn't a dashboard then", () => {
    // Given - the bot's issue with the same boxes and no marker
    const read = historyOf([{ checked: "a" }]);
    const strip = (body: string | undefined): string =>
      (body ?? "").replace(DASHBOARD_MARKER, "");
    const other = {
      ...read,
      body: strip(read.body),
      revisions: read.revisions.map((revision) => ({
        ...revision,
        body: strip(revision.body),
      })),
    };

    // When/Then - nothing, though the check is there
    expect(findTicks({ eventBody: undefined, history: other })).toHaveLength(1);

    expect(
      createTickReader({ history: other, repoUrl: REPO_URL }).readAnchors(TICK)
    ).toBeUndefined();
  });

  test("reads one edit's lines once for every box it checked", () => {
    // Given - both boxes checked in one edit
    const reader = createTickReader({
      history: historyOf([{ checked: "ab" }]),
      repoUrl: REPO_URL,
    });

    // When - asking about each
    const [first, second] = PATHS.map((path) =>
      reader.readAnchors({ ...TICK, path })
    );

    // Then - the same lines, not read again
    expect(first?.size).toBe(PATHS.length);
    expect(second).toBe(first);
  });

  test("reads each person's check by the text they had", () => {
    // Given - jj's check, the bot's text naming another commit, then ann's
    const read = historyOf([
      { checked: "a" },
      { checked: "a", editor: "github-actions" },
      { checked: "ab", editor: "ann" },
    ]);
    const reader = createTickReader({
      history: {
        ...read,
        revisions: read.revisions.map((revision, index) => ({
          ...revision,
          body:
            index < 2
              ? revision.body?.replaceAll("c".repeat(40), "d".repeat(40))
              : revision.body,
        })),
      },
      repoUrl: REPO_URL,
    });

    // When - asking about both, the later first
    const later = reader.readAnchors({
      askedAt: timeOf(3),
      login: "ann",
      path: "docs/b.md",
    });
    const earlier = reader.readAnchors(TICK);

    // Then - each has its own text's commit
    expect(later?.get("docs/b.md")?.commit).toBe("d".repeat(40));
    expect(earlier?.get("docs/a.md")?.commit).toBe("c".repeat(40));
  });

  test.each<{
    /** The text saved in the check's second, after it. @example "…" */
    body: string;

    /** The table row's name. @example "someone's edit" */
    description: string;

    /** Who saved it. @example "eve" */
    editor: string;

    /** The commit read, if any. @example "cccc…" */
    expected: string | undefined;
  }>([
    {
      body: `${textOf("a")}\n${DASHBOARD_MARKER}`,
      description: "past someone's edit that lost the issue its trust",
      editor: "eve",
      expected: "c".repeat(40),
    },
    {
      body: "gone",
      description: "past the bot's text with no rows",
      editor: "github-actions",
      expected: "c".repeat(40),
    },
    {
      body: textOf("a").replaceAll("c".repeat(40), "d".repeat(40)),
      description: "the bot's newer text that keeps the box checked",
      editor: "github-actions",
      expected: "d".repeat(40),
    },
    {
      body: textOf("a").replace(/<!-- okf-head.*\n/u, ""),
      description: "nothing when the bot's newer text has no head line",
      editor: "github-actions",
      expected: undefined,
    },
  ])(
    "reads $description, saved in the same second",
    ({ body, editor, expected }) => {
      // Given - a check, and another save GitHub dates the same
      const read = historyOf([{ checked: "a" }]);
      const reader = createTickReader({
        history: {
          ...read,
          body,
          revisions: [
            {
              body,
              editedAt: TICK.askedAt,
              editor,
              isPerson: editor !== "github-actions",
            },
            ...read.revisions,
          ],
        },
        repoUrl: REPO_URL,
      });

      // When/Then - the newest text of that second that holds the check
      expect(reader.readAnchors(TICK)?.get(TICK.path)?.commit).toBe(expected);
    }
  );
});

describe("createTickReader's isListed", () => {
  test.each<{
    /** The table row's name. @example "never listed it" */
    description: string;

    /** Whether it did. @example false */
    expected: boolean;

    /** The issue. @example `history({ body: "…" })` */
    read: CommentHistory;
  }>([
    {
      description: "never listed it",
      expected: false,
      read: history({ body: textOf("", "a"), revisions: [] }),
    },
    {
      description: "opened with its box",
      expected: true,
      read: history({ body: textOf(""), revisions: [] }),
    },
    {
      description: "listed it before",
      expected: true,
      read: historyOf([
        { checked: "", editor: "github-actions", standing: "a" },
      ]),
    },
    {
      description: "had a text GitHub didn't keep",
      expected: true,
      read: history({
        body: textOf("", "a"),
        revisions: [
          {
            body: undefined,
            editedAt: timeOf(0),
            editor: "github-actions",
          },
        ],
      }),
    },
  ])("says $expected for an issue that $description", ({ expected, read }) => {
    // When/Then - whether it had a box there
    expect(
      createTickReader({ history: read, repoUrl: REPO_URL }).isListed(
        "docs/a.md"
      )
    ).toBe(expected);
  });
});
