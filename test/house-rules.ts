/*
 * The house rules run over a scratch bundle, for their tests, imported as
 * `#test/house-rules`.
 */
import type { CheckReport } from "../src/check-engine.ts";
import type { HouseRules } from "../src/house-rules-config.ts";

import { buildCheckReport, readCheckedFile } from "../src/check-engine.ts";
import { buildHouseRules } from "../src/house-rules.ts";
import { record } from "./repo.ts";

/** The issue URL the `issue-links` tests name. */
export const ISSUES = "https://github.com/o/r/issues/";

/** Run the house rules over files in the bundle `kb`, as `okf check` would. */
export function checkFiles(params: {
  /**
   * The bundle's files, by path from the repo root.
   *
   * @example `{ "kb/a.md": "# A\n" }`
   */
  files: Readonly<Record<string, string>>;

  /**
   * The rules turned on.
   *
   * @example `{ "tags-sorted": "error" }`
   */
  rules: HouseRules;
}): CheckReport {
  const { files, rules } = params;
  const doesExist = (filePath: string): boolean => filePath in files;

  return buildCheckReport({
    bundles: [
      {
        bundleDir: "kb",
        files: Object.entries(files).map(([filePath, text]) =>
          readCheckedFile({ bundleDir: "kb", doesExist, filePath, text })
        ),
      },
    ],
    rules: buildHouseRules(rules),
    skipped: [],
  });
}

/** A record of the type `Decision`, with more frontmatter lines. */
export function concept(lines: readonly string[]): string {
  return record(["type: Decision", ...lines]);
}

/**
 * Run the house rules over files in the bundle `kb`, and keep each finding
 * as `path:line code`.
 */
export function findLines(params: Parameters<typeof checkFiles>[0]): string[] {
  return checkFiles(params).findings.map(
    ({ code, line, path }) => `${path}:${String(line)} ${code}`
  );
}

/** A concept with these tags, one per block-list line. */
export function tagged(tags: readonly string[]): string {
  return concept(["tags:", ...tags.map((tag) => `  - ${tag}`)]);
}
