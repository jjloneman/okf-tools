/*
 * `okf check`: report problems in the bundles against OKF's spec rules and
 * okf-tools' trust rules, as text for a person, JSON for a program, or
 * annotations in GitHub Actions.
 *
 * - It reads, through `check-read.ts`, every Markdown file in the bundles
 *   that git would track, records, `index.md` and `log.md` files, and other
 *   Markdown alike, but none `okf.exclude` matches and none in a folder
 *   starting with `.`.
 *
 * - It also reports what its caller found in the okf config itself, such as
 *   a key that isn't a setting (`C001`), before the bundles' findings and
 *   under `--changed` too, since the config counts in every run; no fix
 *   touches the config.
 *
 * - Each file changed since the base branch is also read as the branch's
 *   merge base holds it, for the rule that fails a record changed without
 *   a new `generated.at`. `--changed` reports on those files alone, and on
 *   the records whose `sources` cite a file the branch changed.
 *
 * - Each path a record's `sources` cite in the repo has its history read
 *   once, with the record's own, by `check-history.ts`, for the source rules.
 *
 * - It writes nothing, unless `--fix` (or `okf format`) asks it to fix what
 *   it found that has one obvious fix, then report what's left. It exits `1`
 *   on an error-level finding, a file it couldn't read, a write that failed,
 *   or under `--strict` a warning; otherwise `0`, so a fix it refused counts
 *   by the findings it leaves. Under `--dry-run` the fixes print as diffs
 *   and are never written, and the report judges the files as they'd be.
 */

import { writeFileSync } from "node:fs";

import type {
  CheckFinding,
  CheckReport,
  CheckSeverity,
} from "./check-report.ts";
import type { DraftPolicy } from "./config.ts";
import type { HouseRules } from "./house-rules-config.ts";
import type { IndexLister } from "./index-nearest.ts";
import type { CheckFormat } from "./options/check.ts";
import type { BundleContext } from "./run-context.ts";

import { buildCheckReport, type CheckRule } from "./check-engine.ts";
import { readCheckedFile } from "./check-file.ts";
import { readBundles, type ReadBundles } from "./check-read.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import { applyFixes } from "./fix.ts";
import { toPathKey } from "./git.ts";
import { buildHouseRules } from "./house-rules.ts";
import { describeError, type Output, toTerminalLine } from "./output.ts";
import { markHeldCommits } from "./review-head.ts";
import { isReviewFinding } from "./source-facts.ts";
import { SOURCE_RULES } from "./source-rules.ts";
import { SPEC_RULES } from "./spec-rules.ts";
import { DRY_RUN_NOTE, printPreviews } from "./text-diff.ts";
import { buildTrustRules } from "./trust-rules.ts";
import { withoutUnsigned } from "./unsigned-record.ts";

/** The workflow command GitHub Actions annotates a file with, by severity. */
const ANNOTATION_COMMANDS: Record<CheckSeverity, string> = {
  error: "error",
  info: "notice",
  warning: "warning",
};

/** The spec rule, `I204`, that `unsigned-not-draft` stands in for. */
const NO_CURRENT_RULE = "no-current-verification";

/** Word a finding as a GitHub Actions workflow command, which annotates it. */
export function formatAnnotation(finding: CheckFinding): string {
  const { code, line, message, path: filePath, rule, severity } = finding;
  const properties = [
    `file=${escapeProperty(filePath)}`,
    ...(line === null ? [] : [`line=${line}`]),
    `title=${escapeProperty(`${code} ${rule}`)}`,
  ];

  return `::${ANNOTATION_COMMANDS[severity]} ${properties.join(",")}::${escapeData(message)}`;
}

/** Word a finding for a person, as one line: where, how bad, and what. */
export function formatFinding(finding: CheckFinding): string {
  const { code, line, message, path: filePath, rule, severity } = finding;

  return toTerminalLine(
    `${filePath}${line === null ? "" : `:${line}`}: ${severity} ${code} ${rule}: ${message}`
  );
}

/** Word the report's totals for a person. */
export function formatSummary(report: CheckReport): string {
  const { counts, filesChecked } = report;

  return `${count({ noun: "file", total: filesChecked })} checked: ${count({ noun: "error", total: counts.error })}, ${count({ noun: "warning", total: counts.warning })}, ${counts.info} info.`;
}

/**
 * List every rule `okf check` runs: the spec's, the trust and source rules,
 * then the house rules the repo turned on.
 */
