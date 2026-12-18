import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, onTestFinished, test } from "vitest";

import { useCli } from "#test/cli";
import {
  commitEveryState,
  DASHBOARD_CONFIG,
  dashboardRecord,
  SECOND_SIGNER,
  SIGNED,
  SIGNERS,
  SOURCE,
} from "#test/dashboard";
import { useOutput } from "#test/output";
import { unwrap, VERIFIED_BY } from "#test/repo";

import type { StatusReport } from "./status.ts";

import { buildBundleContext } from "./cli/context.ts";
import {
  type DashboardRecords,
  readDashboardRecords,
  type WaitingRecord,
} from "./dashboard-records.ts";
import { signRecords } from "./sign-off-records.ts";

/** The current test's scratch repo, and the lines `okf` prints in it. */
const { infos, repo, runOkf } = useCli(DASHBOARD_CONFIG);

/** Where reading the records prints. */
const { output } = useOutput();

/** Find one record's entry by its file's name. */
function find(params: {
  /** The record's name in the bundle. @example "draft" */
  name: string;

  /** What was read. @example `read()` */
  records: DashboardRecords;
}): undefined | WaitingRecord {
  return params.records.waiting.find(
    (waiting) => waiting.path === `docs/decisions/${params.name}.md`
  );
}

/** Read the records that wait in the test's repo, or in another folder. */
function read(
  cwd: string = repo.root
): ReturnType<typeof readDashboardRecords> {
  const context = unwrap(buildBundleContext({ bundles: [], cwd, output }));

  return readDashboardRecords({
    context,
    displayNames: context.displayNames ?? {},
    signers: SIGNERS,
  });
}

