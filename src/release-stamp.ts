/*
 * The release stamp: the commit an okf-tools release was built from, which
 * its tag points at, written to `dist/release.json` by
 * `scripts/release-stamp/` when `release.yml` builds the release, so
 * `okf init` can pin the workflow callers with no network.
 *
 * - A build anywhere else writes none, so a source checkout or a local build
 *   reads as unstamped.
 */

import { readFileSync } from "node:fs";

import type { Outcome } from "./outcome.ts";

import { isPlainObject } from "./json.ts";
import { readPackageVersion } from "./version.ts";

/** A release's commit and version, as its stamp holds them. */
export type ReleaseStamp = {
  /**
   * The full SHA of the commit the release was built from and tagged at.
   *
   * @example "56a676c813c65f1eda77f3bcb59a816c153ff54a"
   */
  commit: string;

  /**
   * The release's version, as `package.json` holds it.
   *
   * @example "0.7.0"
   */
  version: string;
};

/** A full commit SHA, as GitHub names one: 40 lowercase hex digits. */
const COMMIT_PATTERN = /^[\da-f]{40}$/u;

/** The stamp's path from the package root, which `files` publishes. */
export const RELEASE_STAMP_PATH = "dist/release.json";

/**
 * Read the installed package's release stamp, and check it's for the version
 * its `package.json` holds.
 *
 * @param packageRoot - the package's folder, one up from this module's in
 *   `src/` and in `dist/` alike.
 * @returns the stamp, or why there's none to pin by.
 */
export function readReleaseStamp(
  packageRoot: URL = new URL("../", import.meta.url)
): Outcome<ReleaseStamp> {
  const version = readPackageVersion(new URL("package.json", packageRoot));
  const stampUrl = new URL(RELEASE_STAMP_PATH, packageRoot);
  const unstamped = `okf-tools ${version} has no release stamp, so it can't pin the workflow callers; install a published release of @jjloneman/okf-tools.`;
  let text: string;

  try {
    text = readFileSync(stampUrl, "utf8");
  } catch {
    return { isOk: false, reason: unstamped };
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = undefined;
  }

  if (
    !isPlainObject(parsed) ||
    typeof parsed.commit !== "string" ||
    !COMMIT_PATTERN.test(parsed.commit) ||
    parsed.version !== version
  ) {
    return {
      isOk: false,
      reason: `${RELEASE_STAMP_PATH} isn't a release stamp for okf-tools ${version}, so it can't pin the workflow callers; reinstall @jjloneman/okf-tools.`,
    };
  }

  return { isOk: true, value: { commit: parsed.commit, version } };
}
