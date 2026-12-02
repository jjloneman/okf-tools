/*
 * The spec rules run over a scratch bundle, for their tests, imported as
 * `#test/spec-rules`.
 */
import { buildCheckReport, readCheckedFile } from "../src/check-engine.ts";
import { SPEC_RULES } from "../src/spec-rules.ts";
import { record } from "./repo.ts";

/** A finding, as these tests compare it. */
export type Hit = {
  /**
   * Its 1-based line, or `null` for a file that isn't there.
   *
   * @example 3
   */
  line: null | number;

  /**
   * What's wrong.
   *
   * @example "log.md must have no frontmatter (§9)"
   */
  message: string;

  /**
   * The file's path from the repo root.
   *
   * @example "kb/a.md"
   */
  path: string;
};

/** A valid root `index.md` for the bundle `kb`. */
export const ROOT_INDEX = '---\nokf_version: "0.3"\n---\n# KB\n';

/** A record of the type `Decision`, with more frontmatter lines. */
export function concept(lines: readonly string[]): string {
  return record(["type: Decision", ...lines]);
}

/**
 * Run the spec rules over files in one bundle, and keep the findings of one
 * rule.
 */
export function findHits(params: {
  /**
   * The bundle's folder.
   *
   * @example "kb"
   */
  bundleDir?: string;

  /**
   * The rule's code.
   *
   * @example "E005"
   */
  code: string;

  /**
   * Paths from the repo root that exist beside the files.
   *
   * @example `["kb/LICENSE.txt"]`
   */
  existing?: readonly string[];

  /**
   * The bundle's files, by path from the repo root.
   *
   * @example `{ "kb/a.md": "# A\n" }`
   */
  files: Readonly<Record<string, string>>;
}): Hit[] {
  const { bundleDir = "kb", code, existing = [], files } = params;
  const paths = new Set([...existing, ...Object.keys(files)]);
  const doesExist = (filePath: string): boolean => paths.has(filePath);
  const report = buildCheckReport({
    bundles: [
      {
        bundleDir,
        files: Object.entries(files).map(([filePath, text]) =>
          readCheckedFile({ bundleDir, doesExist, filePath, text })
        ),
      },
    ],
    rules: SPEC_RULES,
    skipped: [],
  });

  return report.findings
    .filter((finding) => finding.code === code)
    .map(({ line, message, path }) => ({ line, message, path }));
}

/** The lines of one rule's findings in the files, with their paths. */
export function findLines(params: Parameters<typeof findHits>[0]): string[] {
  return findHits(params).map(({ line, path }) => `${path}:${String(line)}`);
}