describe("readDashboardRecords", () => {
  test("lists each record no signer's sign-off settles, with why", () => {
    // Given - a record in every state, for two signers
    commitEveryState(repo);

    // When - reading which wait
    const records = unwrap(read());

    // Then - each that waits, at the commit checked out
    expect(records.head).toBe(repo.git("rev-parse", "HEAD").trim());

    expect(
      records.waiting.map(({ path: file, why }) => [
        path.basename(file, ".md"),
        why.kind,
      ])
    ).toStrictEqual([
      ["agent-only", "unverified"],
      ["changed", "changed"],
      ["deprecated", "unverified"],
      ["draft", "unverified"],
      ["future", "unverified"],
      ["renew-second", "renew"],
      ["renew", "renew"],
      ["é space", "unverified"],
    ]);

    // And - the second signer's sign-off and the cited file, by name
    expect(find({ name: "renew-second", records })?.why).toStrictEqual({
      cited: [SOURCE],
      kind: "renew",
      signOff: { at: SIGNED, by: SECOND_SIGNER },
    });

    // And - what changed in the edited one since it was signed off
    expect(find({ name: "changed", records })?.why).toStrictEqual({
      diff: expect.stringContaining("-Body text.\n+New body text.") as unknown,
      kind: "changed",
      signOff: { at: SIGNED, by: VERIFIED_BY },
    });

    // And - why the one no sign-off would take can't be verified
    expect(find({ name: "future", records })?.refusal).toMatch(/generated/u);
    expect(find({ name: "draft", records })?.refusal).toBeUndefined();

    // And - the record whose frontmatter can't be read, as unread
    expect(records.unread).toStrictEqual([
      expect.stringContaining("docs/decisions/unreadable.md") as unknown,
    ]);
  });

  test("agrees with okf status for every signer", async () => {
    // Given - a record in every state
    commitEveryState(repo);

    const listed = unwrap(read()).waiting.map(({ path: file }) => file);

    // When - asking okf status for each signer
    const needed = new Map<string, number>();

    for (const signer of SIGNERS) {
      infos.length = 0;

      await runOkf({
        args: ["status", "--format", "json", "--by", signer],
      });

      const report = JSON.parse(infos.join("")) as StatusReport;

      for (const { path: file, state } of report.records) {
        needed.set(
          file,
          (needed.get(file) ?? 0) + (state === "verified" ? 0 : 1)
        );
      }
    }

    // Then - a record waits exactly when every signer's report says it does
    expect(listed.sort()).toStrictEqual(
      [...needed]
        .filter(([, count]) => count === SIGNERS.length)
        .map(([file]) => file)
        .sort()
    );
  });

  test("refuses exactly the records okf sign-off would", () => {
    // Given - a record in every state, and what okf sign-off reads of each
    commitEveryState(repo);

    const { waiting } = unwrap(read());
    const files = new Map(
      waiting.map(({ blob, path: file, text }) => [
        file,
        { bytes: Buffer.from(text), sha: blob, type: "file" },
      ])
    );

    // When - signing each off in memory, as okf sign-off does
    const signed = signRecords({
      actor: VERIFIED_BY,
      at: "2026-12-15T10:00:00Z",
      config: {
        bundleDirs: ["docs/decisions"],
        excludeGlobs: [],
        style: "match",
      },
      files,
      paths: [...files.keys()],
      renewals: new Set(
        waiting.flatMap(({ path: file, why }) =>
          why.kind === "renew" ? [file] : []
        )
      ),
    });

    // Then - the two agree on every record
    expect(signed.refused.map(({ path: file }) => file).sort()).toStrictEqual(
      waiting
        .filter(({ refusal }) => refusal !== undefined)
        .map(({ path: file }) => file)
        .sort()
    );
  });

  test("names the newest of two sign-offs that no longer hold", () => {
    // Given - a record both signed off, the second later, then edited
    const signed = dashboardRecord({ by: SIGNERS }).replace(
      `by: ${SECOND_SIGNER}, at: ${SIGNED}`,
      `by: ${SECOND_SIGNER}, at: 2026-10-03T10:00:00Z`
    );

    repo.write("docs/decisions/a.md", signed);
    repo.commitAll("sign off");

    repo.write(
      "docs/decisions/a.md",
      signed.replace("2026-10-01T10:00:00Z", "2026-10-05T10:00:00Z")
    );

    repo.commitAll("edit");

    // When - reading which wait
    const records = unwrap(read());

    // Then - the second signer's sign-off
    expect(find({ name: "a", records })?.why).toMatchObject({
      kind: "changed",
      signOff: { at: "2026-10-03T10:00:00Z", by: SECOND_SIGNER },
    });
  });

  test("says a sign-off dated ahead of the clock is, not that it changed", () => {
    // Given - a record signed off with a date years from now
    repo.write(
      "docs/decisions/a.md",
      dashboardRecord({ by: [VERIFIED_BY] }).replace(
        SIGNED,
        "2099-01-01T00:00:00Z"
      )
    );

    repo.commitAll("sign off");

    // When - reading which wait
    const records = unwrap(read());

    // Then - listed, with that sign-off
    expect(find({ name: "a", records })?.why).toStrictEqual({
      kind: "ahead",
      signOff: { at: "2099-01-01T00:00:00Z", by: VERIFIED_BY },
    });
  });

  test("gives no diff for a record no commit holds as signed off", () => {
    // Given - a record committed already changed since its sign-off
    repo.write(
      "docs/decisions/a.md",
      dashboardRecord({
        by: [VERIFIED_BY],
        generatedAt: "2026-10-05T10:00:00Z",
      })
    );

    repo.commitAll("add a record");

    // When - reading which wait
    const records = unwrap(read());

    // Then - changed, with nothing to compare
    expect(find({ name: "a", records })?.why).toStrictEqual({
      diff: undefined,
      kind: "changed",
      signOff: { at: SIGNED, by: VERIFIED_BY },
    });

    expect(records.unread).toStrictEqual([]);
  });

  test("carries the display name the sign-off's own event holds", () => {
    // Given - a record signed off with a name in its event, then changed
    repo.write(
      "docs/decisions/a.md",
      dashboardRecord({
        by: [VERIFIED_BY],
        generatedAt: "2026-10-05T10:00:00Z",
      }).replace(
        `by: ${VERIFIED_BY}, at: ${SIGNED} }`,
        `by: ${VERIFIED_BY}, at: ${SIGNED}, x-okf-display-name: "Ada Lovelace" }`
      )
    );

    repo.commitAll("add a record");

    // When - reading which wait
    const records = unwrap(read());

    // Then - the sign-off carries the name beside the actor
    expect(find({ name: "a", records })?.why).toMatchObject({
      kind: "changed",
      signOff: { at: SIGNED, by: VERIFIED_BY, displayName: "Ada Lovelace" },
    });
  });

  test.each([
    {
      description: "lists it as signable when the map gives each name",
      displayNames: { [SECOND_SIGNER]: "Ann B", [VERIFIED_BY]: "Jay C" },
      shouldRefuse: false,
    },
    {
      description: "refuses it when the map gives none to keep",
      displayNames: undefined,
      shouldRefuse: true,
    },
  ])("$description", ({ displayNames, shouldRefuse }) => {
    // Given - both signers' names, each beside a comment, and a cited file
    // changed
    const config = JSON.parse(DASHBOARD_CONFIG) as {
      /** The config's block. @example `{ bundles: ["docs"] }` */
      okf: object;
    };

    repo.write(
      "package.json",
      JSON.stringify({ okf: { ...config.okf, displayNames } })
    );

    repo.write(SOURCE, "export const a = 1;\n");

    repo.write(
      "docs/decisions/a.md",
      dashboardRecord({ cites: true }).replace(
        "\n---",
        [
          "",
          "verified:",
          ...[
            [VERIFIED_BY, "Jay C"],
            [SECOND_SIGNER, "Ann B"],
          ].flatMap(([by, name]) => [
            `  - by: ${String(by)}`,
            `    at: ${SIGNED}`,
            `    x-okf-display-name: "${String(name)}" # in person`,
          ]),
          "---",
        ].join("\n")
      )
    );

    repo.commitAll("add a record");
    repo.write(SOURCE, "export const a = 2;\n");
    repo.commitAll("change a cited file");

    // When - reading which wait
    const waiting = find({ name: "a", records: unwrap(read()) });

    // Then - refused only when a sign-off would have to take a name out
    expect(waiting?.why.kind).toBe("renew");
    expect(waiting?.refusal === undefined).toBe(!shouldRefuse);
  });

  test("leaves out a record git ignores, which no commit holds", () => {
    // Given - an ignored record in the bundle
    repo.write(".gitignore", "docs/decisions/mine.md\n");
    repo.write("docs/decisions/a.md", dashboardRecord({}));
    repo.commitAll("add a record");
    repo.write("docs/decisions/mine.md", dashboardRecord({}));

    // When - reading which wait
    const records = unwrap(read());

    // Then - the committed one alone
    expect(records.waiting.map(({ path: file }) => file)).toStrictEqual([
      "docs/decisions/a.md",
    ]);
  });

  test("refuses a bundle with uncommitted changes", () => {
    // Given - a record no commit holds yet
    repo.write("docs/decisions/a.md", dashboardRecord({}));

    // When/Then - why it can't list what a commit holds
    expect(read()).toStrictEqual({
      isOk: false,
      reason:
        "docs/decisions/a.md has uncommitted changes, and okf dashboard lists the records a commit holds; commit or stash them first.",
    });
  });

  test("names a record whose diff can't be read, and still lists it", () => {
    // Given - a record changed since its sign-off, and a lost old version
    commitEveryState(repo);

    const signed = repo
      .git("log", "--format=%H", "--", "docs/decisions/changed.md")
      .trim()
      .split("\n")
      .at(-1);
    const id = repo
      .git("rev-parse", `${String(signed)}:docs/decisions/changed.md`)
      .trim();

    rmSync(path.join(repo.root, ".git/objects", id.slice(0, 2), id.slice(2)));

    // When - reading which wait
    const records = unwrap(read());

    // Then - listed with no diff, and why
    expect(find({ name: "changed", records })?.why).toMatchObject({
      diff: undefined,
      kind: "changed",
    });

    expect(records.unread).toContainEqual(
      expect.stringMatching(/^docs\/decisions\/changed\.md: Couldn't read /u)
    );
  });

  test("refuses a repo whose git status can't be read", () => {
    // Given - a corrupt index
    commitEveryState(repo);
    const context = unwrap(
      buildBundleContext({ bundles: [], cwd: repo.root, output })
    );

    repo.write(".git/index", "garbage\n");

    // When/Then - git's failure
    expect(
      readDashboardRecords({ context, displayNames: {}, signers: SIGNERS })
    ).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining("index file smaller") as unknown,
    });
  });

  test("refuses a bundle that isn't there", () => {
    // Given - a commit, and a bundle folder gone since the config was read
    commitEveryState(repo);

    const context = unwrap(
      buildBundleContext({ bundles: [], cwd: repo.root, output })
    );

    // When/Then - why the folder can't be listed
    expect(
      readDashboardRecords({
        context: { ...context, bundleDirs: ["docs/gone"] },
        displayNames: {},
        signers: SIGNERS,
      })
    ).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining("docs/gone") as unknown,
    });
  });

  test("refuses a shallow clone, whose history can't show what changed", () => {
    // Given - a clone of the last commit alone
    commitEveryState(repo);

    const folder = mkdtempSync(
      path.join(realpathSync(tmpdir()), "okf-shallow-")
    );

    onTestFinished(() => {
      rmSync(folder, { force: true, recursive: true });
    });

    execFileSync("git", [
      "clone",
      "--quiet",
      "--depth=1",
      `file://${repo.root}`,
      folder,
    ]);

    // When/Then - what to check out instead
    expect(read(folder)).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining("fetch-depth: 0") as unknown,
    });
  });
});
