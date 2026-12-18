/*
 * The names of the settings the `okf` block of `package.json` takes, which
 * `config.ts` reads and `okf init --list` covers.
 */

/** The name of a setting the `okf` block takes. */
export type OkfSetting = (typeof OKF_SETTINGS)[number];

/**
 * Every setting the `okf` block takes, which types the block as it's read,
 * so reading one that isn't listed fails the typecheck, and which a test
 * checks `okf init --list` covers.
 */
export const OKF_SETTINGS = [
  "bundles",
  "displayNames",
  "drafts",
  "exclude",
  "rules",
  "signers",
  "skip",
  "style",
  "verifiedBy",
] as const;
