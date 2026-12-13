import { describe, expect, test } from "vitest";

import {
  joinLogins,
  readWaitingHeading,
  readWaitingLogins,
  wordHeading,
  wordSteps,
  wordWaiting,
} from "./sign-off-comment-steps.ts";

describe("joinLogins", () => {
  test.each([
    { description: "none", expected: undefined, logins: [] },
    { description: "one", expected: "`jj`", logins: ["jj"] },
    { description: "two", expected: "`jj` or `ann`", logins: ["jj", "ann"] },
    {
      description: "three",
      expected: "`jj`, `ann` or `bo`",
      logins: ["jj", "ann", "bo"],
    },
  ])("joins $description", ({ expected, logins }) => {
    // When/Then - each as code, the last after "or"
    expect(joinLogins(logins)).toBe(expected);
  });
});

describe("wordHeading", () => {
  test.each([
    { expected: "## 📝 Draft records", waiting: 0 },
    { expected: "## 📝 1 draft to verify", waiting: 1 },
    { expected: "## 📝 12 drafts to verify", waiting: 12 },
  ])("words $waiting waiting as $expected", ({ expected, waiting }) => {
    // When/Then - the heading, which reads back as its count
    expect(wordHeading(waiting)).toBe(expected);

    expect(readWaitingHeading(expected)).toBe(
      waiting === 0 ? undefined : waiting
    );
  });
});

describe("readWaitingLogins", () => {
  test.each([
    {
      description: "the signers a line names",
      expected: "`jj` or `ann`",
      isBlocked: false,
      logins: "`jj` or `ann`",
    },
    {
      description: "none from a line that names none",
      expected: undefined,
      isBlocked: true,
      logins: undefined,
    },
  ])("reads $description", ({ expected, isBlocked, logins }) => {
    // Given - the line for two drafts
    const text = wordWaiting({ isBlocked, logins, waiting: 2 });

    // When/Then - the logins it was written with
    expect(readWaitingLogins({ isBlocked, text, waiting: 2 })).toBe(expected);
  });

  test.each([
    {
      description: "a line for another count",
      text: wordWaiting({ isBlocked: false, logins: "`jj`", waiting: 1 }),
    },
    {
      description: "a line someone reworded",
      text: "`jj` needs to verify them, soon.",
    },
  ])("reads nothing from $description", ({ text }) => {
    // When/Then - not this module's line for two drafts
    expect(readWaitingLogins({ isBlocked: false, text, waiting: 2 })).toBe(
      false
    );
  });
});

describe("wordSteps, with records to verify again", () => {
  test.each([
    {
      description: "renewals alone, with no way to leave a draft",
      expected: [
        "**Verifying says you read it and it's right.** It adds your name to the record in a commit on this branch.",
        "- **For some records,** put their paths in place of `all`, split by commas.",
      ],
      missing: ["/okf leave-draft all"],
      renewals: 1,
      signable: 1,
    },
    {
      description: "one draft beside a renewal",
      expected: [
        "**Verifying says you read them and they're right.** It adds your name to each record in a commit on this branch.",
        "**To merge the draft as a draft on purpose,** post this, with why on the next lines:",
      ],
      missing: [],
      renewals: 1,
      signable: 2,
    },
    {
      description: "two drafts beside a renewal",
      expected: [
        "**To merge the drafts as drafts on purpose,** post this, with why on the next lines:",
      ],
      missing: [],
      renewals: 1,
      signable: 3,
    },
  ])("words $description", ({ expected, missing, renewals, signable }) => {
    // When - wording the steps
    const steps = wordSteps({
      hasCheckbox: false,
      isBlocked: false,
      logins: "`jj`",
      renewals,
      signable,
    });

    // Then - the lines it should hold, and none it shouldn't
    expect(steps).toStrictEqual(expect.arrayContaining(expected));
    expect(steps.filter((line) => missing.includes(line))).toStrictEqual([]);
  });
});
