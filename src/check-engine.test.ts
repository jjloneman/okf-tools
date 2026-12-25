import { describe, expect, test } from "vitest";

import { buildCheckReport, type CheckRule } from "./check-engine.ts";
import { readCheckedFile } from "./check-file.ts";
import { CHECK_SCHEMA_VERSION } from "./check-report.ts";

describe("buildCheckReport", () => {
  test("runs file and bundle rules, sorted by path then line", () => {
    // Given - two bundles, and rules finding things in both, some file-wide
    const bundles = [
      {
        bundleDir: "kb",
        files: ["kb/b.md", "kb/a.md"].map((filePath) =>
          readCheckedFile({
            bundleDir: "kb",
            doesExist: () => false,
            filePath,
            text: "",
          })
        ),
      },
      { bundleDir: "notes", files: [] },
    ];
    const rules: CheckRule[] = [
      {
        checkBundle: (bundle) => [
          { line: null, message: "missing", path: `${bundle.bundleDir}/a.md` },
        ],
        code: "E001",
        name: "bundle-rule",
        severity: "error",
      },
      {
        checkFile: (file) => [
          { line: 3, message: `late in ${file.filePath}` },
          { line: null, message: `all of ${file.filePath}` },
          { line: 1, message: `early in ${file.filePath}` },
        ],
        code: "W001",
        name: "file-rule",
        severity: "warning",
      },
      { code: "I001", name: "silent-rule", severity: "info" },
    ];

    // When - building the report
    const report = buildCheckReport({
      bundles,
      rules,
      skipped: [{ path: "kb/c.md", reason: "kb/c.md can't be read" }],
    });

    // Then - each bundle's findings in order, then the totals
    const warning = { code: "W001", rule: "file-rule", severity: "warning" };
    const error = { code: "E001", rule: "bundle-rule", severity: "error" };

    expect(report).toStrictEqual({
      counts: { error: 2, info: 0, warning: 6 },
      filesChecked: 2,
      findings: [
        { ...error, line: null, message: "missing", path: "kb/a.md" },
        { ...warning, line: null, message: "all of kb/a.md", path: "kb/a.md" },
        { ...warning, line: 1, message: "early in kb/a.md", path: "kb/a.md" },
        { ...warning, line: 3, message: "late in kb/a.md", path: "kb/a.md" },
        { ...warning, line: null, message: "all of kb/b.md", path: "kb/b.md" },
        { ...warning, line: 1, message: "early in kb/b.md", path: "kb/b.md" },
        { ...warning, line: 3, message: "late in kb/b.md", path: "kb/b.md" },
        { ...error, line: null, message: "missing", path: "notes/a.md" },
      ],
      schemaVersion: CHECK_SCHEMA_VERSION,
      skipped: [{ path: "kb/c.md", reason: "kb/c.md can't be read" }],
    });
  });

  test("reports nothing for no bundles", () => {
    // When/Then - an empty report
    expect(
      buildCheckReport({ bundles: [], rules: [], skipped: [] })
    ).toStrictEqual({
      counts: { error: 0, info: 0, warning: 0 },
      filesChecked: 0,
      findings: [],
      schemaVersion: CHECK_SCHEMA_VERSION,
      skipped: [],
    });
  });

  test("reports the config's findings first, counted, whatever the scope", () => {
    // Given - a finding about the config, and a scope that holds no file
    const finding = {
      code: "C001",
      line: 2,
      message: '"foo" isn\'t an okf setting, so okf-tools ignores it.',
      path: "okf.config.json",
      rule: "unknown-setting",
      severity: "warning",
    } as const;

    // When - building the report
    const report = buildCheckReport({
      bundles: [],
      configFindings: [finding],
      isInScope: () => false,
      rules: [],
      skipped: [],
    });

    // Then - the finding, as a warning, with no file counted
    expect(report).toStrictEqual({
      counts: { error: 0, info: 0, warning: 1 },
      filesChecked: 0,
      findings: [finding],
      schemaVersion: CHECK_SCHEMA_VERSION,
      skipped: [],
    });
  });
});
