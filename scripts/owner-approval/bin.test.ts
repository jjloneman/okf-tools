import { afterEach, describe, expect, test, vi } from "vitest";

import { type Printer, runOwnerApproval } from "./run.ts";

vi.mock(import("./run.ts"), () => ({
  OWNER: { id: 1, login: "owner" },
  runOwnerApproval: vi.fn(
    ({
      printer,
    }: {
      /**
       * The printer the check writes its lines to.
       *
       * @example `{ error: vi.fn(), info: vi.fn() }`
       */
      printer: Printer;
    }) => {
      printer.error("an error line");
      printer.info("an info line");

      return Promise.resolve(1);
    }
  ),
}));

afterEach(() => {
  process.exitCode = undefined;
  vi.restoreAllMocks();
  vi.resetModules();
  vi.mocked(runOwnerApproval).mockClear();
});

describe("bin", () => {
  test("runs the check with the process's environment and keeps the exit code", async () => {
    // Given - the console spied on
    const error = vi.spyOn(console, "error").mockImplementation(() => {
      // Silenced, since the test reads what was printed.
    });
    const log = vi.spyOn(console, "log").mockImplementation(() => {
      // Silenced, since the test reads what was printed.
    });

    // When - loading the entry point
    await import("./bin.ts");

    // Then - the check run with the real environment and fetch, its lines
    // printed, and its exit code kept
    expect(runOwnerApproval).toHaveBeenCalledWith({
      env: process.env,
      fetch,
      printer: {
        error: expect.any(Function) as unknown,
        info: expect.any(Function) as unknown,
      },
    });

    expect(error).toHaveBeenCalledWith("an error line");
    expect(log).toHaveBeenCalledWith("an info line");
    expect(process.exitCode).toBe(1);
  });
});