export function listCheckRules(params: {
  /**
   * How a draft record is reported, from `okf.drafts`; a notice when unset.
   *
   * @example "block"
   */
  drafts: DraftPolicy | undefined;

  /**
   * Find the index that lists a path, as `okf index` does, from
   * `readBundles`.
   *
   * @example `(filePath) => "docs/index.md"`
   */
  findIndex: IndexLister;

  /**
   * The house rules the repo turned on, from `okf.rules`.
   *
   * @example `{ "tags-sorted": "error" }`
   */
  houseRules: HouseRules;

  /**
   * Every actor whose sign-off counts for the repo, from `readRuleSigners`.
   *
   * @example ["human:jjloneman"]
   */
  signers: readonly string[];
}): CheckRule[] {
  const { drafts, findIndex, houseRules, signers } = params;

  // `unsigned-not-draft` says what `I204` does, and what to do about it, so a
  // record both find gets one finding.
  const specRules =
    houseRules["unsigned-not-draft"] === undefined
      ? SPEC_RULES
      : SPEC_RULES.map((rule) =>
          rule.name === NO_CURRENT_RULE && rule.checkFile !== undefined
            ? {
                ...rule,
                checkFile: withoutUnsigned({
                  checkFile: rule.checkFile,
                  signers,
                }),
              }
            : rule
        );

  return [
    ...specRules,
    ...buildTrustRules(drafts),
    ...SOURCE_RULES,
    ...buildHouseRules({ findIndex, rules: houseRules, signers }),
  ];
}

/**
 * Run `okf check`: read the bundles' Markdown, run the spec and trust rules,
 * and print what they found.
 */
export function runCheck(params: {
  /**
   * What was found in the okf config itself, from `listConfigFindings`,
   * reported with the bundles' findings; none unless given.
   *
   * @example `[{ code: "C001", path: "okf.config.json", … }]`
   */
  configFindings?: readonly CheckFinding[] | undefined;

  /**
   * The repo and bundles to check.
   *
   * @example `buildBundleContext(…)`
   */
  context: BundleContext;

  /**
   * How a draft record is reported, from `okf.drafts`; a notice when unset.
   *
   * @example "block"
   */
  drafts: DraftPolicy | undefined;

  /**
   * How to print the report.
   *
   * @example "text"
   */
  format: CheckFormat;

  /**
   * The house rules the repo turned on, from `okf.rules`.
   *
   * @example `{ "tags-sorted": "error" }`
   */
  houseRules: HouseRules;

  /**
   * Whether `--changed` asked to report only on the files changed since the
   * base branch.
   *
   * @example true
   */
  isChanged: boolean;

  /**
   * Whether `--dry-run` asked to print the fixes as diffs and write nothing,
   * then report what they'd leave.
   *
   * @example true
   */
  isDryRun: boolean;

  /**
   * Whether `--fix` asked to fix what has one obvious fix first, then report
   * what's left.
   *
   * @example true
   */
  isFix: boolean;

  /**
   * Whether it runs in GitHub Actions, where text findings print as
   * annotations.
   *
   * @example false
   */
  isGitHubActions: boolean;

  /**
   * Whether a warning fails the run too.
   *
   * @example false
   */
  isStrict: boolean;

  /**
   * Where to write each draft's `T001` finding, and each `T007` for a
   * committed change, as JSON, for `okf review-comments`, which lists them
   * in the sign-off comment.
   *
   * @example "/tmp/okf-drafts.json"
   */
  reviewFile: string | undefined;

  /**
   * The pull request's head, when the run is a pull request's, so the review
   * file says whether it holds each commit `T007` names.
   *
   * @example "e8da3644c0b1e8da3644c0b1e8da3644c0b1e8da"
   */
  reviewHead: string | undefined;

  /**
   * Every actor whose sign-off counts for the repo, from `readRuleSigners`.
   *
   * @example ["human:jjloneman"]
   */
  signers: readonly string[];
}): ExitCode {
  const {
    configFindings,
    context,
    drafts,
    format,
    houseRules,
    isChanged,
    isDryRun,
    isFix,
    isGitHubActions,
    isStrict,
    reviewFile,
    reviewHead,
    signers,
  } = params;
  const { output } = context;
  const read = readBundles({
    context,
    onlyPath: undefined,
    shouldCountUncommitted: true,
    shouldReadBranch: true,
  });

  if (!read.isOk) {
    output.error(read.reason);

    return EXIT_CODES.failure;
  }

  const { bundles, findIndex, hasBase, historyFailures } = read.value;

  // A history git can't read, such as a path in a submodule, only leaves
  // the source rules without it, so it's said but doesn't fail the run.
  for (const reason of historyFailures) {
    output.error(toTerminalLine(reason));
  }

  // On stderr in every format, so a JSON reader and a green CI job still
  // show that the gate saw only uncommitted changes.
  if (isChanged && !hasBase) {
    output.error(
      "Can't diff against the base branch; checking uncommitted changes only. In CI, fetch the base branch, such as with actions/checkout's fetch-depth: 0."
    );
  }

  const rules = listCheckRules({ drafts, findIndex, houseRules, signers });
  const buildReport = (checked: ReadBundles): CheckReport =>
    buildCheckReport({
      bundles: checked.bundles,
      configFindings,
      isInScope: isChanged
        ? (filePath) =>
            checked.changedKeys.has(toPathKey(filePath)) ||
            checked.citingKeys.has(toPathKey(filePath))
        : undefined,
      rules,
      skipped: checked.skipped,
    });

  let report = buildReport(read.value);

  if (isFix) {
    /*
     * A record with a stale source is fixed like any other.
     *
     * - A fix never changes what `generated` or `verified` say, only how
     *   their `by` and `at` are quoted, which `T007` reads past, so its
     *   commit never counts as the record having seen its sources.
     *
     * - Nor does it before it's committed, since `T007` falls back to the clock
     *   only while a record has an uncommitted re-stamp or sign-off.
     */
    const fixed = applyFixes({
      bundles,
      context,
      findIndex,
      findings: report.findings,
      houseRules,
      isDryRun,
    });

    if (!fixed.isOk) {
      // A reason can quote a record's own text, such as a YAML error.
      output.error(
        fixed.reason
          .split("\n")
          .map((line) => toTerminalLine(line))
          .join("\n")
      );

      return EXIT_CODES.failure;
    }

    // A JSON reader takes stdout whole, so the fixes print beside it.
    const say = format === "json" ? output.error : output.info;

    for (const reason of fixed.value.refusals) {
      output.error(toTerminalLine(`Not fixed: ${reason}`));
    }

    if (isDryRun) {
      printPreviews({ files: fixed.value.written, say });
    }

    for (const { filePath } of fixed.value.written) {
      say(toTerminalLine(`${isDryRun ? "Would fix" : "Fixed"} ${filePath}.`));
    }

    if (isDryRun) {
      say(DRY_RUN_NOTE);
    }

    /*
     * The report that follows reads each fixed file as written, or as a dry
     * run would write it, so it says what the fixes left, with nothing read
     * twice.
     */
    const texts = new Map(
      fixed.value.written.map(({ filePath, text }) => [filePath, text])
    );

    report =
      texts.size === 0
        ? report
        : buildReport({
            ...read.value,
            bundles: bundles.map((bundle) => ({
              ...bundle,
              files: bundle.files.map((file) => {
                const text = texts.get(file.filePath);

                return text === undefined
                  ? file
                  : readCheckedFile({ ...file, text });
              }),
            })),
          });
  }

  let isReviewFailed = false;

  if (format === "json") {
    output.data(JSON.stringify(report, undefined, 2));
  } else {
    for (const { reason } of report.skipped) {
      output.error(toTerminalLine(`Skipped: ${reason}`));
    }

    isReviewFailed =
      reviewFile !== undefined &&
      !writeReviewFile({
        drafts: readReviewFindings({
          findings: report.findings,
          head: reviewHead,
          repoRoot: context.repoRoot,
        }),
        output,
        reviewFile,
      });

    // GitHub shows only so many annotations, and hides an annotation's
    // path in the log, so each finding prints as a line too.
    for (const finding of report.findings) {
      if (isGitHubActions) {
        output.data(formatAnnotation(finding));
      }

      output.info(formatFinding(finding));
    }

    output.info(formatSummary(report));
  }

  const isFailed =
    isReviewFailed ||
    report.counts.error > 0 ||
    report.skipped.length > 0 ||
    (isStrict && report.counts.warning > 0);

  return isFailed ? EXIT_CODES.failure : EXIT_CODES.ok;
}

