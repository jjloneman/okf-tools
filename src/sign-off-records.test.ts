import { describe, expect, test } from "vitest";

import { draftRecord, record, refusedRecord, verifiedRecord } from "#test/repo";

import type { GitHubClient } from "./github-client.ts";

import { type RepoFile, toGitBlobId } from "./github-contents.ts";
import {
  readRecordFiles,
  readSignOffConfig,
  type SignOffConfig,
  signPlanned,
  signRecords,
} from "./sign-off-records.ts";

/** The sign-off time every test signs at. */
const AT = "2026-12-02T20:00:00Z";

/** A config whose bundle is `kb`, leaving `kb/drafts` out. */
const CONFIG: SignOffConfig = {
  bundleDirs: ["kb"],
  excludeGlobs: ["kb/drafts"],
  style: "match",
};

/** A file as the contents API answers for these bytes. */
function fileOf(text: Buffer | string): RepoFile {
  const bytes = typeof text === "string" ? Buffer.from(text) : text;

  return { bytes, sha: toGitBlobId(bytes), type: "file" };
}

/** Sign one record off from a file, returning what it signed and refused. */
function signOne(params: {
  /** The record's file, or nothing at the path. @example `fileOf("…")` */
  file: RepoFile | undefined;

  /** Its path, `kb/a.md` by default. @example "kb/drafts/a.md" */
  filePath?: string | undefined;
}): ReturnType<typeof signRecords> {
  const { file, filePath = "kb/a.md" } = params;

  return signRecords({
    actor: "human:jj",
    at: AT,
    config: CONFIG,
    files: new Map(file === undefined ? [] : [[filePath, file]]),
    paths: [filePath],
  });
}

describe("signRecords", () => {
  test("signs drafts off in memory, with okf verify's commit message", () => {
    // Given - two drafts in the bundle
    const files = new Map([
      ["kb/a.md", fileOf(draftRecord("A"))],
      ["kb/b.md", fileOf(draftRecord("B"))],
    ]);

    // When - signing both
    const signed = signRecords({
      actor: "human:jj",
      at: AT,
      config: CONFIG,
      files,
      paths: ["kb/a.md", "kb/b.md"],
    });

    // Then - both signed as the actor, at the time, with one message
    expect(signed.refused).toStrictEqual([]);

    expect(signed.files.map(({ path }) => path)).toStrictEqual([
      "kb/a.md",
      "kb/b.md",
    ]);

    expect(signed.files[0]?.text).toContain("status: stable\n");

    expect(signed.files[0]?.text).toContain(
      `verified: { by: "human:jj", at: "${AT}" }`
    );

    expect(signed.message).toBe(
      "docs(kb): 📝 verify 2 decision records\n\n- A (a.md)\n- B (b.md)"
    );
  });

  test("renews a sign-off ahead of the clock, as okf verify does", () => {
    // Given - a record signed off far ahead of the clock
    const text = record([
      "type: Decision",
      "status: stable",
      "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
      "verified: { by: human:jj, at: 2999-01-01T00:00:00Z }",
    ]);

    // When - signing it
    const signed = signOne({ file: fileOf(text) });

    // Then - signed again, at the real time
    expect(signed.refused).toStrictEqual([]);
    expect(signed.files[0]?.text).toContain(`at: "${AT}"`);
  });

  test("signs a verified record again when its line asks to", () => {
    // Given - a record jj signed off, whose cited file changed since
    const files = new Map([
      ["kb/a.md", fileOf(verifiedRecord({ by: "human:jj", title: "A" }))],
    ]);

    // When - signing it as a renewal
    const signed = signRecords({
      actor: "human:ann",
      at: AT,
      config: CONFIG,
      files,
      paths: ["kb/a.md"],
      renewals: new Set(["kb/a.md"]),
    });

    // Then - signed again by ann, at the time
    expect(signed.refused).toStrictEqual([]);
    expect(signed.files[0]?.text).toContain(`{ by: "human:ann", at: "${AT}" }`);
  });

  test.each([
    {
      description: "a path in no bundle",
      file: fileOf(draftRecord("A")),
      filePath: "other/a.md",
      reason: "isn't a record in the bundles",
    },
    {
      description: "a path okf.exclude leaves out",
      file: fileOf(draftRecord("A")),
      filePath: "kb/drafts/a.md",
      reason: "isn't a record in the bundles",
    },
    {
      description: "a bundle's index",
      file: fileOf(draftRecord("A")),
      filePath: "kb/index.md",
      reason: "isn't a record in the bundles",
    },
    {
      description: "nothing at the path",
      file: undefined,
      reason: "isn't a file",
    },
    {
      description: "a symlink to outside the repo",
      file: { bytes: undefined, sha: "aaaa", type: "symlink" },
      reason: "isn't a file",
    },
    {
      description: "a file over 1 megabyte",
      file: { bytes: undefined, sha: "aaaa", type: "file" },
      reason: "is over 1 megabyte",
    },
    {
      description: "a symlink the contents API followed",
      file: { ...fileOf(draftRecord("A")), sha: toGitBlobId(Buffer.from("x")) },
      reason: "is a symlink, or its text isn't its blob's",
    },
    {
      description: "text that isn't UTF-8",
      file: fileOf(Buffer.from([0xff, 0xfe])),
      reason: "isn't valid UTF-8",
    },
    {
      description: "frontmatter that isn't valid YAML",
      file: fileOf("---\ntitle: [\n---\n"),
      reason: "can't be verified:",
    },
    {
      description: "no frontmatter",
      file: fileOf("# A\n"),
      reason: "has no frontmatter block, so it isn't a record (§3.2)",
    },
    {
      description: "a generated.at ahead of the clock",
      file: fileOf(
        record([
          "type: Decision",
          "status: draft",
          "generated: { by: claude-code/2.1.316, at: 2999-01-01T00:00:00Z }",
        ])
      ),
      reason: "generated.at is ahead of the clock",
    },
    {
      description: "a record already signed off",
      file: fileOf(verifiedRecord({ by: "human:jj", title: "A" })),
      reason: "is already verified by human:jj",
    },
    {
      description: "a layout the sign-off refuses",
      file: fileOf(refusedRecord("Decision")),
      reason: "can't be verified:",
    },
  ])("refuses $description", ({ file, filePath, reason }) => {
    // When - signing it
    const signed = signOne({ file, filePath });

    // Then - refused, saying why, with nothing to commit
    expect(signed.files).toStrictEqual([]);
    expect(signed.message).toBeUndefined();

    expect(signed.refused).toStrictEqual([
      {
        path: filePath ?? "kb/a.md",
        reason: expect.stringContaining(reason) as unknown,
      },
    ]);
  });
});

