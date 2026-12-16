import { describe, expect, test } from "vitest";

import { parseDashboardArgs } from "./dashboard.ts";

describe("parseDashboardArgs", () => {
  test.each([
    { args: [], hasBoxes: false, isDryRun: false },
    { args: ["--checkbox"], hasBoxes: true, isDryRun: false },
    { args: ["--dry-run"], hasBoxes: false, isDryRun: true },
  ])("reads $args", ({ args, hasBoxes, isDryRun }) => {
    // When/Then - whether to add boxes, and to write
    expect(parseDashboardArgs(args)).toStrictEqual({
      kind: "options",
      options: { hasBoxes, isDryRun },
    });
  });

  test("asks for help with --help", () => {
    // When/Then - help
    expect(parseDashboardArgs(["--help"])).toStrictEqual({ kind: "help" });
  });

  test("refuses a path, since it lists every bundle", () => {
    // When/Then - why
    expect(parseDashboardArgs(["docs/a.md"])).toStrictEqual({
      kind: "invalid",
      message: "okf dashboard takes no paths, but was given docs/a.md.",
    });
  });
});
