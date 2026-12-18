/*
 * The stand-in for clack's prompts, for the tests of `runInteractive`.
 *
 * - `vi.mock` is hoisted only in a test file, so each file calls it with
 *   `mockClack`, which holds the stand-in's body once.
 *
 * - It imports nothing that loads clack, since a mock factory importing a
 *   module that imports the mocked one waits on itself.
 */

import type * as Clack from "@clack/prompts";

import { vi } from "vitest";

/**
 * Stands in for clack's cancel value, which it types as its own
 * `unique symbol` and doesn't export.
 *
 * - Typed `never`, so it fits every prompt's return type.
 */
export const CANCEL = Symbol("cancel") as never;

/**
 * The stand-in for `@clack/prompts`: the prompts answer from the test, and
 * `isCancel` recognizes `CANCEL`.
 *
 * @param importOriginal - Loads the real module, for the parts kept.
 * @example `vi.mock(import("@clack/prompts"), mockClack)`
 */
export async function mockClack(
  importOriginal: () => Promise<typeof Clack>
): Promise<Partial<typeof Clack>> {
  return {
    cancel: vi.fn(),
    confirm: vi.fn(),
    intro: vi.fn(),
    isCancel: (value: unknown): value is typeof CANCEL => value === CANCEL,
    log: {
      ...(await importOriginal()).log,
      info: vi.fn(),
      message: vi.fn(),
      step: vi.fn(),
      warn: vi.fn(),
    },
    multiselect: vi.fn(),
    MULTISELECT_INSTRUCTIONS: ["Enter: confirm"],
    note: vi.fn(),
    outro: vi.fn(),
    select: vi.fn(),
    text: vi.fn(),
    updateSettings: vi.fn(),
  };
}
