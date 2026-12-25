/*
 * The `unsigned-not-draft` rule through the commands: which records it picks
 * beside `okf status` and `okf dashboard`, how the config turns it on, and
 * that no command leaves a record it would report for good.
 */

import { beforeEach, describe, expect, test, vi } from "vitest";

import { useCli } from "#test/cli";
import { SECOND_SIGNER, SIGNERS } from "#test/dashboard";
import { ROOT_INDEX, STAMP_BY, VERIFIED_BY } from "#test/records";
import { concept, record, unwrap } from "#test/repo";

import type { CheckReport } from "../check-report.ts";
import type { StatusReport } from "../status.ts";

import { readDashboardRecords } from "../dashboard-records.ts";
import { EXIT_CODES } from "../exit-codes.ts";
import { createOutput } from "../output.ts";
import { buildBundleContext } from "./context.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli();

/** The record most tests here write. */
const RECORD_PATH = "docs/decisions/a.md";

/** When the records are generated, before any sign-off. */
const GENERATED = "generated: { by: a/1, at: 2026-10-01T10:00:00Z }";

/** A record signed off and then edited, left `stable`. */
const UNSIGNED = concept([
  'title: "A"',
  "status: stable",
  "generated: { by: a/1, at: 2026-10-05T10:00:00Z }",
  `verified: { by: ${VERIFIED_BY}, at: 2026-10-02T10:00:00Z }`,
]);

/**
 * Every `status` a record can have, as frontmatter lines, in pairs that each
 * hold one the rule reports.
 *
 * - `okf dashboard` starts about eight git processes for each record edited
 *   since its sign-off, so its test takes one pair at a time (#562).
 */
const STATUS_PAIRS = [
  { description: "no status or draft", statuses: [[], ["status: draft"]] },
  {
    description: "an empty status or deprecated",
    statuses: [["status:"], ["status: deprecated"]],
  },
  {
    description: "stable or an unknown status",
    statuses: [["status: stable"], ["status: published"]],
  },
];

beforeEach(() => {
  vi.stubEnv("GITHUB_ACTIONS", "");
  repo.write("docs/decisions/index.md", ROOT_INDEX);

  return () => {
    vi.unstubAllEnvs();
  };
});

/**
 * Commit a record for each mix of `status`, `generated` and `verified`.
 *
 * - Left uncommitted, each one is a change since the base commit, so
 *   `okf check` and `okf status` would each start a git process per record to
 *   read it there, 192 in all (#562).
 *
 * @param statuses - The `status` lines to mix, every one when left out.
 */
function commitEveryMix(
  statuses: readonly (readonly string[])[] = STATUS_PAIRS.flatMap(
    (pair) => pair.statuses
  )
): void {
  const stamps = [
    [],
    [GENERATED],
    ["generated: { by: a/1, at: 2026-10-05T10:00:00Z }"],
    ["generated: { by: a/1, at: 2999-01-01T00:00:00Z }"],
  ];
  const signed = "2026-10-02T10:00:00Z";
  const signOffs = [
    [],
    [`verified: { by: ${VERIFIED_BY}, at: ${signed} }`],
    [`verified: { by: ${SECOND_SIGNER}, at: ${signed} }`],
    [`verified: { by: ${VERIFIED_BY}, at: 2999-01-01T00:00:00Z }`],
  ];

  for (const [s, status] of statuses.entries()) {
    for (const [g, stamp] of stamps.entries()) {
      for (const [v, signOff] of signOffs.entries()) {
        repo.write(
          `docs/decisions/r-${s}-${g}-${v}.md`,
          concept([...status, ...stamp, ...signOff])
        );
      }
    }
  }

  repo.commitAll("add records");
}

/** List the paths a rule reports, by its code, sorted. */
function listPaths(params: {
  /** The rule's code. @example "H018" */
  code: string;

  /** What `okf check` found. @example `await readReport()` */
  report: CheckReport;
}): string[] {
  const { code, report } = params;

  return report.findings
    .filter((finding) => finding.code === code)
    .map((finding) => finding.path)
    .sort();
}

/** Run `okf check`, and read its JSON report. */
async function readReport(): Promise<CheckReport> {
  infos.length = 0;
  await runOkf({ args: ["check", "--format", "json"] });

  return JSON.parse(infos.join("\n")) as CheckReport;
}

/** Write the repo's `okf` config, over one bundle. */
function writeConfig(okf: Record<string, unknown>): void {
  repo.write(
    "package.json",
    JSON.stringify({ okf: { bundles: ["docs/decisions"], ...okf } })
  );
}