describe("readSignOffConfig", () => {
  test("reads the bundles from the repo root, the excludes and the style", async () => {
    // Given - a package.json with bundles spelled several ways
    const text = JSON.stringify({
      okf: {
        bundles: ["./kb/", ".", "docs//a"],
        exclude: ["kb/x"],
        style: "block",
      },
    });

    // When - reading it
    const config = await readSignOffConfig({
      client: {
        readFile: ({ path }) =>
          Promise.resolve({
            isOk: true,
            value: path === "package.json" ? fileOf(text) : undefined,
          }),
      },
      ref: "4c2a",
    });

    // Then - each bundle from the repo root, the root as `.`
    expect(config).toStrictEqual({
      isOk: true,
      value: {
        bundleDirs: ["kb", ".", "docs/a"],
        excludeGlobs: ["kb/x"],
        style: "block",
      },
    });
  });
});

describe("readSignOffConfig's refusals", () => {
  test.each([
    {
      bundles: ["../other"],
      description: "a bundle above the repo",
      reason: "names `../other`, which is outside the repo",
    },
    {
      bundles: ["/kb"],
      description: "an absolute bundle",
      reason: "names `/kb`, which is outside the repo",
    },
    {
      bundles: [],
      description: "no bundles",
      reason: "`okf.bundles` in package.json names no bundles",
    },
  ])("refuses $description", async ({ bundles, reason }) => {
    // Given - a package.json naming the bundles
    const text = JSON.stringify({ okf: { bundles } });

    // When - reading it
    const config = await readSignOffConfig({
      client: {
        readFile: ({ path }) =>
          Promise.resolve({
            isOk: true,
            value: path === "package.json" ? fileOf(text) : undefined,
          }),
      },
      ref: "4c2a",
    });

    // Then - refused, saying why
    expect(config).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining(reason) as unknown,
    });
  });

  test("refuses a package.json that isn't a file", async () => {
    // When - reading one the head holds as a symlink
    const config = await readSignOffConfig({
      client: {
        readFile: ({ path }) =>
          Promise.resolve({
            isOk: true,
            value:
              path === "package.json"
                ? { bytes: undefined, sha: "aaaa", type: "symlink" }
                : undefined,
          }),
      },
      ref: "4c2a",
    });

    // Then - refused as not a file, not as missing
    expect(config).toStrictEqual({
      isOk: false,
      reason:
        "The pull request's okf config can't be read: `package.json isn't a file.`",
    });
  });
});

