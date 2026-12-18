import { execFileSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, onTestFinished, test } from "vitest";

import { useCli } from "#test/cli";
import { record, VERIFIED_BY } from "#test/repo";

import type { Candidate } from "./records.ts";
import type { StatusRecord, StatusReport } from "./status.ts";

import { EXIT_CODES } from "./exit-codes.ts";
import { loadCandidate } from "./repo.ts";
import { readRenewals, SHALLOW_CLONE } from "./status-renewal.ts";

/** Each test repo's `package.json`: one bundle, `VERIFIED_BY` its signer. */
const CONFIG = JSON.stringify({
  okf: { bundles: ["docs/decisions"], verifiedBy: VERIFIED_BY },
});

/** When the citing records were generated. */
const GENERATED = "2026-10-01T10:00:00Z";

/** When `VERIFIED_BY` signed the citing records off. */
const SIGNED = "2026-10-02T10:00:00Z";

/** The current test's scratch repo, made with `CONFIG`, and its lines. */
const { errors, infos, repo, runOkf } = useCli(CONFIG);

/**
 * A record that cites `src/a.ts`, signed off by `VERIFIED_BY` at `SIGNED`,
 * with the `status` and `generated.at` given.
 */
function citingRecord(params: {
  /** Its `generated.at`. @example "2026-10-01T10:00:00Z" */
  generatedAt: string;

  /** Its `status`. @example "stable" */
  status: string;
}): string {
  return record([
    "type: Decision",
    "sources:",
    "  - id: a",
    "    resource: ../../src/a.ts",
    "    title: src/a.ts",
    `status: ${params.status}`,
    `generated: { by: claude-code/model, at: ${params.generatedAt} }`,
    `verified: { by: ${VERIFIED_BY}, at: ${SIGNED} }`,
  ]);
}

/** Find one record in a JSON report by its path. */
function findRecord(params: {
  /** The record's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /** The report to search. @example `{ records: […], … }` */
  report: StatusReport;
}): StatusRecord | undefined {
  return params.report.records.find(({ path }) => path === params.filePath);
}

/** Run `okf status --format json` and parse what it prints. */
async function readReport(
  params: {
    /** The arguments after `--format json`. @example ["docs/a.md"] */
    args?: readonly string[];

    /** Where to run it; the repo root when left out. @example "/tmp/clone" */
    cwd?: string;
  } = {}
): Promise<StatusReport> {
  const { args = [], cwd = repo.root } = params;
  const code = await runOkf({
    args: ["status", "--format", "json", ...args],
    cwd,
  });

  expect(code).toBe(EXIT_CODES.ok);

  return JSON.parse(infos.join("")) as StatusReport;
}

/**
 * Commit `src/a.ts` and records that cite it, signed off, then commit a
 * change to `src/a.ts`.
 */
function signOffThenChangeSource(
  records: Readonly<Record<string, string>>
): void {
  repo.write("src/a.ts", "export const a = 1;\n");

  for (const [filePath, text] of Object.entries(records)) {
    repo.write(filePath, text);
  }

  repo.commitAll("sign off");
  repo.write("src/a.ts", "export const a = 2;\n");
  repo.commitAll("change a");
}

