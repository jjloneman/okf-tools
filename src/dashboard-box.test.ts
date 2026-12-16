import { describe, expect, test } from "vitest";

import {
  encodeLinkPath,
  formatBox,
  formatRowName,
  isBoxToggle,
  readBoxes,
} from "./dashboard-box.ts";

/** Write a whole row for a record, titled "A" unless given. */
function rowOf(params: {
  /** Whether it's checked. @example true */
  isTicked: boolean;

  /** The record. @example "docs/a.md" */
  path: string;

  /** Its title, or `undefined` for none. @example "A" */
  title?: string | undefined;
}): string {
  const { isTicked, path } = params;
  const title = "title" in params ? params.title : "A";
  const url = `https://github.com/o/r/blob/e8da/${encodeLinkPath(path)}`;

  return `${formatBox({ isTicked, path })}${formatRowName({ path, title, url })} · not verified.`;
}

/** A row whose box is unchecked, and the same one checked. */
const ROW = rowOf({ isTicked: false, path: "docs/a.md" });

/** The same row, checked. */
const TICKED_ROW = rowOf({ isTicked: true, path: "docs/a.md" });

describe("formatBox", () => {
  test.each([
    { path: "docs/a b.md" },
    { path: "docs/a--b.md" },
    { path: "docs/-->.md" },
    { path: "docs/é%20.md" },
    { path: "docs/a (1).md" },
    { path: "docs/[a]`b.md" },
  ])("writes $path so it's read back, in one hidden comment", ({ path }) => {
    // When - writing its box, and its row with a title and without
    const box = formatBox({ isTicked: true, path });
    const titled = rowOf({ isTicked: true, path, title: String.raw`\[A\](b)` });
    const untitled = rowOf({ isTicked: true, path, title: undefined });

    // Then - the same path, with the comment ended once
    expect([...readBoxes(titled)]).toStrictEqual([[path, true]]);
    expect([...readBoxes(untitled)]).toStrictEqual([[path, true]]);
    expect(box.split("--")).toHaveLength(3);
  });
});

describe("readBoxes", () => {
  test.each([
    { description: "a box with no record", line: "- [x] A" },
    { description: "an indented box", line: `  ${TICKED_ROW}` },
    { description: "text before the box", line: `A ${TICKED_ROW}` },
    {
      description: "a path that isn't percent-encoding",
      line: TICKED_ROW.replace("docs%2Fa.md", "%E0%A4%A"),
    },
    {
      description: "a row that names nothing",
      line: `${formatBox({ isTicked: true, path: "docs/a.md" })}A`,
    },
    {
      description: "a row that shows another record",
      line: TICKED_ROW.replace("docs%2Fa.md", "docs%2Fb.md"),
    },
    {
      description: "a row that links another record",
      line: TICKED_ROW.replace("/docs/a.md)", "/docs/b.md)"),
    },
    {
      description: "a row whose path is another record's",
      line: TICKED_ROW.replace("`docs/a.md`", "`docs/b.md`"),
    },
    {
      description: "a row with no link",
      line: TICKED_ROW.replace(/\(https\S+\)/u, ""),
    },
  ])("skips $description", ({ line }) => {
    // When/Then - no box
    expect(readBoxes(line).size).toBe(0);
  });

  test("reads a box checked by hand with a capital", () => {
    // When/Then - checked
    expect(readBoxes(TICKED_ROW.replace("[x]", "[X]")).get("docs/a.md")).toBe(
      true
    );
  });
});

describe("isBoxToggle", () => {
  test.each([
    { after: TICKED_ROW, description: "a box checked", expected: true },
    { after: ROW, description: "nothing changed", expected: true },
    {
      after: `A\r\n${TICKED_ROW}\r\n`,
      before: `A\n${ROW}\n`,
      description: "a box checked, saved with other line breaks",
      expected: true,
    },
    { after: `${TICKED_ROW}!`, description: "its row too", expected: false },
    {
      after: TICKED_ROW.replace("a.md", "b.md"),
      description: "the record it names too",
      expected: false,
    },
    {
      after: `${TICKED_ROW}\n<!-- okf-draft: x -->`,
      description: "a line added too",
      expected: false,
    },
  ])("says $expected for $description", ({ after, before = ROW, expected }) => {
    // When/Then - whether only a box changed
    expect(isBoxToggle({ after, before })).toBe(expected);
  });
});