/** Word a count with its noun, plural unless it's one. */
function count(params: {
  /** The word counted. @example "error" */
  noun: string;

  /** How many there are. @example 3 */
  total: number;
}): string {
  const { noun, total } = params;

  return `${total} ${noun}${total === 1 ? "" : "s"}`;
}

/** Escape a workflow command's message, which ends at a line break. */
function escapeData(text: string): string {
  return toTerminalLine(text)
    .replaceAll("%", "%25")
    .replaceAll("\r", "%0D")
    .replaceAll("\n", "%0A");
}

/** Escape a workflow command's property, which ends at `,` or `:` too. */
function escapeProperty(text: string): string {
  return escapeData(text).replaceAll(":", "%3A").replaceAll(",", "%2C");
}

/**
 * The findings the sign-off comment lists, each `T007`'s commit marked held
 * by the head or not when the run knows the pull request's head.
 */
function readReviewFindings(params: {
  /** Every finding the check reported. @example `[{ code: "T001", … }]` */
  findings: readonly CheckFinding[];

  /** The pull request's head, if known. @example "e8da3644c0b1…" */
  head: string | undefined;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): CheckFinding[] {
  const { head, repoRoot } = params;
  const findings = params.findings.filter(isReviewFinding);

  return head === undefined
    ? findings
    : markHeldCommits({ findings, head, repoRoot });
}

/**
 * Write the findings the sign-off comment lists as a JSON list, for
 * `okf review-comments`, and say why when the write fails.
 */
function writeReviewFile(params: {
  /**
   * The drafts' and cited changes' findings.
   *
   * @example `[{ code: "T001", … }, { code: "T007", … }]`
   */
  drafts: readonly CheckFinding[];

  /** Where a failed write is said. @example `createOutput("okf")` */
  output: Output;

  /** The file to write. @example "/tmp/okf-drafts.json" */
  reviewFile: string;
}): boolean {
  const { drafts, output, reviewFile } = params;

  try {
    writeFileSync(reviewFile, `${JSON.stringify(drafts, undefined, 2)}\n`);

    return true;
  } catch (error) {
    output.error(
      toTerminalLine(`Couldn't write ${reviewFile}: ${describeError(error)}`)
    );

    return false;
  }
}
