/*
 * Reads the one commit `okf sign-off` sent to the fake GitHub, imported as
 * `#test/sign-off-commit`.
 *
 * - The fake in `#test/sign-off` records each `createCommitOnBranch` input
 *   as GitHub received it, each file's text base64-encoded.
 */

import { expect } from "vitest";

import type { SignOffHarness } from "./sign-off.ts";

import { readPath } from "../src/json.ts";

/** The one commit a run made: its input, and each file's decoded text. */
export function readCommit(harness: Pick<SignOffHarness, "commits">): {
  /** The commit's input, as GitHub received it. @example `{ … }` */
  input: unknown;

  /** Each file's path and decoded text. @example `[["kb/a.md", "---\n…"]]` */
  texts: [string, string][];
} {
  expect(harness.commits).toHaveLength(1);

  const [input] = harness.commits;
  const additions = readPath({
    keys: ["fileChanges", "additions"],
    value: input,
  });

  return {
    input,
    texts: (Array.isArray(additions) ? additions : []).map((addition) => [
      String(readPath({ keys: ["path"], value: addition })),
      Buffer.from(
        String(readPath({ keys: ["contents"], value: addition })),
        "base64"
      ).toString("utf8"),
    ]),
  };
}
