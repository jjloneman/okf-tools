/*
 * The names of the settings the okf config takes, in `okf.config.json` or
 * the `okf` key of `package.json`, which `config.ts` reads and `okf init
 * --list` covers.
 */

/** The name of a setting the okf config takes. */
export type OkfSetting = (typeof OKF_SETTINGS)[number];

/**
 * Every setting the okf config takes, which types the config as it's read,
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