describe("unsigned-not-draft beside the other commands", () => {
  test("picks the records okf status says need a sign-off and aren't drafts", async () => {
    // Given - a committed record in every mix, and one signer
    writeConfig({
      rules: { "unsigned-not-draft": "error" },
      verifiedBy: VERIFIED_BY,
    });

    commitEveryMix();

    // When - checking them, and asking okf status
    const report = await readReport();

    infos.length = 0;
    await runOkf({ args: ["status", "--format", "json"] });

    const { records } = JSON.parse(infos.join("\n")) as StatusReport;
    const waiting = records.filter(({ state }) => state !== "verified");

    // Then - the same records, less the drafts and the retired ones
    const reported = listPaths({ code: "H018", report });

    expect(reported.length).toBeGreaterThan(0);

    expect(reported).toStrictEqual(
      waiting
        .filter(({ status }) => status !== "draft" && status !== "deprecated")
        .map(({ path }) => path)
        .sort()
    );

    // And - each draft it passes is one the sign-off comment lists
    expect(listPaths({ code: "T001", report })).toStrictEqual(
      expect.arrayContaining(
        waiting
          .filter(({ status }) => status === "draft")
          .map(({ path }) => path)
      )
    );
  });

  test("hides I204 only on the records it reports", async () => {
    // Given - a committed record in every mix
    commitEveryMix();

    // When - checking them with the rule off, then on
    writeConfig({ verifiedBy: VERIFIED_BY });

    const off = await readReport();

    writeConfig({
      rules: { "unsigned-not-draft": "error" },
      verifiedBy: VERIFIED_BY,
    });

    const on = await readReport();

    // Then - the ones left are those the rule doesn't report
    const before = listPaths({ code: "I204", report: off });
    const reported = new Set(listPaths({ code: "H018", report: on }));
    const left = before.filter((path) => !reported.has(path));

    expect(left.length).toBeGreaterThan(0);
    expect(left.length).toBeLessThan(before.length);
    expect(listPaths({ code: "I204", report: on })).toStrictEqual(left);
    expect(listPaths({ code: "H018", report: off })).toStrictEqual([]);
  });

  test.each(STATUS_PAIRS)(
    "picks the records okf dashboard lists, for two signers: $description",
    async ({ statuses }) => {
      // Given - a committed record in every mix of the pair, and two signers
      writeConfig({
        rules: { "unsigned-not-draft": "error" },
        signers: { ann: SECOND_SIGNER, jj: VERIFIED_BY },
        verifiedBy: VERIFIED_BY,
      });

      commitEveryMix(statuses);

      // When - checking them, and reading the dashboard's list
      const report = await readReport();
      const { waiting } = unwrap(
        readDashboardRecords({
          context: unwrap(
            buildBundleContext({
              bundles: [],
              cwd: repo.root,
              output: createOutput("okf"),
            })
          ),
          displayNames: {},
          signers: SIGNERS,
        })
      );

      // Then - the same records, less the drafts and the retired ones
      const reported = listPaths({ code: "H018", report });

      expect(reported.length).toBeGreaterThan(0);

      expect(reported).toStrictEqual(
        waiting
          .map(({ path }) => path)
          .filter(
            (path) => !/^status: (?:deprecated|draft)$/mu.test(repo.read(path))
          )
          .sort()
      );
    }
  );
});

