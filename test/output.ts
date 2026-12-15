/*
 * The output and the clock a command's tests run it with.
 *
 * - Call each at the top level of a test file, after `useTestRepo()`, so its
 *   `beforeEach` runs before any the file registers itself.
 */

import { afterEach, beforeEach, vi } from "vitest";

import type { Output } from "../src/output.ts";

/** Set the fake clock to `at` before each test, and restore it after. */
export function useClock(at: string): void {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(at), toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });
}

/**
 * An output that keeps the lines each test in the calling file prints, in
 * arrays emptied before each test, with no prefix.
 */
export function useOutput(): {
  /** The run's data lines. @example [] */
  data: string[];

  /** The run's error lines. @example ["No files changed."] */
  errors: string[];

  /** The run's info lines. @example ["Nothing to verify."] */
  infos: string[];

  /** The output that keeps them. @example `useOutput().output` */
  output: Output;
} {
  const data: string[] = [];
  const errors: string[] = [];
  const infos: string[] = [];

  beforeEach(() => {
    data.length = 0;
    errors.length = 0;
    infos.length = 0;
  });

  const output: Output = {
    data: (text) => {
      data.push(text);
    },
    error: (message) => {
      errors.push(message);
    },
    info: (message) => {
      infos.push(message);
    },
  };

  return { data, errors, infos, output };
}
