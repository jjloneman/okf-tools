import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { useTestRepo } from "#test/repo";

import {
  GITHUB_CONTENTS_LIMIT,
  readConfigFiles,
  readConfigFilesToWrite,
} from "./config-files.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo('{ "okf": {} }\n');

describe("readConfigFiles", () => {
  test("reads both files' text", () => {
    // Given - both files
    repo.write("okf.config.json", '{ "bundles": ["kb"] }\n');

    // When/Then - each as text
    expect(readConfigFiles(repo.root)).toStrictEqual({
      configFile: { kind: "text", text: '{ "bundles": ["kb"] }\n' },
      packageJson: { kind: "text", text: '{ "okf": {} }\n' },
    });
  });

  test("names neither file absent in a folder that isn't a repo", () => {
    // Given - a path under a file, where every read fails with ENOTDIR
    const root = path.join(repo.root, "package.json");

    // When/Then - both absent
    expect(readConfigFiles(root)).toStrictEqual({
      configFile: { kind: "absent" },
      packageJson: { kind: "absent" },
    });
  });

  test.each([
    {
      description: "a symlink",
      reason: "is a symlink, which okf-tools doesn't follow",
      setUp: (root: string) => {
        writeFileSync(path.join(root, "real.json"), "{}\n");
        symlinkSync("real.json", path.join(root, "okf.config.json"));
      },
    },
    {
      description: "a folder",
      reason: "isn't a file",
      setUp: (root: string) => {
        mkdirSync(path.join(root, "okf.config.json"));
      },
    },
    {
      description: "over GitHub's limit",
      reason:
        "is over 1 megabyte, more than GitHub's contents API sends, so it can't be read from GitHub",
      setUp: (root: string) => {
        writeFileSync(
          path.join(root, "okf.config.json"),
          " ".repeat(GITHUB_CONTENTS_LIMIT + 1)
        );
      },
    },
    {
      description: "not valid UTF-8",
      reason: "isn't valid UTF-8",
      setUp: (root: string) => {
        writeFileSync(
          path.join(root, "okf.config.json"),
          Buffer.from([0x7b, 0xff, 0x7d])
        );
      },
    },
  ])("refuses an okf.config.json that is $description", ({ reason, setUp }) => {
    // Given - the file
    setUp(repo.root);

    // When/Then - why, with package.json still read
    expect(readConfigFiles(repo.root)).toStrictEqual({
      configFile: { kind: "unreadable", reason },
      packageJson: { kind: "text", text: '{ "okf": {} }\n' },
    });
  });

  test("reads exactly GitHub's limit", () => {
    // Given - a file at the limit
    const text = `{}${" ".repeat(GITHUB_CONTENTS_LIMIT - 2)}`;
    repo.write("okf.config.json", text);

    // When/Then - read
    expect(readConfigFiles(repo.root).configFile).toStrictEqual({
      kind: "text",
      text,
    });
  });

  test("says why when a file can't be read", () => {
    // Given - files no one may read
    repo.write("okf.config.json", "{}\n");
    chmodSync(path.join(repo.root, "okf.config.json"), 0);
    chmodSync(path.join(repo.root, "package.json"), 0);

    try {
      // When/Then - why, for each
      expect(readConfigFiles(repo.root)).toStrictEqual({
        configFile: {
          kind: "unreadable",
          reason: expect.stringMatching(/^can't be read: EACCES/u) as unknown,
        },
        packageJson: {
          kind: "unreadable",
          reason: expect.stringMatching(/^can't be read: EACCES/u) as unknown,
        },
      });
    } finally {
      chmodSync(path.join(repo.root, "okf.config.json"), 0o644);
      chmodSync(path.join(repo.root, "package.json"), 0o644);
    }
  });

  test("follows a package.json symlink", () => {
    // Given - package.json linked to another file
    repo.write("real.json", '{ "name": "x" }\n');
    rmSync(path.join(repo.root, "package.json"));
    symlinkSync("real.json", path.join(repo.root, "package.json"));

    // When/Then - the target's text
    expect(readConfigFiles(repo.root).packageJson).toStrictEqual({
      kind: "text",
      text: '{ "name": "x" }\n',
    });
  });
});

describe("readConfigFilesToWrite", () => {
  test("reads both files, with no package.json as absent", () => {
    // Given - only okf.config.json
    rmSync(path.join(repo.root, "package.json"));
    repo.write("okf.config.json", "{}\n");

    // When/Then - both
    expect(readConfigFilesToWrite(repo.root)).toStrictEqual({
      isOk: true,
      value: {
        configFile: { kind: "text", text: "{}\n" },
        packageJson: { kind: "absent" },
      },
    });
  });

  test("refuses a package.json linked from outside the repo", () => {
    // Given - package.json linked to a file outside
    const outside = mkdtempSync(path.join(tmpdir(), "okf-outside-"));

    try {
      writeFileSync(path.join(outside, "package.json"), "{}\n");
      rmSync(path.join(repo.root, "package.json"));

      symlinkSync(
        path.join(outside, "package.json"),
        path.join(repo.root, "package.json")
      );

      // When/Then - a refusal
      expect(readConfigFilesToWrite(repo.root)).toStrictEqual({
        isOk: false,
        reason: expect.stringContaining("outside the") as unknown,
      });
    } finally {
      rmSync(outside, { recursive: true });
    }
  });
});
