import { afterEach, describe, expect, test, vi } from "vitest";

import { writeReleaseStamp } from "./stamp.ts";

vi.mock(import("./stamp.ts"), () => ({
  writeReleaseStamp: vi.fn(() => "a stamp line"),
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  vi.mocked(writeReleaseStamp).mockClear();
});

describe("bin", () => {
  test("writes the stamp for the package root and prints its line", async () => {
    // Given - the console spied on
    const log = vi.spyOn(console, "log").mockImplementation(() => {
      // Silenced, since the test reads what was printed.
    });

    // When - loading the entry point
    await import("./bin.ts");

    // Then - the stamp written with the real environment, two folders up
    // from the entry, and its line printed
    expect(writeReleaseStamp).toHaveBeenCalledWith({
      env: process.env,
      packageRoot: new URL("../../", import.meta.url),
    });

    expect(log).toHaveBeenCalledWith("a stamp line");
  });
});
