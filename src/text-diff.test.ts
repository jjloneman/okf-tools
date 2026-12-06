import { describe, expect, test } from "vitest";

import { formatDiff, printPreviews } from "./text-diff.ts";

describe("formatDiff", () => {
  test.each([
    {
      after: "a\nx\nc\n",
      before: "a\nb\nc\n",
      description: "a changed line",
      expected: ["@@ -2 +2 @@", "-b", "+x"],
    },
    {
      after: "x\na\n",
      before: "a\n",
      description: "a line added at the top",
      expected: ["@@ -0,0 +1 @@", "+x"],
    },
    {
      after: "a\n",
      before: "a\nb\nc\n",
      description: "lines removed at the end",
      expected: ["@@ -2,2 +1,0 @@", "-b", "-c"],
    },
    {
      after: "x\r\nb\r\ny\r\nz\r\n",
      before: "a\r\nb\r\nc\r\n",
      description: "two hunks, with CRLF line breaks",
      expected: ["@@ -1 +1 @@", "-a", "+x", "@@ -3 +3,2 @@", "-c", "+y", "+z"],
    },
    {
      after: "a\n",
      before: "",
      description: "a file that was empty",
      expected: ["@@ -0,0 +1 @@", "+a"],
    },
    {
      after: "a\nb\n",
      before: "a\n",
      description: "a line added at the end",
      expected: ["@@ -1,0 +2 @@", "+b"],
    },
    {
      after: "x\ny\n",
      before: "a\nb\n",
      description: "every line replaced",
      expected: ["@@ -1,2 +1,2 @@", "-a", "-b", "+x", "+y"],
    },
    {
      after: "a\n",
      before: "a\n",
      description: "no change",
      expected: [],
    },
  ])("prints $description", ({ after, before, expected }) => {
    // Given/When - diffing two texts
    const diff = formatDiff({ after, before, filePath: "docs/a.md" });

    // Then - the headers, then each hunk with no context
    expect(diff).toBe(
      ["--- a/docs/a.md", "+++ b/docs/a.md", ...expected].join("\n")
    );
  });

  test("starts a new file from /dev/null", () => {
    // Given/When - diffing a new file
    const diff = formatDiff({
      after: "a\n",
      before: "",
      filePath: "docs/a.md",
      isNew: true,
    });

    // Then - no old side
    expect(diff).toBe(
      ["--- /dev/null", "+++ b/docs/a.md", "@@ -0,0 +1 @@", "+a"].join("\n")
    );
  });
});

describe("printPreviews", () => {
  test.each([
    {
      description: "a changed line as its diff",
      expected: ["--- a/a.md", "+++ b/a.md", "@@ -1 +1 @@", "-a", "+b"],
      originalText: "a\n",
      text: "b\n",
    },
    {
      description: "a change to line breaks alone in words",
      expected: ["--- a/a.md", "+++ b/a.md", "(only line breaks change)"],
      originalText: "a\r\n",
      text: "a\n",
    },
    {
      description: "an unchanged file as no change",
      expected: ["--- a/a.md", "+++ b/a.md", "(no change)"],
      originalText: "a\n",
      text: "a\n",
    },
    {
      description: "a control character as a space",
      expected: ["--- a/a.md", "+++ b/a.md", "@@ -1 +1 @@", "-a", "+b c"],
      originalText: "a\n",
      text: "b\u001Bc\n",
    },
  ])("prints $description", ({ expected, originalText, text }) => {
    // Given - somewhere to print
    const lines: string[] = [];

    // When - previewing one file
    printPreviews({
      files: [{ filePath: "a.md", originalText, text }],
      say: (message) => lines.push(message),
    });

    // Then - one message holding the whole diff
    expect(lines).toStrictEqual([expected.join("\n")]);
  });
});
