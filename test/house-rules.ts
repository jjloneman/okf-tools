/*
 * The house rules run over a scratch bundle, for their tests, imported as
 * `#test/house-rules`.
 */

import path from "node:path";

import type { CheckReport } from "../src/check-report.ts";
import type { HouseRules } from "../src/house-rules-config.ts";

import { buildCheckReport } from "../src/check-engine.ts";
import { readCheckedFile } from "../src/check-file.ts";
import { buildHouseRules } from "../src/house-rules.ts";
import { buildIndexLister, type IndexLister } from "../src/index-nearest.ts";
import { concept } from "./repo.ts";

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

  /** Every actor whose sign-off counts. @example ["human:jjloneman"] */
  signers?: readonly string[];
}): CheckReport {
  const { files, rules, signers = [] } = params;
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
    rules: buildHouseRules({ findIndex: listIndexes(files), rules, signers }),
    skipped: [],
  });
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

/** The lister for the bundle `kb`, holding each `index.md` among the files. */
export function listIndexes(
  files: Readonly<Record<string, string>>
): IndexLister {
  return buildIndexLister({
    bundleDirs: ["kb"],
    excludeGlobs: [],
    indexPaths: Object.keys(files).filter(
      (filePath) => path.posix.basename(filePath) === "index.md"
    ),
  });
}

/** A concept with these tags, one per block-list line. */
export function tagged(tags: readonly string[]): string {
  return concept(["tags:", ...tags.map((tag) => `  - ${tag}`)]);
}
