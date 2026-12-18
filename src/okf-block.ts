/*
 * Reads the `okf` block of a `package.json`'s text, which `config.ts` and
 * `display-names.ts` each read their keys from.
 */

import type { OkfSetting } from "./okf-settings.ts";
import type { Outcome } from "./outcome.ts";

import { isPlainObject } from "./json.ts";
import { describeError } from "./output.ts";

/**
 * Read the `okf` block of a `package.json`'s text.
 *
 * - No text, a manifest that isn't an object, or no block reads as no block.
 *
 * @returns the block, or `undefined` when there's none.
 */
export function readOkfBlock(
  packageJsonText: string | undefined
): Outcome<Partial<Record<OkfSetting, unknown>> | undefined> {
  if (packageJsonText === undefined) {
    return { isOk: true, value: undefined };
  }

  let manifest: unknown;

  try {
    manifest = JSON.parse(packageJsonText);
  } catch (error) {
    return {
      isOk: false,
      reason: `package.json isn't valid JSON: ${describeError(error)}`,
    };
  }

  const block = isPlainObject(manifest) ? manifest.okf : undefined;

  if (block !== undefined && !isPlainObject(block)) {
    return { isOk: false, reason: "`okf` in package.json must be an object." };
  }

  return { isOk: true, value: block };
}
