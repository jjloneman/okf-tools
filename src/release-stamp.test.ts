import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { readReleaseStamp } from "./release-stamp.ts";

/** A full commit SHA, fabricated. */
const COMMIT = "0123456789abcdef0123456789abcdef01234567";

/** The version the scratch package's `package.json` holds. */
const VERSION = "1.2.3";

/** Why a package with no stamp can't pin the callers. */
const UNSTAMPED = `okf-tools ${VERSION} has no release stamp, so it can't pin the workflow callers; install a published release of @jjloneman/okf-tools.`;

/** Why a stamp that isn't this version's can't pin the callers. */
const NOT_A_STAMP = `dist/release.json isn't a release stamp for okf-tools ${VERSION}, so it can't pin the workflow callers; reinstall @jjloneman/okf-tools.`;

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

/** The scratch package's root, as the URL `readReleaseStamp` takes. */
function packageRoot(): URL {
  return pathToFileURL(`${packageDir}/`);
}

/** Write the scratch package's `dist/release.json`. */
function writeStamp(text: string): void {
  mkdirSync(path.join(packageDir, "dist"), { recursive: true });
  writeFileSync(path.join(packageDir, "dist", "release.json"), text);
}

describe("readReleaseStamp", () => {
  test("reads a stamp for the package's version", () => {
    // Given - a stamp naming a commit and the package's version
    writeStamp(JSON.stringify({ commit: COMMIT, version: VERSION }));

    // When - reading it
    const stamp = readReleaseStamp(packageRoot());

    // Then - the commit and version
    expect(stamp).toStrictEqual({
      isOk: true,
      value: { commit: COMMIT, version: VERSION },
    });
  });

  test("refuses a package with no stamp", () => {
    // Given - no dist/release.json

    // When - reading it
    const stamp = readReleaseStamp(packageRoot());

    // Then - the unstamped refusal
    expect(stamp).toStrictEqual({ isOk: false, reason: UNSTAMPED });
  });

  test.each([
    { description: "text that isn't JSON", text: "{ not json" },
    { description: "a JSON array", text: "[]" },
    {
      description: "no commit",
      text: JSON.stringify({ version: VERSION }),
    },
    {
      description: "a short commit",
      text: JSON.stringify({ commit: "0123456", version: VERSION }),
    },
    {
      description: "an uppercase commit",
      text: JSON.stringify({ commit: COMMIT.toUpperCase(), version: VERSION }),
    },
    {
      description: "another version",
      text: JSON.stringify({ commit: COMMIT, version: "1.2.4" }),
    },
  ])("refuses a stamp with $description", ({ text }) => {
    // Given - a stamp that isn't this version's
    writeStamp(text);

    // When - reading it
    const stamp = readReleaseStamp(packageRoot());

    // Then - the not-a-stamp refusal
    expect(stamp).toStrictEqual({ isOk: false, reason: NOT_A_STAMP });
  });

  test("reads the installed package by default", () => {
    // Given - this source checkout, which no release build stamped

    // When - reading its stamp
    const stamp = readReleaseStamp();

    // Then - a refusal, since a source checkout is unstamped
    expect(stamp.isOk).toBe(false);
  });
});