describe("okf status, for a record whose cited file changed", () => {
  test("lists a signed-off one as renew, naming the file, in JSON", async () => {
    // Given - a signed-off record, then a commit changing the file it cites
    signOffThenChangeSource({
      "docs/decisions/a.md": citingRecord({
        generatedAt: GENERATED,
        status: "stable",
      }),
    });

    // When - reading the report
    const report = await readReport();

    // Then - renew, with the changed file, and nothing it couldn't judge
    expect(errors).toStrictEqual([]);
    expect(report.schemaVersion).toBe(4);
    expect(report.renewalFailures).toStrictEqual([]);

    expect(
      findRecord({ filePath: "docs/decisions/a.md", report })
    ).toMatchObject({
      changedSources: ["src/a.ts"],
      group: "renew",
      state: "renew",
    });
  });

  test("lists it under its own heading in text, naming the file", async () => {
    // Given - a signed-off record, then a commit changing the file it cites
    signOffThenChangeSource({
      "docs/decisions/a.md": citingRecord({
        generatedAt: GENERATED,
        status: "stable",
      }),
    });

    // When - listing the records
    const code = await runOkf({ args: ["status"] });

    // Then - the renew group, and the changed file on the record's line
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);

    expect(infos.join("\n").split("\n")).toStrictEqual([
      "[okf] Cited file changed since sign-off (1)",
      `[okf]   docs/decisions/a.md: status stable, signed off ${SIGNED}, generated ${GENERATED}, cited src/a.ts changed since`,
    ]);
  });

  test("keeps a draft under draft, and a changed one as changed", async () => {
    // Given - a draft whose sign-off is current, and a record regenerated
    // after its sign-off, both citing a file a later commit changes
    signOffThenChangeSource({
      "docs/decisions/changed.md": citingRecord({
        generatedAt: "2026-10-03T10:00:00Z",
        status: "draft",
      }),
      "docs/decisions/draft.md": citingRecord({
        generatedAt: GENERATED,
        status: "draft",
      }),
    });

    // When - reading the report
    const report = await readReport();

    // Then - the draft renews but stays a draft; the changed one needs a
    // sign-off for its own edit first
    expect(
      findRecord({ filePath: "docs/decisions/draft.md", report })
    ).toMatchObject({
      changedSources: ["src/a.ts"],
      group: "draft",
      state: "renew",
    });

    expect(
      findRecord({ filePath: "docs/decisions/changed.md", report })
    ).toMatchObject({ changedSources: [], group: "changed", state: "changed" });
  });

  test("doesn't count an uncommitted change, as okf verify doesn't", async () => {
    // Given - a signed-off record, then an uncommitted change to its source
    repo.write("src/a.ts", "export const a = 1;\n");

    repo.write(
      "docs/decisions/a.md",
      citingRecord({ generatedAt: GENERATED, status: "stable" })
    );

    repo.commitAll("sign off");
    repo.write("src/a.ts", "export const a = 2;\n");

    // When - reading the report
    const report = await readReport();

    // Then - still settled
    expect(
      findRecord({ filePath: "docs/decisions/a.md", report })
    ).toMatchObject({
      changedSources: [],
      group: "settled",
      state: "verified",
    });
  });

  test.each([
    {
      args: ["--renew"],
      description: "only the records to renew, a draft included",
      expected: ["draft.md", "renew.md"],
    },
    {
      args: ["--renew", "--changed"],
      description: "those and the changed ones, with --changed",
      expected: ["changed.md", "draft.md", "renew.md"],
    },
    {
      args: ["--renew", "docs/decisions/draft.md"],
      description: "the one record named",
      expected: ["draft.md"],
    },
    {
      args: ["--renew", "docs/decisions/changed.md"],
      description: "nothing for a named record that changed itself",
      expected: [],
    },
  ])("--renew lists $description", async ({ args, expected }) => {
    // Given - a record in each state, all but one citing a file changed since
    const renew = citingRecord({ generatedAt: GENERATED, status: "stable" });

    signOffThenChangeSource({
      "docs/decisions/changed.md": citingRecord({
        generatedAt: "2026-10-03T10:00:00Z",
        status: "stable",
      }),
      "docs/decisions/draft.md": citingRecord({
        generatedAt: GENERATED,
        status: "draft",
      }),
      "docs/decisions/never.md": renew.replace(/^verified: .*\n/mu, ""),
      "docs/decisions/renew.md": renew,
      "docs/decisions/settled.md": renew.replace("src/a.ts", "src/b.ts"),
    });

    // When - listing them through the filter
    const report = await readReport({ args });

    // Then - those records alone, in the same shape
    expect(report.schemaVersion).toBe(4);

    expect(
      report.records.map(({ path: filePath }) => path.basename(filePath))
    ).toStrictEqual(expected);
  });

  test("judges one named record by its own sources", async () => {
    // Given - two signed-off records, both citing a file a later commit
    // changes
    const text = citingRecord({ generatedAt: GENERATED, status: "stable" });

    signOffThenChangeSource({
      "docs/decisions/a.md": text,
      "docs/decisions/b.md": text,
    });

    // When - naming one
    const report = await readReport({ args: ["docs/decisions/b.md"] });

    // Then - only it, as renew
    expect(report.records).toMatchObject([
      { group: "renew", path: "docs/decisions/b.md" },
    ]);
  });

  test("still renews when an uncommitted edit follows the committed change", async () => {
    // Given - a signed-off record, a commit changing its source, then an
    // uncommitted edit to the same source
    signOffThenChangeSource({
      "docs/decisions/a.md": citingRecord({
        generatedAt: GENERATED,
        status: "stable",
      }),
    });

    repo.write("src/a.ts", "export const a = 3;\n");

    // When - reading the report
    const report = await readReport();

    // Then - the committed change still counts
    expect(
      findRecord({ filePath: "docs/decisions/a.md", report })
    ).toMatchObject({ changedSources: ["src/a.ts"], group: "renew" });
  });

  test.each([
    {
      change: () => {
        repo.write("src/a.ts", "export const a  =  1;\n");
      },
      description: "a reformat",
      edited: "src/a.ts",
    },
    {
      change: () => {
        repo.git("mv", "src/a.ts", "src/b.ts");

        repo.write(
          "docs/decisions/a.md",
          repo.read("docs/decisions/a.md").replaceAll("src/a.ts", "src/b.ts")
        );
      },
      description: "a rename the record follows",
      edited: "src/b.ts",
    },
    {
      change: () => {
        repo.write("src/a.ts", "export const a = 1;\n");
        repo.write("src/b.ts", "export const b = 2;\n");

        repo.write(
          "docs/decisions/a.md",
          repo
            .read("docs/decisions/a.md")
            .replace(
              "status: stable",
              "  - { id: b, resource: ../../src/b.ts }\nstatus: stable"
            )
        );
      },
      description: "a split the record follows",
      edited: "src/a.ts",
      source: "export const a = 1;\nexport const b = 2;\n",
    },
  ])(
    "keeps it settled when an uncommitted edit follows $description",
    async ({ change, edited, source = "export const a = 1;\n" }) => {
      // Given - a signed-off record, a commit T007 doesn't report, then an
      // uncommitted edit to the cited file
      repo.write("src/a.ts", source);

      repo.write(
        "docs/decisions/a.md",
        citingRecord({ generatedAt: GENERATED, status: "stable" })
      );

      repo.commitAll("sign off");
      change();
      repo.commitAll("change what it cites");
      repo.write(edited, "export const a = 3;\n");

      // When - reading the report
      const report = await readReport();

      // Then - settled, as before the edit
      expect(
        findRecord({ filePath: "docs/decisions/a.md", report })
      ).toMatchObject({ changedSources: [], group: "settled" });
    }
  );

  test("lists a file it couldn't read once, under skipped alone", async () => {
    // Given - a signed-off record, and a file in the bundle no one can read
    signOffThenChangeSource({
      "docs/decisions/a.md": citingRecord({
        generatedAt: GENERATED,
        status: "stable",
      }),
      "docs/decisions/b.md": citingRecord({
        generatedAt: GENERATED,
        status: "stable",
      }),
    });

    const locked = path.join(repo.root, "docs/decisions/b.md");
    chmodSync(locked, 0o000);

    try {
      // When - reading the report
      const report = await readReport();

      // Then - the readable record renews, and the other is only skipped
      expect(report.renewalFailures).toStrictEqual([]);
      expect(errors).toStrictEqual([]);

      expect(report.skipped).toMatchObject([{ path: "docs/decisions/b.md" }]);

      expect(
        findRecord({ filePath: "docs/decisions/a.md", report })
      ).toMatchObject({ group: "renew" });
    } finally {
      chmodSync(locked, 0o644);
    }
  });

  test("says why in a shallow clone, rather than calling it settled unsaid", async () => {
    // Given - a shallow clone of a repo with a record to renew
    signOffThenChangeSource({
      "docs/decisions/a.md": citingRecord({
        generatedAt: GENERATED,
        status: "stable",
      }),
    });

    const parent = realpathSync(mkdtempSync(path.join(tmpdir(), "okf-clone-")));
    const clone = path.join(parent, "clone");

    onTestFinished(() => {
      rmSync(parent, { force: true, recursive: true });
    });

    execFileSync(
      "git",
      ["clone", "--quiet", "--depth", "1", `file://${repo.root}`, clone],
      { stdio: "ignore" }
    );

    // When - reading the clone's report
    const report = await readReport({ cwd: clone });

    // Then - the reason on stderr and in the JSON
    expect(errors).toStrictEqual([`[okf] ${SHALLOW_CLONE}`]);
    expect(report.renewalFailures).toStrictEqual([SHALLOW_CLONE]);

    // When - listing only the records to renew, as text
    errors.length = 0;
    infos.length = 0;
    const code = await runOkf({ args: ["status", "--renew"], cwd: clone });

    // Then - none, with the reason on stderr
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([`[okf] ${SHALLOW_CLONE}`]);
    expect(infos).toStrictEqual(["[okf] No records match."]);
  });
});