describe("signRecords' last check", () => {
  test("refuses a record the sign-off itself refuses", () => {
    // When - signing at a time the sign-off can't write
    const signed = signRecords({
      actor: "human:jj",
      at: "not a time",
      config: CONFIG,
      files: new Map([["kb/a.md", fileOf(draftRecord("A"))]]),
      paths: ["kb/a.md"],
    });

    // Then - refused, with nothing to commit
    expect(signed).toStrictEqual({
      files: [],
      message: undefined,
      refused: [
        {
          path: "kb/a.md",
          reason: expect.stringContaining("can't be verified:") as unknown,
        },
      ],
    });
  });
});

describe("signPlanned", () => {
  test("refuses, saying why, when checking the cited files throws what it didn't foresee", async () => {
    // Given - a draft citing a file, and a client whose object read throws
    const text = record([
      "type: Decision",
      'title: "A"',
      "status: draft",
      "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
      "sources:",
      "  - id: x",
      "    resource: ../src/x.ts",
    ]);
    const client = {
      createCommit: () => Promise.reject(new Error("not reached")),
      readObjectIds: () => Promise.reject(new Error("socket hang up")),
    };

    // When - signing it
    const signed = await signPlanned({
      actor: "human:jj",
      client,
      config: Promise.resolve({ isOk: true, value: CONFIG }),
      displayName: undefined,
      files: new Map([["kb/a.md", fileOf(text)]]),
      head: { branch: "topic", sha: "4c2a9f0e" },
      retry: "start a new run",
      targets: [{ commit: "e".repeat(40), path: "kb/a.md" }],
    });

    // Then - a reason, not a throw
    expect(signed).toStrictEqual({
      isOk: false,
      reason: "Couldn't verify the records: `socket hang up`",
    });
  });
});

describe("readRecordFiles", () => {
  test("reads each file at the commit, leaving out one that isn't there and refusing one it can't read", async () => {
    // Given - a client that has only kb/a.md, at 4c2a, and fails on kb/c.md
    const refs: string[] = [];
    const client: Pick<GitHubClient, "readFile"> = {
      readFile: ({ path, ref }) => {
        refs.push(ref);

        return Promise.resolve(
          path === "kb/c.md"
            ? { isOk: false as const, reason: "GitHub answered 500" }
            : {
                isOk: true as const,
                value: path === "kb/a.md" ? fileOf("a\n") : undefined,
              }
        );
      },
    };

    // When - reading three
    const files = await readRecordFiles({
      client,
      paths: ["kb/a.md", "kb/b.md", "kb/c.md"],
      ref: "4c2a",
    });

    // Then - only the one there, the failure refused, all read at the commit
    expect(files).toStrictEqual({
      failed: [
        {
          path: "kb/c.md",
          reason: "couldn't be read at the head: `GitHub answered 500`",
        },
      ],
      files: new Map([["kb/a.md", fileOf("a\n")]]),
    });

    expect(refs).toStrictEqual(["4c2a", "4c2a", "4c2a"]);
  });

  test("reads at most ten files at once", async () => {
    // Given - a client that counts the reads in flight
    let inFlight = 0;
    let most = 0;
    const client: Pick<GitHubClient, "readFile"> = {
      readFile: async () => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        await Promise.resolve();
        inFlight -= 1;

        return { isOk: true as const, value: undefined };
      },
    };

    // When - reading twenty-five
    await readRecordFiles({
      client,
      paths: Array.from({ length: 25 }, (_, index) => `kb/${String(index)}.md`),
      ref: "4c2a",
    });

    // Then - never more than ten at once
    expect(most).toBe(10);
  });
});
