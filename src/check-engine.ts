/*
 * The engine `okf check` runs its rules on: every rule run over each file and
 * bundle, and the findings gathered into a report.
 *
 * - A rule is pure: it gets a file or a bundle and returns what it found, so
 *   a later rule set adds rules to a list without touching the engine.
 */

import type { CheckedFile } from "./check-file.ts";
import type { DraftFacts } from "./draft-facts.ts";
import type { SourceChangeFacts } from "./source-facts.ts";

import {
  CHECK_SCHEMA_VERSION,
  type CheckFinding,
  type CheckReport,
  type CheckSeverity,
  type CheckSkipped,
  type FindingSource,
} from "./check-report.ts";

/** What a bundle-wide rule found, with the file it's about. */
export type BundleHit = {
  /**
   * The file's path from the repo root, which may not exist.
   *
   * @example "docs/decisions/index.md"
   */
  path: string;
} & RuleHit;

/** A bundle as the bundle-wide rules see it: its folder and its files. */
export type CheckedBundle = {
  /**
   * The bundle's folder from the repo root, with `/` separators.
   *
   * @example "docs/decisions"
   */
  bundleDir: string;

  /**
   * Every Markdown file the bundle holds, in path order.
   *
   * @example `[{ filePath: "docs/decisions/index.md", … }]`
   */
  files: readonly CheckedFile[];
};

/**
 * One rule: its code, name and severity, and what it checks, a file at a
 * time or a whole bundle.
 */
export type CheckRule = {
  /**
   * Check a whole bundle, for what no single file shows, such as a missing
   * root `index.md`.
   *
   * @example `(bundle) => []`
   */
  checkBundle?: (bundle: CheckedBundle) => BundleHit[];

  /**
   * Check one file.
   *
   * @example `(file) => []`
   */
  checkFile?: (file: CheckedFile) => RuleHit[];

  /**
   * Its code, as upstream's `validate.py` numbers it: `E` for an error, `W`
   * for a warning, `I` for information.
   *
   * @example "E005"
   */
  code: string;

  /**
   * Its name, in kebab-case.
   *
   * @example "log-date-heading"
   */
  name: string;

  /**
   * How much a finding matters.
   *
   * @example "error"
   */
  severity: CheckSeverity;
};

/** What a rule found: a line and a message; the engine adds the rest. */
export type RuleHit = {
  /**
   * Why a draft signed off before needs signing off again, as `T001` adds.
   *
   * @example `{ changedAt: "2026-10-03T09:00:00Z", … }`
   */
  draft?: DraftFacts;

  /**
   * The 1-based line, or `null` for a file that isn't there.
   *
   * @example 3
   */
  line: null | number;

  /**
   * What's wrong, naming the spec section.
   *
   * @example "log.md has no frontmatter (§9)"
   */
  message: string;

  /**
   * The commit that changed a cited file and the sign-off it came after, as
   * `T007` adds for a committed change.
   *
   * @example `{ commit: "1a2b…", signedOffBy: "human:jjloneman", … }`
   */
  sourceChange?: SourceChangeFacts;

  /**
   * The cited sources the message names, when it names any.
   *
   * @example `[{ path: "src/check.ts", resource: "../../src/check.ts" }]`
   */
  sources?: readonly FindingSource[];
};

/** Run every rule over the bundles, and gather the findings into a report. */
export function buildCheckReport(params: {
  /**
   * The bundles, each with its files, in the order they're configured.
   *
   * @example `[{ bundleDir: "docs/decisions", files: [] }]`
   */
  bundles: readonly CheckedBundle[];

  /**
   * What was found in the okf config itself, such as a key that isn't a
   * setting, reported before the bundles' findings whatever the scope, since
   * the config counts in every run; none unless given.
   *
   * @example `[{ code: "C001", path: "okf.config.json", … }]`
   */
  configFindings?: readonly CheckFinding[] | undefined;

  /**
   * Whether a file is one to report on; every file is, unless given.
   *
   * - A bundle-wide rule still sees every file, so only its findings are
   *   narrowed.
   *
   * @example `(filePath) => changed.has(filePath)`
   */
  isInScope?: ((filePath: string) => boolean) | undefined;

  /**
   * The rules to run.
   *
   * @example `SPEC_RULES`
   */
  rules: readonly CheckRule[];

  /**
   * The files that couldn't be read.
   *
   * @example `[]`
   */
  skipped: readonly CheckSkipped[];
}): CheckReport {
  const {
    bundles,
    configFindings = [],
    isInScope = () => true,
    rules,
    skipped,
  } = params;
  const findings: CheckFinding[] = [...configFindings];
  let filesChecked = 0;

  for (const bundle of bundles) {
    const found: CheckFinding[] = [];
    const files = bundle.files.filter((file) => isInScope(file.filePath));

    filesChecked += files.length;

    for (const rule of rules) {
      const named = {
        code: rule.code,
        rule: rule.name,
        severity: rule.severity,
      };

      for (const hit of rule.checkBundle?.(bundle) ?? []) {
        if (isInScope(hit.path)) {
          found.push({ ...named, ...hit });
        }
      }

      for (const file of files) {
        for (const hit of rule.checkFile?.(file) ?? []) {
          found.push({ ...named, ...hit, path: file.filePath });
        }
      }
    }

    findings.push(...found.sort(compareFindings));
  }

  return {
    counts: {
      error: countSeverity({ findings, severity: "error" }),
      info: countSeverity({ findings, severity: "info" }),
      warning: countSeverity({ findings, severity: "warning" }),
    },
    filesChecked,
    findings,
    schemaVersion: CHECK_SCHEMA_VERSION,
    skipped: [...skipped],
  };
}

/** Order findings by path, then line, with a file-wide one first. */
function compareFindings(left: CheckFinding, right: CheckFinding): number {
  if (left.path !== right.path) {
    return left.path < right.path ? -1 : 1;
  }

  return (left.line ?? 0) - (right.line ?? 0);
}

/** Count the findings at one severity. */
function countSeverity(params: {
  /** The findings to count. @example [] */
  findings: readonly CheckFinding[];

  /** The severity to count. @example "warning" */
  severity: CheckSeverity;
}): number {
  const { findings, severity } = params;

  return findings.filter((finding) => finding.severity === severity).length;
}
