import { describe, expect, test } from "vitest";

import { isPinOnlyChange, isWorkflowPath } from "./action-pins.ts";

/** A commit SHA an action is pinned to. */
const SHA = "1".repeat(40);

/** The commit SHA a bump moves it to. */
const NEW_SHA = "2".repeat(40);

/** A workflow whose one step has a line, and whose text goes on after it. */
function workflow(line: string): string {
  return [
    "name: CI",
    "on: push",
    "jobs:",
    "  build:",
    "    runs-on: ubuntu-latest",
    "    steps:",
    `      ${line}`,
    "        with:",
    "          depth: 0",
    "",
  ].join("\n");
}

describe("isWorkflowPath", () => {
  test.each([
    ".github/workflows/ci.yml",
    ".github/workflows/ci.yaml",
    "action.yml",
    "actions/setup/action.yaml",
  ])("takes %s", (filePath) => {
    // Then - GitHub reads its `uses`
    expect(isWorkflowPath(filePath)).toBe(true);
  });

  test.each([
    ".github/workflows",
    ".github/workflows/old/ci.yml",
    ".github/workflows/ci.yml.md",
    "docs/.github/workflows/ci.yml",
    "docs/transaction.yml",
    "src/a.ts",
  ])("leaves out %s", (filePath) => {
    // Then - GitHub reads no `uses` there
    expect(isWorkflowPath(filePath)).toBe(false);
  });
});

