import { describe, expect, test, vi } from "vitest";

import { run } from "./cli.ts";
import { EXIT_CODES } from "./exit-codes.ts";

// Stands in for a command's code that fails to load, as a broken install's.
vi.mock(import("./cli/merge-driver.ts"), () => {
  throw new Error("Cannot find module './merge-driver.js'");
});

describe("run when a command's code fails to load", () => {
  test("prints why and exits 1 rather than throwing", async () => {
    // Given - the lines run prints
    const errors: string[] = [];

    vi.spyOn(console, "error").mockImplementation((line: string) =>
      errors.push(line)
    );

    // When - running the command whose code won't load
    const code = await run({
      args: ["merge-driver", "--help"],
      cwd: "/",
      isInteractive: false,
      program: "okf",
    });

    // Then - an error line under okf's prefix that says why, and a failure
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toMatch(/^\[okf\] Couldn't run the command: \S/u);
  });
});
