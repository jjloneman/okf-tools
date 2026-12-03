import { describe, expect, test } from "vitest";

import { toGitBlobId } from "./github-contents.ts";

describe("toGitBlobId", () => {
  test.each([
    {
      description: "a line",
      expected: "78981922613b2afb6025042ff6bd878ac1994e85",
      text: "a\n",
    },
    {
      description: "nothing",
      expected: "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391",
      text: "",
    },
  ])("names $description as git hash-object does", ({ expected, text }) => {
    // When/Then - git's blob ID
    expect(toGitBlobId(Buffer.from(text))).toBe(expected);
  });
});
