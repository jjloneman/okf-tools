import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, test } from "vitest";

import { useTestRepo } from "#test/repo";

import {
  findSpecSection,
  listHeadings,
  readSpecText,
  SPEC_URL,
} from "./spec.ts";
import { SUPPORTED_SPEC_VERSION } from "./version.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** A small spec with each kind of heading `okf spec` reads. */
const SPEC = [
  "# Open Knowledge Format (OKF)",
  "",
  "**Version 9.9**",
  "",
  "## 1. Motivation",
  "",
  "Why.",
  "",
  "### Goals",
  "",
  "- Be read.",
  "",
  "---",
  "",
  "## 2. Fields",
  "",
  "````md",
  "```yaml",
  "# 3. Not a heading",
  "```",
  "# Schema",
  "````",
  "",
  "### 2.1 Trust",
  "",
  "Trust text.",
  "",
  "### 2.10 Later",
  "",
  "Later text.",
  "",
  "## Appendix A: An example",
  "",
  "### A.1 Its part",
  "",
  "Last line.",
  "",
].join("\n");

/** The pin `spec/upstream.json` holds. */
const PIN = JSON.parse(
  readFileSync(new URL("../spec/upstream.json", import.meta.url), "utf8")
) as Record<string, unknown>;

/** Hash a file's bytes as git hashes a blob, offline. */
function hashBlob(bytes: Buffer): string {
  return createHash("sha1")
    .update(`blob ${String(bytes.length)}\0`)
    .update(bytes)
    .digest("hex");
}

describe("listHeadings", () => {
  test("lists numbered and appendix headings outside fenced code", () => {
    // Given/When - the small spec, with headings inside nested fences
    const headings = listHeadings(SPEC);

    // Then - each numbered heading, and none from inside the fences
    expect(headings).toStrictEqual([
      { id: "1", level: 2, line: 4 },
      { id: "2", level: 2, line: 14 },
      { id: "2.1", level: 3, line: 23 },
      { id: "2.10", level: 3, line: 27 },
      { id: "A", level: 2, line: 31 },
      { id: "A.1", level: 3, line: 33 },
    ]);
  });
});

describe("findSpecSection", () => {
  test.each([
    {
      description: "a section with an unnumbered subsection",
      expected: "## 1. Motivation\n\nWhy.\n\n### Goals\n\n- Be read.",
      id: "1",
    },
    {
      description: "a subsection, up to the next of its level",
      expected: "### 2.1 Trust\n\nTrust text.",
      id: "2.1",
    },
    {
      description: "an appendix, to the end of the spec",
      expected: "## Appendix A: An example\n\n### A.1 Its part\n\nLast line.",
      id: "A",
    },
  ])("finds $description", ({ expected, id }) => {
    // Given/When/Then - the section's lines, without what ends it
    expect(findSpecSection({ id, text: SPEC })).toStrictEqual({
      isOk: true,
      text: expected,
    });
  });

  test("says which sections there are when there's no such section", () => {
    // Given/When - a heading only inside a fence
    const section = findSpecSection({ id: "3", text: SPEC });

    // Then - the top-level ids there are
    expect(section).toStrictEqual({
      isOk: false,
      reason:
        "The spec has no section 3; its sections are 1, 2, A, and their numbered subsections.",
    });
  });
});

describe("readSpecText", () => {
  test("reads the installed copy by default", () => {
    // Given/When/Then - the same text as the file
    expect(readSpecText()).toStrictEqual({
      isOk: true,
      text: readFileSync(SPEC_URL, "utf8"),
    });
  });

  test("says why when the file is missing", () => {
    // Given - a path with no file
    const missing = path.join(repo.root, "missing/SPEC.md");

    // When - reading it
    const result = readSpecText(pathToFileURL(missing));

    // Then - where it looked, why it failed, and what to do
    const reason = result.isOk ? "" : result.reason;

    expect(result.isOk).toBe(false);
    expect(reason).toMatch(/ENOENT/u);

    expect(reason.startsWith(`Couldn't read the spec at ${missing}: `)).toBe(
      true
    );

    expect(reason.endsWith("; reinstall okf-tools.")).toBe(true);
  });
});

describe("spec/SPEC.md", () => {
  test("is the blob spec/upstream.json pins", () => {
    // Given - the copy's bytes, which hold multibyte characters such as §
    const bytes = readFileSync(SPEC_URL);

    // When/Then - git's hash of them is the pinned blob
    expect(hashBlob(bytes)).toBe(PIN.blob);
  });

  test("names the version spec/upstream.json pins", () => {
    // Given - the copy's version line
    const version = /^\*\*Version (?<version>[^*\n]+)\*\*/mu.exec(
      readFileSync(SPEC_URL, "utf8")
    )?.groups?.version;

    // When/Then - the pinned version, which okf-tools supports
    expect(version).toBe(PIN.version);
    expect(version).toBe(SUPPORTED_SPEC_VERSION);
  });

  test("ships beside its license and its source note", () => {
    // Given - the package's files
    const packageJson = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8")
    ) as {
      /** The paths the package ships. @example ["dist"] */
      files: string[];
    };

    // When/Then - the copy, its license, and where it came from
    expect(packageJson.files).toStrictEqual(
      expect.arrayContaining([
        "spec/LICENSE.md",
        "spec/README.md",
        "spec/SPEC.md",
      ])
    );
  });

  test("is named, with its commit, in spec/README.md", () => {
    // Given - the note on where the copy came from
    const note = readFileSync(
      new URL("../spec/README.md", import.meta.url),
      "utf8"
    );

    // When/Then - the pinned repo, path, and full commit
    expect(note).toContain(`[${String(PIN.repo)}]`);
    expect(note).toContain(`\`${String(PIN.path)}\``);
    expect(note).toContain(`\`${String(PIN.sha)}\``);
  });
});