describe("unsigned-not-draft in the config", () => {
  test.each([
    {
      code: EXIT_CODES.failure,
      description: "fails under the recommended preset",
      rules: "recommended",
    },
    {
      code: EXIT_CODES.ok,
      description: "passes under the preset with the rule off",
      rules: { extends: "recommended", "unsigned-not-draft": "off" },
    },
  ])("$description", async ({ code, rules }) => {
    // Given - a record edited since its sign-off, with all else in order
    writeConfig({ rules, verifiedBy: VERIFIED_BY });
    repo.write(RECORD_PATH, UNSIGNED);
    await runOkf({ args: ["index"] });
    await runOkf({ args: ["format"] });

    // When/Then - it fails only with the rule on, and for nothing else
    expect(await runOkf({ args: ["check"] })).toBe(code);

    const { findings } = await readReport();

    expect(
      findings
        .filter(({ severity }) => severity === "error")
        .map((finding) => finding.code)
    ).toStrictEqual(code === EXIT_CODES.ok ? [] : ["H018"]);
  });

  test("finds nothing under the preset when the config names no signer", async () => {
    // Given - the same record, and no signer
    writeConfig({ rules: "recommended" });
    repo.write(RECORD_PATH, UNSIGNED);

    // When/Then - nothing to judge it by
    expect(
      listPaths({ code: "H018", report: await readReport() })
    ).toStrictEqual([]);
  });

  test("isn't fixed by okf check --fix", async () => {
    // Given - a record the rule reports
    writeConfig({
      rules: { "unsigned-not-draft": "error" },
      verifiedBy: VERIFIED_BY,
    });

    repo.write(RECORD_PATH, UNSIGNED);

    // When - fixing
    const code = await runOkf({ args: ["check", "--fix"] });

    // Then - still reported, and untouched
    expect(code).toBe(EXIT_CODES.failure);
    expect(repo.read(RECORD_PATH)).toBe(UNSIGNED);
  });

  test.each(["check", "format"])(
    "stops okf %s on a signer that isn't an actor, with the rule on",
    async (command) => {
      // Given - a signer that's a bare name
      writeConfig({
        rules: { "unsigned-not-draft": "error" },
        verifiedBy: "Ann Lee",
      });

      // When - running it
      const code = await runOkf({ args: [command] });

      // Then - refused, naming the rule and the signer
      expect(code).toBe(EXIT_CODES.failure);

      const output = errors.join("\n");

      expect(output).toContain(
        "The house rule unsigned-not-draft can't tell whose sign-off counts"
      );

      expect(output).toContain("Ann Lee");
    }
  );

  test("leaves a signer that isn't an actor alone with the rule off", async () => {
    // Given - the same signer, and no rule that needs it
    writeConfig({ verifiedBy: "Ann Lee" });

    // When/Then - checked as ever
    expect(await runOkf({ args: ["check"] })).toBe(EXIT_CODES.ok);
  });

  test("stops no command that doesn't judge sign-offs", async () => {
    // Given - the rule on, and a signer that isn't an actor
    writeConfig({
      rules: { "unsigned-not-draft": "error" },
      verifiedBy: "Ann Lee",
    });

    repo.write(RECORD_PATH, UNSIGNED);

    // When/Then - okf touch still re-stamps
    expect(
      await runOkf({
        args: ["touch", "--draft", "--by", STAMP_BY, RECORD_PATH],
      })
    ).toBe(EXIT_CODES.ok);
  });
});

describe("what each command leaves, under unsigned-not-draft", () => {
  /** A signed-off record with no `status`. */
  const signedOff = record([
    "type: Decision",
    'title: "A"',
    GENERATED,
    `verified: { by: ${VERIFIED_BY}, at: 2026-10-02T10:00:00Z }`,
  ]);

  beforeEach(() => {
    writeConfig({
      rules: { "unsigned-not-draft": "error" },
      verifiedBy: VERIFIED_BY,
    });

    repo.write(RECORD_PATH, signedOff);
    repo.commitAll("add a record");
  });

  test.each([
    {
      args: [
        "new",
        "docs/decisions/b.md",
        "--type",
        "Decision",
        "--by",
        STAMP_BY,
      ],
      command: "new",
    },
    {
      args: ["touch", "--draft", "--by", STAMP_BY, RECORD_PATH],
      command: "touch --draft",
    },
    {
      args: ["verify", "--yes", "--no-commit", RECORD_PATH],
      command: "verify",
    },
    {
      args: ["verify", "--revoke", "--yes", "--no-commit", RECORD_PATH],
      command: "verify --revoke",
    },
    {
      args: ["deprecate", "--by", STAMP_BY, RECORD_PATH],
      command: "deprecate",
    },
    { args: ["migrate", "--write"], command: "migrate" },
    {
      args: ["mv", "--stub", RECORD_PATH, "docs/decisions/c.md"],
      command: "mv --stub",
    },
  ])("okf $command leaves nothing to report", async ({ args }) => {
    // When - running it on a signed-off record with no status
    const code = await runOkf({ args });

    // Then - it ran, and left no record waiting unseen
    expect([EXIT_CODES.ok, EXIT_CODES.nothingToVerify]).toContain(code);

    expect(
      listPaths({ code: "H018", report: await readReport() })
    ).toStrictEqual([]);
  });

  test("okf touch leaves a finding that okf touch --draft clears", async () => {
    // When - re-stamping it without drafting
    await runOkf({ args: ["touch", "--by", STAMP_BY, RECORD_PATH] });

    // Then - reported, since no sign-off covers it now
    expect(
      listPaths({ code: "H018", report: await readReport() })
    ).toStrictEqual([RECORD_PATH]);

    // When - drafting it, as the finding says
    await runOkf({ args: ["touch", "--draft", "--by", STAMP_BY, RECORD_PATH] });

    // Then - nothing left to report
    expect(
      listPaths({ code: "H018", report: await readReport() })
    ).toStrictEqual([]);
  });
});
