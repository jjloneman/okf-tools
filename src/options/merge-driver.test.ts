import { describe, expect, test } from "vitest";

import { parseMergeDriverArgs } from "./merge-driver.ts";

describe("parseMergeDriverArgs", () => {
  test("reads the files git passes, with git's defaults", () => {
    // When/Then - the four files, labels and marker size by default
    expect(parseMergeDriverArgs(["o", "a", "b", "docs/a.md"])).toStrictEqual({
      kind: "options",
      options: {
        basePath: "o",
        labels: { base: "base", ours: "ours", theirs: "theirs" },
        markerSize: 7,
        oursPath: "a",
        recordPath: "docs/a.md",
        theirsPath: "b",
      },
    });
  });

  test("reads the marker size and labels", () => {
    // Given - every flag git's placeholders fill
    const args = [
      "--marker-size",
      "9",
      "--base-label",
      "merged common ancestors",
      "--ours-label",
      "HEAD",
      "--theirs-label",
      "main",
      "o",
      "a",
      "b",
      "docs/a.md",
    ];

    // When/Then - each as given
    expect(parseMergeDriverArgs(args)).toMatchObject({
      kind: "options",
      options: {
        labels: {
          base: "merged common ancestors",
          ours: "HEAD",
          theirs: "main",
        },
        markerSize: 9,
      },
    });
  });

  test("reads a label that starts with a dash, and files after --", () => {
    // Given - a patch subject as their label, as git am -3 passes it
    const args = ["--theirs-label=- fix typo", "--", "-o", "a", "b", "p"];

    // When/Then - the label, and the files as files
    expect(parseMergeDriverArgs(args)).toMatchObject({
      kind: "options",
      options: { basePath: "-o", labels: { theirs: "- fix typo" } },
    });
  });

  test.each([
    { args: ["--help"], description: "--help" },
    { args: ["-h", "--yes"], description: "-h beside a flag it doesn't take" },
  ])("asks for help with $description", ({ args }) => {
    // When/Then - help, whatever else was passed
    expect(parseMergeDriverArgs(args)).toStrictEqual({ kind: "help" });
  });

  test.each([
    {
      args: ["o", "a", "b"],
      description: "three files and no path",
      message: "Name the base, ours and theirs files, then the path.",
    },
    {
      args: ["o", "a", "b", "p", "q"],
      description: "five arguments",
      message: "Name the base, ours and theirs files, then the path.",
    },
    {
      args: ["--marker-size", "0", "o", "a", "b", "p"],
      description: "a marker size of 0",
      message: "--marker-size takes a whole number above 0.",
    },
    {
      args: ["--marker-size", "7.5", "o", "a", "b", "p"],
      description: "a marker size that isn't whole",
      message: "--marker-size takes a whole number above 0.",
    },
    {
      args: ["--marker-size=1e1", "o", "a", "b", "p"],
      description: "a marker size in exponent form",
      message: "--marker-size takes a whole number above 0.",
    },
    {
      args: ["--yes", "o", "a", "b", "p"],
      description: "a flag it doesn't take",
      message: expect.stringContaining("--yes") as unknown,
    },
  ])("rejects $description", ({ args, message }) => {
    // When/Then - a usage error saying why
    expect(parseMergeDriverArgs(args)).toStrictEqual({
      kind: "invalid",
      message,
    });
  });
});
