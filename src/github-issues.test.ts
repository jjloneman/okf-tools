import { describe, expect, test } from "vitest";

import { ISSUES_ROUTE, useFakeIssues } from "#test/issues";

import { createIssuesClient } from "./github-issues.ts";

/** The current test's fake GitHub. */
const ISSUES = useFakeIssues();

/** The client under test, on the fake's repo. */
const CLIENT = createIssuesClient({
  apiUrl: "https://api.github.com",
  fetch: (input, init) => ISSUES.fetch(input, init),
  owner: "o",
  repo: "r",
  token: "test-token",
});

describe("createIssuesClient", () => {
  test("lists every page of the bot's issues, newest first, without pull requests", async () => {
    // Given - more than a page of them, a pull request among them
    for (let count = 0; count < 120; count += 1) {
      ISSUES.open({ body: "listed", isPullRequest: count === 5 });
    }

    // When - listing them
    const listed = await CLIENT.listBotIssues();

    // Then - each issue once, the newest first
    expect(
      listed.isOk && listed.value.map(({ number }) => number)
    ).toStrictEqual(
      Array.from({ length: 120 }, (_, index) => 120 - index).filter(
        (number) => number !== 6
      )
    );
  });

  test("reads an issue with no text as an empty one", async () => {
    // Given - GitHub's null for an issue opened with no text
    const empty = createIssuesClient({
      apiUrl: "https://api.github.com",
      fetch: () =>
        Promise.resolve(
          Response.json([
            {
              body: null,
              html_url: "https://github.com/o/r/issues/7",
              node_id: "I_7",
              number: 7,
              state: "closed",
              title: "Empty",
            },
          ])
        ),
      owner: "o",
      repo: "r",
      token: "test-token",
    });

    // When - listing it
    const listed = await empty.listBotIssues();

    // Then - an empty text, and closed
    expect(listed).toStrictEqual({
      isOk: true,
      value: [
        {
          body: "",
          isOpen: false,
          nodeId: "I_7",
          number: 7,
          title: "Empty",
          url: "https://github.com/o/r/issues/7",
        },
      ],
    });
  });

  test("gives GitHub's answer when issues are turned off", async () => {
    // Given - GitHub refusing an issue, as it does with issues turned off
    ISSUES.failing.set(`POST ${ISSUES_ROUTE}`, 410);

    // When - opening one
    const opened = await CLIENT.createIssue({ body: "b", title: "t" });

    // Then - a reason, not an exception
    expect(opened).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining("410") as unknown,
    });
  });
});
