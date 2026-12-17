import { chmodSync, existsSync, rmSync, symlinkSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { ISSUES } from "#test/house-rules";
import { ROOT_INDEX } from "#test/records";
import { isRoot, record, unwrap, useTestRepo } from "#test/repo";

import type { CheckedBundle } from "./check-engine.ts";
import type { CheckFinding } from "./check-report.ts";
import type { IndexLister } from "./index-nearest.ts";
import type { BundleContext } from "./run-context.ts";

import { type CheckedFile, readCheckedFile } from "./check-file.ts";
import { applyFixes } from "./fix.ts";
import { readHeldIndexes } from "./index-command.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** A concept whose tags are out of order. */
const UNSORTED = record(["type: Decision", "tags: [b, a]"]);

/** The bundles and output a test fixes in. */
function buildContext(
  params: {
    /**
     * The bundles, from the repo root.
     *
     * @example `["kb"]`
     */
    bundleDirs?: readonly string[];

    /**
     * The `okf.exclude` globs.
     *
     * @example `["kb/sub/index.md"]`
     */
    excludeGlobs?: readonly string[];
  } = {}
): BundleContext {
  const { bundleDirs = ["kb"], excludeGlobs = [] } = params;

  return {
    bundleDirs,
    cwd: repo.root,
    excludeGlobs,
    output: {
      data: () => undefined,
      error: () => undefined,
      info: () => undefined,
    },
    repoRoot: repo.root,
  };
}

/** A finding of a rule on a file, as `okf check` reports it. */
function finding(params: {
  /** The file the finding is on. @example "kb/a.md" */
  path: string;

  /** The name of the rule that made it. @example "sources-sorted" */
  rule: string;
}): CheckFinding {
  return {
    code: "H002",
    line: 1,
    message: "out of order",
    path: params.path,
    rule: params.rule,
    severity: "warning",
  };
}

/** A context, with the lister for the indexes its bundles hold now. */
function inContext(context: BundleContext): {
  /** The context the fixes run in. @example `buildContext()` */
  context: BundleContext;

  /** Each path's index. @example `() => "kb/index.md"` */
  findIndex: IndexLister;
} {
  return { context, findIndex: unwrap(readHeldIndexes(context)).findIndex };
}

/** Read files in the bundle `kb` from the scratch repo, as `okf check` does. */
function readBundle(filePaths: readonly string[]): CheckedBundle {
  return {
    bundleDir: "kb",
    files: filePaths.map((filePath) =>
      readCheckedFile({
        bundleDir: "kb",
        doesExist: (target) => existsSync(path.join(repo.root, target)),
        filePath,
        text: repo.read(filePath),
      })
    ),
  };
}

/** A file in the bundle `kb`, as `okf check` read it. */
function readFile(params: {
  /** The file's path from the repo root. @example "kb/a.md" */
  filePath: string;

  /** The file's text. @example "# A" */
  text: string;
}): CheckedFile {
  return readCheckedFile({
    bundleDir: "kb",
    doesExist: () => true,
    ...params,
  });
}

describe("applyFixes", () => {
  test("fixes a record whose source changed since it was written", () => {
    // Given - a record with unsorted tags and a changed source
    repo.write("kb/a.md", UNSORTED);

    // When - fixing its tags, beside its source-changed finding
    const fixed = applyFixes({
      bundles: [readBundle(["kb/a.md"])],
      ...inContext(buildContext()),
      findings: [
        finding({ path: "kb/a.md", rule: "source-changed" }),
        finding({ path: "kb/a.md", rule: "tags-sorted" }),
      ],
      houseRules: { "tags-sorted": "warn" },
      isDryRun: false,
    });

    // Then - its tags sorted, as for any other record
    expect(fixed).toStrictEqual({
      isOk: true,
      value: {
        refusals: [],
        written: [
          {
            filePath: "kb/a.md",
            originalText: UNSORTED,
            text: record(["type: Decision", "tags: [a, b]"]),
          },
        ],
      },
    });
  });

  test.each([
    {
      description: "points a renamed source at its new path",
      expected: {
        refusals: [],
        text: record([
          "type: Decision",
          "sources: [{ resource: ../src/gone.ts }, { resource: ../src/lib/b.ts }]",
        ]),
      },
      renamedPaths: { "src/b.ts": "src/lib/b.ts" },
      sources: "[{ resource: ../src/gone.ts }, { resource: ../src/b.ts }]",
    },
    {
      description: "points a renamed source's title at its new path too",
      expected: {
        refusals: [],
        text: record([
          "type: Decision",
          "sources: [{ resource: ../src/lib/b.ts, title: src/lib/b.ts for b }]",
        ]),
      },
      renamedPaths: { "src/b.ts": "src/lib/b.ts" },
      sources: "[{ resource: ../src/b.ts, title: src/b.ts for b }]",
    },
    {
      description: "leaves a source alone when git couldn't place its commits",
      expected: undefined,
      renamedPaths: undefined,
      sources: "[{ resource: ../src/b.ts }]",
    },
    {
      description: "leaves a source alone that's still there",
      expected: undefined,
      renamedPaths: { "kb/a.md": "kb/b.md" },
      sources: "[{ resource: a.md }]",
    },
    {
      description: "leaves a source alone that no resource can name",
      expected: undefined,
      renamedPaths: { "src/b.ts": "src/new b.ts" },
      sources: "[{ resource: ../src/b.ts }]",
    },
    {
      description: "names a source it can't point at its new path",
      expected: {
        refusals: [
          "kb/a.md: the `resource` ../src/b.ts carries an anchor or isn't on one line; cite the new path by hand",
        ],
        text: undefined,
      },
      renamedPaths: { "src/b.ts": "src/lib/b.ts" },
      sources: "[{ resource: &b ../src/b.ts }]\nx-b: *b",
    },
  ])("$description", ({ expected, renamedPaths, sources }) => {
    // Given - a record whose source is gone, git having renamed some
    const text = record(["type: Decision", `sources: ${sources}`]);
    const file = readCheckedFile({
      bundleDir: "kb",
      doesExist: (target) => target === "kb/a.md",
      filePath: "kb/a.md",
      readUnseenCommits: () =>
        renamedPaths === undefined
          ? undefined
          : {
              comparedStamp: undefined,
              hasUncommittedStamp: false,
              importOnlyPaths: new Set(),
              importOnlyRenames: new Set(),
              lastSeen: undefined,
              renamedPaths: new Map(Object.entries(renamedPaths)),
              restamps: [],
              splitOrigins: new Map(),
              splitPaths: new Set(),
              splitTargets: new Map(),
              unseen: new Set(),
            },
      text,
    });

    repo.write("kb/a.md", text);

    // When - fixing its source-gone finding
    const fixed = applyFixes({
      bundles: [{ bundleDir: "kb", files: [file] }],
      ...inContext(buildContext()),
      findings: [finding({ path: "kb/a.md", rule: "source-gone" })],
      houseRules: {},
      isDryRun: false,
    });

    // Then - the source pointed where git renamed it, or left as it was
    expect(fixed).toStrictEqual({
      isOk: true,
      value: {
        refusals: expected?.refusals ?? [],
        written:
          expected?.text === undefined
            ? []
            : [
                {
                  filePath: "kb/a.md",
                  originalText: text,
                  text: expected.text,
                },
              ],
      },
    });
  });

  test("leaves a file that isn't a record alone", () => {
    // Given - a file with no frontmatter, reported as citing a gone source
    repo.write("kb/a.md", "# A\n");

    // When - fixing it
    const fixed = applyFixes({
      bundles: [readBundle(["kb/a.md"])],
      ...inContext(buildContext()),
      findings: [finding({ path: "kb/a.md", rule: "source-gone" })],
      houseRules: {},
      isDryRun: false,
    });

    // Then - nothing to point anywhere
    expect(fixed).toStrictEqual({
      isOk: true,
      value: { refusals: [], written: [] },
    });
  });

  test("links a record's issues, and sorts its tags", () => {
    // Given - a record with an unlinked issue and unsorted tags
    const text = `${UNSORTED}See #12.\n`;

    repo.write("kb/a.md", text);

    // When - fixing both findings
    const fixed = applyFixes({
      bundles: [readBundle(["kb/a.md"])],
      ...inContext(buildContext()),
      findings: [
        finding({ path: "kb/a.md", rule: "issue-links" }),
        finding({ path: "kb/a.md", rule: "tags-sorted" }),
      ],
      houseRules: {
        "issue-links": { level: "error", url: ISSUES },
        "tags-sorted": "warn",
      },
      isDryRun: false,
    });

    // Then - one write with both fixes
    const expected = `${record(["type: Decision", "tags: [a, b]"])}See [#12].\n\n[#12]: ${ISSUES}12\n`;

    expect(fixed).toStrictEqual({
      isOk: true,
      value: {
        refusals: [],
        written: [{ filePath: "kb/a.md", originalText: text, text: expected }],
      },
    });

    expect(repo.read("kb/a.md")).toBe(expected);
  });

  test("sorts a record's tags when its issues can't be linked", () => {
    // Given - an issue whose label links elsewhere, and unsorted tags
    const text = `${UNSORTED}See #12.\n\n[#12]: https://x.test/12\n`;

    repo.write("kb/a.md", text);

    // When - fixing both findings
    const fixed = applyFixes({
      bundles: [readBundle(["kb/a.md"])],
      ...inContext(buildContext()),
      findings: [
        finding({ path: "kb/a.md", rule: "issue-links" }),
        finding({ path: "kb/a.md", rule: "tags-sorted" }),
      ],
      houseRules: {
        "issue-links": { level: "error", url: ISSUES },
        "tags-sorted": "warn",
      },
      isDryRun: false,
    });

    // Then - the link refused, the tags sorted
    expect(fixed).toStrictEqual({
      isOk: true,
      value: {
        refusals: [
          "kb/a.md: [#12] is defined already, as a link somewhere else; link #12 by hand",
        ],
        written: [
          {
            filePath: "kb/a.md",
            originalText: text,
            text: text.replace("tags: [b, a]", "tags: [a, b]"),
          },
        ],
      },
    });
  });

  test("links a record's issues when its tags can't be sorted", () => {
    // Given - an unlinked issue, and unsorted tags with an anchor
    const text = `${record(["type: Decision", "tags: &t [b, a]"])}See #12.\n`;

    repo.write("kb/a.md", text);

    // When - fixing both findings
    const fixed = applyFixes({
      bundles: [readBundle(["kb/a.md"])],
      ...inContext(buildContext()),
      findings: [
        finding({ path: "kb/a.md", rule: "issue-links" }),
        finding({ path: "kb/a.md", rule: "tags-sorted" }),
      ],
      houseRules: {
        "issue-links": { level: "error", url: ISSUES },
        "tags-sorted": "warn",
      },
      isDryRun: false,
    });

    // Then - the tags refused, the issue linked
    expect(fixed).toStrictEqual({
      isOk: true,
      value: {
        refusals: [expect.stringMatching(/^kb\/a\.md: /u) as string],
        written: [
          {
            filePath: "kb/a.md",
            originalText: text,
            text: text.replace(
              "See #12.\n",
              `See [#12].\n\n[#12]: ${ISSUES}12\n`
            ),
          },
        ],
      },
    });
  });

  test("sorts a record's sources by id", () => {
    // Given - a record whose sources are out of order
    const text = record([
      "type: Decision",
      "sources:",
      "  - id: b",
      "  - id: a",
    ]);

    repo.write("kb/a.md", text);

    // When - fixing its sources-sorted finding
    const fixed = applyFixes({
      bundles: [readBundle(["kb/a.md"])],
      ...inContext(buildContext()),
      findings: [finding({ path: "kb/a.md", rule: "sources-sorted" })],
      houseRules: { "sources-sorted": "warn" },
      isDryRun: false,
    });

    // Then - the sources sorted, on disk too
    const sorted = record([
      "type: Decision",
      "sources:",
      "  - id: a",
      "  - id: b",
    ]);

    expect(fixed).toStrictEqual({
      isOk: true,
      value: {
        refusals: [],
        written: [{ filePath: "kb/a.md", originalText: text, text: sorted }],
      },
    });

    expect(repo.read("kb/a.md")).toBe(sorted);
  });

  test.each([
    {
      description: "a record reached through a symlink",
      prepare: (): void => {
        repo.write("kb/a.md", UNSORTED);
        symlinkSync("a.md", path.join(repo.root, "kb/link.md"));
      },
      reason:
        "kb/link.md is reached through a symlink, and is fixed only at its own path",
    },
    {
      description: "a record changed on disk since it was read",
      prepare: (): void => {
        repo.write("kb/link.md", `${UNSORTED}More.\n`);
      },
      reason:
        "kb/link.md changed on disk while it was checked; run okf check --fix again",
    },
    {
      description: "a record deleted since it was read",
      prepare: (): void => undefined,
      reason: expect.stringMatching(
        /^kb\/link\.md can't be read again: ENOENT/u
      ) as string,
    },
  ])("writes nothing to $description, naming why", ({ prepare, reason }) => {
    // Given - the record as the check read it, then the disk since
    repo.write("kb/index.md", ROOT_INDEX);
    prepare();

    // When - fixing its unsorted tags
    const fixed = applyFixes({
      bundles: [
        {
          bundleDir: "kb",
          files: [readFile({ filePath: "kb/link.md", text: UNSORTED })],
        },
      ],
      ...inContext(buildContext()),
      findings: [finding({ path: "kb/link.md", rule: "tags-sorted" })],
      houseRules: { "tags-sorted": "warn" },
      isDryRun: false,
    });

    // Then - refused, nothing written
    expect(fixed).toStrictEqual({
      isOk: true,
      value: { refusals: [reason], written: [] },
    });
  });

  test.skipIf(isRoot)("fails, naming every refusal, when a write fails", () => {
    // Given - a record refused, and an index that can't be written
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/a.md", record(["type: Decision", "title: A"]));
    repo.write("kb/b.md", record(["type: Decision", "tags: &t [b, a]"]));
    chmodSync(path.join(repo.root, "kb/index.md"), 0o444);

    // When - fixing both
    let fixed: ReturnType<typeof applyFixes>;

    try {
      fixed = applyFixes({
        bundles: [readBundle(["kb/a.md", "kb/b.md", "kb/index.md"])],
        ...inContext(buildContext()),
        findings: [
          finding({ path: "kb/a.md", rule: "index-entry-missing" }),
          finding({ path: "kb/b.md", rule: "tags-sorted" }),
        ],
        houseRules: { "index-entry-missing": "warn", "tags-sorted": "warn" },
        isDryRun: false,
      });
    } finally {
      chmodSync(path.join(repo.root, "kb/index.md"), 0o644);
    }

    // Then - the refusal and the failed write, together
    const unfixed = String.raw`^Not fixed: kb\/b\.md: `;
    const tags = "`tags`";
    const advice = String.raw` has an anchor or a tag; fix the record by hand\n`;
    const failure = String.raw`Couldn't write kb\/index\.md: `;

    expect(fixed).toStrictEqual({
      isOk: false,
      reason: expect.stringMatching(
        new RegExp(String.raw`${unfixed}${tags}${advice}${failure}`, "u")
      ) as string,
    });
  });

  test("fails when the bundles can't be listed for an index", () => {
    // Given - a record missing from its index
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/a.md", record(["type: Decision", "title: A"]));

    // When - fixing it, with a bundle that isn't there
    const fixed = applyFixes({
      bundles: [readBundle(["kb/a.md", "kb/index.md"])],
      context: buildContext({ bundleDirs: ["kb", "missing"] }),
      findIndex: () => "kb/index.md",
      findings: [finding({ path: "kb/a.md", rule: "index-entry-missing" })],
      houseRules: { "index-entry-missing": "warn" },
      isDryRun: false,
    });

    // Then - why
    expect(fixed).toStrictEqual({
      isOk: false,
      reason: expect.stringMatching(/^missing can't be listed: /u) as string,
    });
  });

  test("fails when git can't list the indexes the bundles hold", () => {
    // Given - a record missing from its index, in a folder git left
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/a.md", record(["type: Decision", "title: A"]));
    const bundles = [readBundle(["kb/a.md", "kb/index.md"])];
    rmSync(path.join(repo.root, ".git"), { force: true, recursive: true });

    // When - fixing it
    const fixed = applyFixes({
      bundles,
      context: buildContext(),
      findIndex: () => "kb/index.md",
      findings: [finding({ path: "kb/a.md", rule: "index-entry-missing" })],
      houseRules: { "index-entry-missing": "warn" },
      isDryRun: false,
    });

    // Then - not fixed, with git's failure
    expect(fixed).toStrictEqual({
      isOk: false,
      reason: expect.stringMatching(/git/u) as string,
    });
  });

  test("syncs the index whose line is stale, not the record's nearest", () => {
    // Given - a root index line for a record whose own folder has an index
    repo.write("kb/index.md", `${ROOT_INDEX}\n- [Old](sub/x.md) - Old.\n`);
    repo.write("kb/sub/index.md", "# Sub\n\n- [New](x.md) - New.\n");

    repo.write(
      "kb/sub/x.md",
      record(["type: Decision", "title: New", "description: New."])
    );

    // When - fixing the stale line
    const fixed = applyFixes({
      bundles: [readBundle(["kb/index.md", "kb/sub/index.md", "kb/sub/x.md"])],
      ...inContext(buildContext()),
      findings: [finding({ path: "kb/sub/x.md", rule: "index-entry-stale" })],
      houseRules: { "index-entry-stale": "warn" },
      isDryRun: false,
    });

    // Then - the root index, where the line is
    expect(fixed).toStrictEqual({
      isOk: true,
      value: {
        refusals: [],
        written: [
          {
            filePath: "kb/index.md",
            originalText: `${ROOT_INDEX}\n- [Old](sub/x.md) - Old.\n`,
            text: repo.read("kb/index.md"),
          },
        ],
      },
    });

    expect(repo.read("kb/index.md")).toContain("[New](sub/x.md)");
  });

  test("lists a record in the index above one okf.exclude leaves out", () => {
    // Given - a record whose folder's index okf.exclude leaves out
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/sub/index.md", "# Sub\n");
    repo.write("kb/sub/a.md", record(["type: Decision", "title: A"]));

    // When - fixing the root index the rule judged
    const fixed = applyFixes({
      bundles: [readBundle(["kb/index.md", "kb/sub/a.md"])],
      ...inContext(buildContext({ excludeGlobs: ["kb/sub/index.md"] })),
      findings: [finding({ path: "kb/sub/a.md", rule: "index-entry-missing" })],
      houseRules: { "index-entry-missing": "warn" },
      isDryRun: false,
    });

    // Then - the root index written, the excluded one left alone
    expect(fixed).toStrictEqual({
      isOk: true,
      value: {
        refusals: [],
        written: [
          {
            filePath: "kb/index.md",
            originalText: ROOT_INDEX,
            text: `${ROOT_INDEX}\n- [A](sub/a.md)\n`,
          },
        ],
      },
    });

    expect(repo.read("kb/sub/index.md")).toBe("# Sub\n");
  });

  test("names an index okf index can't read, which lists no record", () => {
    // Given - a nested index git doesn't track, whose tag index never closes
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/sub/index.md", "# Sub\n\n<!-- tag-index:start -->\n");

    // When - fixing it
    const fixed = applyFixes({
      bundles: [readBundle(["kb/index.md", "kb/sub/index.md"])],
      ...inContext(buildContext()),
      findings: [
        finding({ path: "kb/sub/index.md", rule: "index-entry-order" }),
      ],
      houseRules: { "index-entry-order": "warn" },
      isDryRun: false,
    });

    // Then - refused, naming it
    expect(fixed).toStrictEqual({
      isOk: true,
      value: {
        refusals: [
          "kb/sub/index.md can't be synced: it has a tag-index:start marker but no tag-index:end",
        ],
        written: [],
      },
    });
  });
});