describe("readRenewals", () => {
  /** A context for a folder, which nothing prints to. */
  function contextFor(
    root: string
  ): Parameters<typeof readRenewals>[0]["context"] {
    return {
      bundleDirs: ["docs/decisions"],
      cwd: root,
      excludeGlobs: [],
      output: {
        data: () => undefined,
        error: () => undefined,
        info: () => undefined,
      },
      repoRoot: root,
    };
  }

  /** Load one signed-off record from a folder git doesn't track. */
  function loadUntracked(): {
    /** The record, as loaded. @example `{ filePath: "docs/a.md", … }` */
    candidate: Candidate;

    /** The folder it's in. @example "/tmp/okf-no-git-1a2b" */
    root: string;
  } {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), "okf-no-git-")));

    onTestFinished(() => {
      rmSync(root, { force: true, recursive: true });
    });

    mkdirSync(path.join(root, "docs/decisions"), { recursive: true });

    writeFileSync(
      path.join(root, "docs/decisions/a.md"),
      citingRecord({ generatedAt: GENERATED, status: "stable" })
    );

    const loaded = loadCandidate({
      filePath: "docs/decisions/a.md",
      isReadOnly: true,
      repoRoot: root,
      verifiedBy: VERIFIED_BY,
    });

    if (loaded.kind !== "record") {
      throw new Error(loaded.reason);
    }

    return { candidate: loaded.candidate, root };
  }

  test("reads nothing when no record's sign-off is current", () => {
    // Given - a folder git can't read, and a record never signed off
    const { candidate, root } = loadUntracked();

    // When - reading the renewals
    const renewals = readRenewals({
      candidates: [{ ...candidate, state: "unverified" }],
      context: contextFor(root),
      onlyPath: undefined,
    });

    // Then - nothing read, so nothing failed
    expect(renewals.failures).toStrictEqual([]);
    expect(renewals.changedSources.size).toBe(0);
  });

  test("says why when git can't read the bundles", () => {
    // Given - a signed-off record in a folder git can't read
    const { candidate, root } = loadUntracked();

    // When - reading the renewals
    const renewals = readRenewals({
      candidates: [candidate],
      context: contextFor(root),
      onlyPath: undefined,
    });

    // Then - one failure, naming why
    expect(renewals.failures).toStrictEqual([
      expect.stringMatching(
        /^Couldn't tell which records' cited files changed: /u
      ),
    ]);

    expect(renewals.changedSources.size).toBe(0);
  });
});
