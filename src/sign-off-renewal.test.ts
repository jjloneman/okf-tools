import { describe, expect, test } from "vitest";

import type { RecordState } from "./frontmatter/read.ts";

import { canRenew } from "./sign-off-renewal.ts";

describe("canRenew", () => {
  test.each<{
    /** What the row checks. @example "a draft" */
    description: string;

    /** Whether its line asks to sign it off again. @example true */
    isRenewal: boolean;

    /** Whether it may be signed. @example true */
    isSignable: boolean;

    /** Where the record stands. @example "verified" */
    state: RecordState;
  }>([
    {
      description: "a verified record its line renews",
      isRenewal: true,
      isSignable: true,
      state: "verified",
    },
    {
      description: "a verified record its line doesn't renew",
      isRenewal: false,
      isSignable: false,
      state: "verified",
    },
    {
      description: "an unverified record",
      isRenewal: false,
      isSignable: true,
      state: "unverified",
    },
    {
      description: "a changed record",
      isRenewal: false,
      isSignable: true,
      state: "changed",
    },
  ])(
    "says whether $description may be signed",
    ({ isRenewal, isSignable, state }) => {
      // When/Then - the verdict
      expect(canRenew({ isRenewal, state })).toBe(isSignable);
    }
  );
});
