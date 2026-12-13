import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { planReleaseStamp, type StampEnv, writeReleaseStamp } from "./stamp.ts";

/** A full commit SHA, fabricated. */
const COMMIT = "0123456789abcdef0123456789abcdef01234567";

/**
 * The environment of `release.yml`'s run on a push to `main`, which stamps.
 *
 * - CI's `📦 Package` job on a `main` push meets the same rule and writes a
 *   stamp too, which is harmless: that build is never published, and its
 *   stamp names the same commit.
 */
const RELEASE_ENV: StampEnv = {
  GITHUB_ACTIONS: "true",
  GITHUB_EVENT_NAME: "push",
  GITHUB_REF: "refs/heads/main",
  GITHUB_REPOSITORY: "jjloneman/okf-tools",
  GITHUB_SHA: COMMIT,
};

/** The version the scratch package's `package.json` holds. */
const VERSION = "1.2.3";

/** The current test's scratch package folder. */
let packageDir = "";

beforeEach(() => {
  packageDir = mkdtempSync(path.join(tmpdir(), "okf-stamp-"));

  writeFileSync(
    path.join(packageDir, "package.json"),
    JSON.stringify({ version: VERSION })
  );
});

afterEach(() => {
  rmSync(packageDir, { force: true, recursive: true });
});

describe("planReleaseStamp", () => {
  test("stamps a push to okf-tools' main on GitHub Actions", () => {
    // Given - the release run's environment

    // When - planning the stamp
    const stamp = planReleaseStamp({ env: RELEASE_ENV, version: VERSION });

    // Then - the run's commit and the version
    expect(stamp).toStrictEqual({ commit: COMMIT, version: VERSION });
  });

  test.each([
    { description: "off GitHub Actions", env: { GITHUB_ACTIONS: undefined } },
    { description: "GITHUB_ACTIONS false", env: { GITHUB_ACTIONS: "false" } },
    { description: "no event", env: { GITHUB_EVENT_NAME: undefined } },
    {
      description: "a pull request",
      env: { GITHUB_EVENT_NAME: "pull_request" },
    },
    { description: "no ref", env: { GITHUB_REF: undefined } },
    { description: "another branch", env: { GITHUB_REF: "refs/heads/next" } },
    { description: "a tag", env: { GITHUB_REF: "refs/tags/v1.2.3" } },
    { description: "no repo", env: { GITHUB_REPOSITORY: undefined } },
    {
      description: "a fork",
      env: { GITHUB_REPOSITORY: "someone/okf-tools" },
    },
    { description: "no commit", env: { GITHUB_SHA: undefined } },
    { description: "an empty commit", env: { GITHUB_SHA: "" } },
  ])("stamps nothing with $description", ({ env }) => {
    // Given - the release run's environment with one variable changed
    const changed: StampEnv = { ...RELEASE_ENV, ...env };

    // When - planning the stamp
    const stamp = planReleaseStamp({ env: changed, version: VERSION });

    // Then - no stamp
    expect(stamp).toBeUndefined();
  });
});

describe("writeReleaseStamp", () => {
  test("writes the stamp to dist/release.json, creating dist", () => {
    // Given - the release run's environment, and no dist folder
    const stampPath = path.join(packageDir, "dist", "release.json");

    // When - writing the stamp
    const line = writeReleaseStamp({
      env: RELEASE_ENV,
      packageRoot: pathToFileURL(`${packageDir}/`),
    });

    // Then - the stamp written as indented JSON, and the line saying so
    expect(line).toBe(`Wrote dist/release.json for ${COMMIT}.`);

    expect(readFileSync(stampPath, "utf8")).toBe(
      `${JSON.stringify({ commit: COMMIT, version: VERSION }, undefined, 2)}\n`
    );
  });

  test("writes nothing for a build that isn't a release's", () => {
    // Given - a local build's environment
    const env: StampEnv = {};

    // When - writing the stamp
    const line = writeReleaseStamp({
      env,
      packageRoot: pathToFileURL(`${packageDir}/`),
    });

    // Then - no file, and the line saying why
    expect(line).toBe(
      "Wrote no dist/release.json: this isn't a release build."
    );

    expect(existsSync(path.join(packageDir, "dist"))).toBe(false);
  });
});
