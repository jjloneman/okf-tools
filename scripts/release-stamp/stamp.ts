/*
 * Stamp a release build with the commit it was built from, so `okf init`
 * pins the workflow callers to the commit the release's tag points at.
 *
 * - `release.yml`'s plan job builds the release on the push to `main` that
 *   merged the version PR, and Changesets tags that same commit once it
 *   publishes, so the run's `GITHUB_SHA` is the tagged commit.
 *
 * - Every other build writes none, but for CI's `📦 Package` job on a push
 *   to `main`, which meets the same rule; its build is never published, so
 *   its stamp is harmless.
 */

import { mkdirSync, writeFileSync } from "node:fs";

import {
  RELEASE_STAMP_PATH,
  type ReleaseStamp,
} from "../../src/release-stamp.ts";
import { readPackageVersion } from "../../src/version.ts";

/** The variables of the GitHub Actions run the build is part of. */
export type StampEnv = Readonly<Record<string, string | undefined>>;

/** The only repo whose builds are released. */
const RELEASE_REPO = "jjloneman/okf-tools";

/** The branch whose pushes `release.yml` publishes from. */
const RELEASE_REF = "refs/heads/main";

/**
 * Decide the stamp a build writes: one only on a GitHub Actions `push` run
 * on `jjloneman/okf-tools`'s `main`.
 *
 * @returns the stamp, or `undefined` for any other build.
 */
export function planReleaseStamp(params: {
  /** The build's environment. @example process.env */
  env: StampEnv;

  /** The package's version. @example "0.7.0" */
  version: string;
}): ReleaseStamp | undefined {
  const { env, version } = params;
  const commit = env.GITHUB_SHA;

  if (
    env.GITHUB_ACTIONS !== "true" ||
    env.GITHUB_EVENT_NAME !== "push" ||
    env.GITHUB_REF !== RELEASE_REF ||
    env.GITHUB_REPOSITORY !== RELEASE_REPO ||
    commit === undefined ||
    commit === ""
  ) {
    return undefined;
  }

  return { commit, version };
}

/**
 * Write the stamp to the package's `dist/release.json` when the build is a
 * release's, after tsdown has emptied `dist`.
 *
 * @returns the line to print: what it wrote, or why it wrote nothing.
 */
export function writeReleaseStamp(params: {
  /** The build's environment. @example process.env */
  env: StampEnv;

  /** The package's folder. @example new URL("../../", import.meta.url) */
  packageRoot: URL;
}): string {
  const { env, packageRoot } = params;
  const stamp = planReleaseStamp({
    env,
    version: readPackageVersion(new URL("package.json", packageRoot)),
  });

  if (stamp === undefined) {
    return `Wrote no ${RELEASE_STAMP_PATH}: this isn't a release build.`;
  }

  const stampUrl = new URL(RELEASE_STAMP_PATH, packageRoot);

  mkdirSync(new URL(".", stampUrl), { recursive: true });
  writeFileSync(stampUrl, `${JSON.stringify(stamp, undefined, 2)}\n`);

  return `Wrote ${RELEASE_STAMP_PATH} for ${stamp.commit}.`;
}
