import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

import { A_LINE, checkboxBodyOf, HEAD_LINE } from "#test/sign-off-lines";

import {
  DRAFTS_LABEL,
  formatCheckboxLine,
  isCheckboxTick,
  isCheckboxToggle,
  readTicked,
} from "./sign-off-checkbox.ts";
import { MARKER } from "./sign-off-comment-text.ts";

/** The comment's text with the checkbox unticked. */
const UNTICKED = checkboxBodyOf({
  isTicked: false,
  lines: [A_LINE, HEAD_LINE],
});

/** The comment's text with the checkbox ticked. */
const TICKED = checkboxBodyOf({ isTicked: true, lines: [A_LINE, HEAD_LINE] });

describe("formatCheckboxLine", () => {
  test.each([
    {
      description: "unticked",
      expected:
        '- [ ] **Verify every record marked "not verified" or "verify again"**',
      isTicked: false,
    },
    {
      description: "ticked",
      expected:
        '- [x] **Verify every record marked "not verified" or "verify again"**',
      isTicked: true,
    },
  ])("writes the checkbox $description", ({ expected, isTicked }) => {
    // When/Then - the line, as GitHub's web page ticks it
    expect(formatCheckboxLine(isTicked)).toBe(expected);
  });
});

describe("okf-sign-off.yml's job if", () => {
  /** The workflow's text, each run of whitespace as one space. */
  const WORKFLOW = readFileSync(
    new URL("../.github/workflows/okf-sign-off.yml", import.meta.url),
    "utf8"
  ).replaceAll(/\s+/gu, " ");

  test.each([
    { description: "the ticked checkbox", text: formatCheckboxLine(true) },
    {
      description: "the box an older okf-check wrote, ticked",
      text: `- [x] ${DRAFTS_LABEL}`,
    },
    { description: "the sign-off comment's marker", text: MARKER },
  ])("starts for an edit whose comment holds $description", ({ text }) => {
    // Then - the same text, whole, in a `contains` of the `if`
    expect(WORKFLOW).toContain(
      `contains(github.event.comment.body, '${text}')`
    );
  });
});

describe("isCheckboxToggle", () => {
  test.each([
    {
      after: UNTICKED,
      before: UNTICKED,
      description: "the same text",
      isToggle: true,
    },
    { after: TICKED, before: UNTICKED, description: "a tick", isToggle: true },
    {
      after: UNTICKED,
      before: TICKED,
      description: "an untick",
      isToggle: true,
    },
    {
      after: TICKED.replace("[x]", "[X]"),
      before: UNTICKED,
      description: "a tick with a capital X",
      isToggle: true,
    },
    {
      after: TICKED.replace("## 📝", "## ✅"),
      before: UNTICKED,
      description: "a tick and another change",
      isToggle: false,
    },
    {
      after: UNTICKED.replace("aaaa", "bbbb"),
      before: UNTICKED,
      description: "a change to a hidden line",
      isToggle: false,
    },
    {
      after: UNTICKED.replace("- [ ] **Verify", "- [x] **Verify").replace(
        'again"**',
        'again" now**'
      ),
      before: UNTICKED,
      description: "a tick of a box that says something else",
      isToggle: false,
    },
    {
      after: UNTICKED.replace(
        formatCheckboxLine(false),
        "- [x] **Sign off every record listed as ready**"
      ),
      before: UNTICKED.replace(
        formatCheckboxLine(false),
        "- [ ] **Sign off every record listed as ready**"
      ),
      description: "a tick of the box an older okf-check worded",
      isToggle: true,
    },
    {
      after: UNTICKED.replace(
        formatCheckboxLine(false),
        '- [x] **Verify every draft marked "not verified"**'
      ),
      before: UNTICKED.replace(
        formatCheckboxLine(false),
        '- [ ] **Verify every draft marked "not verified"**'
      ),
      description: "a tick of the box that verified drafts alone",
      isToggle: true,
    },
    {
      after: TICKED,
      before: UNTICKED.replace(
        formatCheckboxLine(false),
        "- [ ] **Sign off every record listed as ready**"
      ),
      description: "a swap of the older box for the new one, ticked",
      isToggle: false,
    },
    {
      after: `${UNTICKED}\n- [x] Another box`,
      before: `${UNTICKED}\n- [ ] Another box`,
      description: "a tick of another box",
      isToggle: false,
    },
    {
      after: TICKED.replaceAll("\n", "\r\n"),
      before: UNTICKED,
      description: "a tick that rewrites the line endings",
      isToggle: false,
    },
  ])("says whether $description is a toggle", ({ after, before, isToggle }) => {
    // When/Then - the verdict
    expect(isCheckboxToggle({ after, before })).toBe(isToggle);
  });
});

describe("isCheckboxTick", () => {
  test.each([
    { after: TICKED, before: UNTICKED, description: "a tick", isTick: true },
    {
      after: UNTICKED,
      before: TICKED,
      description: "an untick",
      isTick: false,
    },
    {
      after: TICKED,
      before: TICKED,
      description: "an edit of a ticked box",
      isTick: false,
    },
    {
      after: `${TICKED}\nmore`,
      before: UNTICKED,
      description: "a tick and another change",
      isTick: false,
    },
  ])("says whether $description is a tick", ({ after, before, isTick }) => {
    // When/Then - the verdict
    expect(isCheckboxTick({ after, before })).toBe(isTick);
  });
});

describe("readTicked", () => {
  test.each([
    { description: "ticked", expected: true, text: TICKED },
    { description: "unticked", expected: false, text: UNTICKED },
    {
      description: "with no checkbox",
      expected: undefined,
      text: "## 📝 Draft records\n\n- [x] Something else",
    },
  ])("reads a text $description", ({ expected, text }) => {
    // When/Then - whether its checkbox is ticked
    expect(readTicked(text)).toBe(expected);
  });
});