describe("isPinOnlyChange", () => {
  test.each([
    {
      after: `- uses: actions/checkout@${NEW_SHA} # v7.1.0`,
      before: `- uses: actions/checkout@${SHA} # v7.0.1`,
      description: "a SHA and its comment in the same major",
    },
    {
      after: `- uses: actions/checkout@${SHA} # v7.0.1`,
      before: `- uses: actions/checkout@${NEW_SHA} # v7.1.0`,
      description: "a pin moved back in the same major",
    },
    {
      after: `- uses: a/kit/actions/setup@${NEW_SHA} # setup@0.2.1`,
      before: `- uses: a/kit/actions/setup@${SHA} # setup@0.2.0`,
      description: "a named 0.x version's patch",
    },
    {
      after: `- uses: a/kit/actions/setup@${NEW_SHA} # @a/setup@v1.3.0`,
      before: `- uses: a/kit/actions/setup@${SHA} # @a/setup@v1.2.0`,
      description: "a scoped name's minor",
    },
    {
      after: `- uses: actions/checkout@${NEW_SHA} # v7`,
      before: `- uses: actions/checkout@${SHA} # v7`,
      description: "a SHA whose comment names only the major",
    },
    {
      after: `- uses: actions/checkout@${SHA} # v7.0.1`,
      before: `- uses: actions/checkout@${SHA} # v7`,
      description: "a comment that gives the version in full",
    },
    {
      after: "- uses: actions/checkout@v7.1.0",
      before: "- uses: actions/checkout@v7.0.1",
      description: "a tag in the same major",
    },
    {
      after: "- uses: actions/checkout@v7.1",
      before: "- uses: actions/checkout@v7.0",
      description: "a tag with two numbers in the same major",
    },
    {
      after: "- uses: actions/checkout@v7.1.0 # zizmor: ignore[x]",
      before: "- uses: actions/checkout@v7.0.1 # zizmor: ignore[x]",
      description: "a tag beside the same comment",
    },
    {
      after: `- uses: "actions/checkout@${NEW_SHA}" # v7.1.0`,
      before: `- uses: "actions/checkout@${SHA}" # v7.0.1`,
      description: "a quoted pin",
    },
    {
      after: `- uses: actions/checkout@${NEW_SHA} # v7.1.0\r`,
      before: `- uses: actions/checkout@${SHA} # v7.0.1\r`,
      description: "a line that ends with CRLF",
    },
    {
      after: `- uses: actions/checkout@${"2".repeat(64)} # v7.1.0`,
      before: `- uses: actions/checkout@${"1".repeat(64)} # v7.0.1`,
      description: "a SHA-256 commit",
    },
    {
      after: `- uses: actions/checkout@${SHA} # v7.0.1`,
      before: `- uses: actions/checkout@${SHA} # v7.0.1`,
      description: "nothing",
    },
  ])("passes $description", ({ after, before }) => {
    // When - comparing the two workflows
    const isPinOnly = isPinOnlyChange({
      after: workflow(after),
      before: workflow(before),
    });

    // Then - nothing a record says of it can have changed
    expect(isPinOnly).toBe(true);
  });

  test.each([
    {
      after: `- uses: actions/checkout@${NEW_SHA} # v8.0.0`,
      before: `- uses: actions/checkout@${SHA} # v7.0.1`,
      description: "a new major",
    },
    {
      after: `- uses: a/kit/actions/setup@${NEW_SHA} # setup@0.3.0`,
      before: `- uses: a/kit/actions/setup@${SHA} # setup@0.2.0`,
      description: "a 0.x minor",
    },
    {
      after: `- uses: a/b@${NEW_SHA} # v0.0.4`,
      before: `- uses: a/b@${SHA} # v0.0.3`,
      description: "a 0.0.x patch",
    },
    {
      after: `- uses: a/b@${NEW_SHA} # v0`,
      before: `- uses: a/b@${SHA} # v0`,
      description: "a SHA whose comment says only 0",
    },
    {
      after: `- uses: actions/checkout@${NEW_SHA} # v7.0.1`,
      before: `- uses: actions/checkout@${SHA} # v7.0.1`,
      description: "another commit under the same whole version",
    },
    {
      after: `- uses: actions/checkout@${NEW_SHA}`,
      before: `- uses: actions/checkout@${SHA}`,
      description: "a SHA with no comment",
    },
    {
      after: `- uses: actions/checkout@${SHA}`,
      before: `- uses: actions/checkout@${SHA} # v7.0.1`,
      description: "a comment taken out",
    },
    {
      after: `- uses: actions/checkout@${NEW_SHA} # v7.1.0-beta.1`,
      before: `- uses: actions/checkout@${SHA} # v7.0.1`,
      description: "a prerelease",
    },
    {
      after: `- uses: actions/checkout@${NEW_SHA} # v7.1.0, see the docs`,
      before: `- uses: actions/checkout@${SHA} # v7.0.1, see the docs`,
      description: "a comment that says more than the version",
    },
    {
      after: `- uses: a/kit/actions/setup@${NEW_SHA} # pack@1.1.0`,
      before: `- uses: a/kit/actions/setup@${SHA} # setup@1.0.0`,
      description: "a comment that names something else",
    },
    {
      after: "- uses: actions/checkout@v7",
      before: "- uses: actions/checkout@v7.0.1",
      description: "a whole tag changed to its major's",
    },
    {
      after: "- uses: actions/checkout@v7.0.1",
      before: "- uses: actions/checkout@v7",
      description: "a major's tag changed to a whole one",
    },
    {
      after: "- uses: actions/checkout@release",
      before: "- uses: actions/checkout@main",
      description: "a branch",
    },
    {
      after: "- uses: actions/checkout@v7.0.1",
      before: `- uses: actions/checkout@${SHA} # v7.0.1`,
      description: "a SHA changed to a tag",
    },
    {
      after: `- uses: actions/checkout@${SHA} # v7.0.1`,
      before: "- uses: actions/checkout@v7.0.1",
      description: "a tag changed to a SHA",
    },
    {
      after: "- uses: actions/checkout@v7.1.0",
      before: "- uses: actions/checkout@v7.0.1 # zizmor: ignore[x]",
      description: "a tag whose comment was taken out",
    },
    {
      after: `- uses: actions/cache@${NEW_SHA} # v7.1.0`,
      before: `- uses: actions/checkout@${SHA} # v7.0.1`,
      description: "another action",
    },
    {
      after: `- uses: 'actions/checkout@${NEW_SHA}' # v7.1.0`,
      before: `- uses: "actions/checkout@${SHA}" # v7.0.1`,
      description: "other quotes",
    },
    {
      after: "- uses: ./actions/b",
      before: "- uses: ./actions/a",
      description: "a local action",
    },
    {
      after: `- run: make # ${NEW_SHA}`,
      before: `- uses: actions/checkout@${SHA} # v7.0.1`,
      description: "a step that runs a script instead",
    },
    {
      after: `- uses: actions/checkout@${NEW_SHA} # v7.1.0\n        id: b`,
      before: `- uses: actions/checkout@${SHA} # v7.0.1`,
      description: "a pin beside a new line",
    },
    {
      after: `- uses: actions/checkout@${NEW_SHA} # v7.1.0\n        id: b`,
      before: `- uses: actions/checkout@${SHA} # v7.0.1\n        id: a`,
      description: "a pin beside a changed line",
    },
  ])("counts $description", ({ after, before }) => {
    // When - comparing the two workflows
    const isPinOnly = isPinOnlyChange({
      after: workflow(after),
      before: workflow(before),
    });

    // Then - it may have made a record wrong
    expect(isPinOnly).toBe(false);
  });

  test.each([
    {
      description: "a reusable workflow a job calls",
      expected: true,
      text: "jobs:\n  check:\n    uses: a/b/.github/workflows/c.yml@v1.0.0\n",
    },
    {
      description: "a composite action's step",
      expected: true,
      text: "runs:\n  using: composite\n  steps:\n    - name: A\n      uses: a/b@v1.0.0\n",
    },
    {
      description: "a script that writes a workflow",
      expected: false,
      text: "jobs:\n  a:\n    steps:\n      - run: |\n          uses: a/b@v1.0.0\n",
    },
    {
      description: "an input named uses",
      expected: false,
      text: "jobs:\n  a:\n    steps:\n      - with:\n          uses: a/b@v1.0.0\n",
    },
    {
      description: "a step that isn't a mapping beside one that is",
      expected: true,
      text: "jobs:\n  a:\n    steps:\n      - text\n      - uses: a/b@v1.0.0\n",
    },
    {
      description: "a step written in braces on one line",
      expected: false,
      text: "jobs:\n  a:\n    steps:\n      - { uses: a/b@v1.0.0 }\n",
    },
    {
      description: "a file that isn't valid YAML",
      expected: false,
      text: "a: [\njobs:\n  a:\n    uses: a/b@v1.0.0\n",
    },
  ])("reads $description as $expected", ({ expected, text }) => {
    // When - bumping the pin it holds within its major
    const isPinOnly = isPinOnlyChange({
      after: text.replace("v1.0.0", "v1.1.0"),
      before: text,
    });

    // Then - only a job's or a step's own `uses` is a pin
    expect(isPinOnly).toBe(expected);
  });
});
