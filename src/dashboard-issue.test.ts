import { describe, expect, test } from "vitest";

import { edit, history } from "#test/comment-history";

import type { BotIssue } from "./github-issues.ts";
import type { CommentHistory } from "./sign-off-history.ts";

import { findDashboards, planDashboard } from "./dashboard-issue.ts";
import { DASHBOARD_MARKER, DASHBOARD_TITLE } from "./dashboard-text.ts";

/** The text the issue holds. */
const BODY = `a row\n${DASHBOARD_MARKER}`;

/** The text it would hold instead. */
const NEXT = `another row\n${DASHBOARD_MARKER}`;

/** The issue's history, never edited unless given. */
function dashboard(params: Partial<CommentHistory>): CommentHistory {
  return history({ body: BODY, ...params });
}

/** A history of so many revisions by the bot. */
function edited(count: number): CommentHistory {
  return dashboard({
    revisions: Array.from({ length: count }, () =>
      edit({ at: "2026-12-15T10:00:00Z", body: BODY })
    ),
  });
}

/** An issue the bot opened, open and holding `BODY` unless given. */
function issue(params: Partial<BotIssue>): BotIssue {
  return {
    body: BODY,
    isOpen: true,
    nodeId: "I_1",
    number: 1,
    title: DASHBOARD_TITLE,
    url: "https://github.com/o/r/issues/1",
    ...params,
  };
}

describe("findDashboards", () => {
  test("gives the marked issues, then the open ones an edit unmarked", () => {
    // Given - two marked issues, one renamed, and an unmarked one between
    const newest = issue({ number: 3 });
    const unmarked = issue({ body: `${BODY}\nmy note`, number: 2 });
    const oldest = issue({ number: 1, title: "Mine now" });

    // When - looking for the dashboard
    const found = findDashboards([newest, unmarked, oldest]);

    // Then - the marked ones first, each group in the order given
    expect(found).toStrictEqual([newest, oldest, unmarked]);
  });

  test.each([
    { description: "the bot's other issue", given: { title: "Release" } },
    { description: "one a run retired", given: { isOpen: false } },
  ])("leaves out $description", ({ given }) => {
    // Given - an issue with no marker

    // When - looking for the dashboard
    const found = findDashboards([issue({ body: "", ...given })]);

    // Then - none
    expect(found).toStrictEqual([]);
  });
});

describe("planDashboard", () => {
  test.each([
    { expected: "create", isEmpty: false, when: "a record waits" },
    { expected: "none", isEmpty: true, when: "nothing waits" },
  ])("with no issue, plans $expected when $when", ({ expected, isEmpty }) => {
    // When/Then - the first issue, or nothing
    expect(
      planDashboard({
        body: BODY,
        current: undefined,
        hasTicks: false,
        isEmpty,
      })
    ).toBe(expected);
  });

  test.each([
    {
      body: NEXT,
      description: "its list changed",
      expected: "update",
      isEmpty: false,
      isOpen: true,
    },
    {
      body: BODY,
      description: "its list is the same",
      expected: "none",
      isEmpty: false,
      isOpen: true,
    },
    {
      body: BODY,
      description: "its list is the same and someone closed it",
      expected: "none",
      isEmpty: false,
      isOpen: false,
    },
    {
      body: NEXT,
      description: "its list changed and someone closed it",
      expected: "update",
      isEmpty: false,
      isOpen: false,
    },
    {
      body: NEXT,
      description: "its list emptied",
      expected: "update",
      isEmpty: true,
      isOpen: true,
    },
    {
      body: BODY,
      description: "it already says nothing waits",
      expected: "none",
      isEmpty: true,
      isOpen: false,
    },
    {
      body: BODY,
      description: "it says nothing waits and someone reopened it",
      expected: "update",
      isEmpty: true,
      isOpen: true,
    },
  ])(
    "plans $expected when $description",
    ({ body, expected, isEmpty, isOpen }) => {
      // When - planning for an issue only the bot wrote in
      const plan = planDashboard({
        body,
        current: { history: dashboard({}), issue: issue({ isOpen }) },
        hasTicks: false,
        isEmpty,
      });

      // Then - what to do with it
      expect(plan).toBe(expected);
    }
  );

  test.each([
    { expected: "replace", isEmpty: false },
    { expected: "retire", isEmpty: true },
  ])("plans $expected for one a person edited", ({ expected, isEmpty }) => {
    // Given - a person's edit, whose text is the one the run would write
    const current = {
      history: dashboard({
        revisions: [
          edit({ at: "2026-12-15T11:00:00Z", body: BODY, editor: "ann" }),
          edit({ at: "2026-12-15T10:00:00Z", body: NEXT }),
        ],
      }),
      issue: issue({}),
    };

    // When/Then - never an edit of it
    expect(
      planDashboard({ body: BODY, current, hasTicks: false, isEmpty })
    ).toBe(expected);
  });

  test.each([
    { count: 99, expected: "update", hasTicks: false, isEmpty: false },
    { count: 100, expected: "replace", hasTicks: false, isEmpty: false },
    { count: 100, expected: "update", hasTicks: true, isEmpty: false },
    { count: 100, expected: "retire", hasTicks: false, isEmpty: true },
  ])(
    "plans $expected after $count revisions, a box checked: $hasTicks",
    ({ count, expected, hasTicks, isEmpty }) => {
      // When/Then - a new issue once its history is long
      expect(
        planDashboard({
          body: NEXT,
          current: { history: edited(count), issue: issue({}) },
          hasTicks,
          isEmpty,
        })
      ).toBe(expected);
    }
  );
});
