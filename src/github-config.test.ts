import { describe, expect, test } from "vitest";

import type { Outcome } from "./outcome.ts";

import { readConfigFilesAt } from "./github-config.ts";
import { type RepoFile, toGitBlobId } from "./github-contents.ts";

/** GitHub's answers when neither file is there. */
const BOTH_ABSENT = {
  "okf.config.json": { isOk: true, value: undefined },
  "package.json": { isOk: true, value: undefined },
} as const;

/** A file as the contents API answers for this text. */
function fileOf(text: string): RepoFile {
  const bytes = Buffer.from(text);

  return { bytes, sha: toGitBlobId(bytes), type: "file" };
}

/** Read both files from a client that answers each path as given. */
function readWith(
  answers: Readonly<Record<string, Outcome<RepoFile | undefined>>>
): ReturnType<typeof readConfigFilesAt> {
  return readConfigFilesAt({
    client: {
      readFile: ({ path }) =>
        Promise.resolve(answers[path] ?? { isOk: false, reason: "unasked" }),
    },
    owner: "the default branch",
    ref: "refs/heads/main",
  });
}

describe("readConfigFilesAt", () => {
  test("reads each file as text, absent or unreadable", async () => {
    // Given - a config file, and no package.json
    const read = await readWith({
      "okf.config.json": { isOk: true, value: fileOf("{}") },
      "package.json": { isOk: true, value: undefined },
    });

    // Then - the text, and the absent file
    expect(read).toStrictEqual({
      isOk: true,
      value: {
        configFile: { kind: "text", text: "{}" },
        packageJson: { kind: "absent" },
      },
    });
  });

  test("names a file GitHub sends that isn't a file", async () => {
    // Given - a symlink where package.json goes
    const read = await readWith({
      "okf.config.json": { isOk: true, value: undefined },
      "package.json": {
        isOk: true,
        value: { bytes: Buffer.from("x"), sha: "0", type: "symlink" },
      },
    });

    // Then - unreadable, with why
    expect(read).toStrictEqual({
      isOk: true,
      value: {
        configFile: { kind: "absent" },
        packageJson: { kind: "unreadable", reason: "isn't a file" },
      },
    });
  });

  test.each([
    {
      description: "okf.config.json",
      expected:
        "Couldn't read the default branch's okf.config.json: GitHub is down",
      failing: "okf.config.json",
    },
    {
      description: "package.json",
      expected:
        "Couldn't read the default branch's package.json: GitHub is down",
      failing: "package.json",
    },
  ])(
    "refuses when GitHub fails to send $description",
    async ({ expected, failing }) => {
      // Given - one read that fails, and one that finds nothing
      const read = await readWith({
        ...BOTH_ABSENT,
        [failing]: { isOk: false, reason: "GitHub is down" },
      });

      // Then - the config unread, never absent
      expect(read).toStrictEqual({ isOk: false, reason: expected });
    }
  );
});
