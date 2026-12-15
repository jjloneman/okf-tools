import { describe, expect, test } from "vitest";

import { describeChange, describeGone } from "./source-messages.ts";

describe("describeChange", () => {
  const change = {
    at: 1_790_000_000,
    commit: { hash: "a".repeat(40), shortHash: "aaaaaaa" },
  };
  const params = {
    change,
    lastSeen: { hash: "b".repeat(40), shortHash: "bbbbbbb" },
    resource: "../src/a.ts",
    splitTargets: [],
    writtenAt: 1_780_000_000,
  };

  test.each([
    {
      description: "nothing of a split that moved nothing out",
      expected: /last re-stamp or sign-off, bbbbbbb$/u,
      splitTargets: [],
    },
    {
      description: "the modules a split moved code to",
      expected:
        /moved code from it to src\/b\.ts and src\/c\.ts, from the repo root/u,
      splitTargets: ["src/b.ts", "src/c.ts"],
    },
  ])("says $description", ({ expected, splitTargets }) => {
    // When - a commit changed the cited module
    const message = describeChange({ ...params, splitTargets });

    // Then - the message ends with where its code went, if anywhere
    expect(message).toMatch(expected);
  });

  test("says nothing of a split for uncommitted changes", () => {
    // When - the cited module has uncommitted changes
    const message = describeChange({
      ...params,
      change: { at: 0, commit: undefined },
      splitTargets: ["src/b.ts"],
    });

    // Then - only those are named
    expect(message).toContain(" has uncommitted changes since ");
    expect(message).not.toContain("a split moved");
  });
});

describe("describeGone", () => {
  test.each([
    {
      expected: "; cite where it is now, or remove the source",
      splitTargets: [],
    },
    {
      expected:
        "; a split moved its code to src/b.ts, from the repo root, so cite there each claim about that code, and remove this source",
      splitTargets: ["src/b.ts"],
    },
  ])("says $expected", ({ expected, splitTargets }) => {
    // When - the cited module is gone
    const message = describeGone({
      isFixable: false,
      renamed: undefined,
      resource: "../src/a.ts",
      splitTargets,
    });

    // Then - the message says what to cite
    expect(message).toBe(
      `source ../src/a.ts no longer exists, though git history has it${expected}`
    );
  });
});
