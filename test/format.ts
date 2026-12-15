/*
 * What the tests of `formatRecord` share: every fix turned off, and the key
 * order they ask for.
 */

import type { FormatRecordParams } from "../src/frontmatter/format.ts";

/** Every fix off, for a test to turn on the ones it needs. */
export const NO_FIXES: Omit<FormatRecordParams, "text"> = {
  shouldBlockTags: false,
  shouldSortSources: false,
  shouldSortTags: false,
};

/** The order the tests put keys in. */
export const ORDER: readonly ["type", "title", "tags"] = [
  "type",
  "title",
  "tags",
];
