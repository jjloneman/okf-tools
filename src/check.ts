/*
 * `okf check`: report problems in the bundles against OKF's spec rules and
 * okf-tools' trust rules, as text for a person, JSON for a program, or
 * annotations in GitHub Actions.
 *
 * - It reads every Markdown file in the bundles that git would track,
 *   records, `index.md` and `log.md` files, and other Markdown alike, but
 *   none `okf.exclude` matches and none in a folder starting with `.`.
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
 *   by the findings it leaves.
 */
import { existsSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";

import type {
  CheckedBundle,
  CheckedFile,
  CheckFinding,
  CheckReport,
  CheckSeverity,
  CheckSkipped,
  FileChange,
  UnseenCommits,
} from "./check-engine.ts";
import type { CitingFile } from "./check-history.ts";
import type { DraftPolicy } from "./config.ts";
import type { ExitCode } from "./exit-codes.ts";
import type { HouseRules } from "./house-rules-config.ts";
import type { CheckFormat } from "./options/check.ts";
import type { Outcome } from "./outcome.ts";
import type { Output } from "./output.ts";
import type { BundleContext } from "./run-context.ts";

import { buildCheckReport, readCheckedFile } from "./check-engine.ts";
import { readSourceHistory } from "./check-history.ts";
import { EXIT_CODES } from "./exit-codes.ts";
import { applyFixes } from "./fix.ts";
import { readTextAt } from "./git-blobs.ts";
import { listBranchCommits } from "./git-history.ts";
import { readWorkingPaths } from "./git-paths.ts";
import { readMergeBase, toPathKey } from "./git.ts";
import { buildHouseRules } from "./house-rules.ts";
import { describeError, toTerminalLine } from "./output.ts";
import { findOwningBundle, matchExcluded } from "./repo-paths.ts";
import { listBundleChanges, readRecordText } from "./repo.ts";
import { readSourcePaths, SOURCE_RULES } from "./source-rules.ts";
import { SPEC_RULES } from "./spec-rules.ts";
import { buildTrustRules } from "./trust-rules.ts";

/** The workflow command GitHub Actions annotates a file with, by severity. */
const ANNOTATION_COMMANDS: Record<CheckSeverity, string> = {
  error: "error",
  info: "notice",
  warning: "warning",
};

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
 * Run `okf check`: read the bundles' Markdown, run the spec and trust rules,
 * and print what they found.
 */
export function runCheck(params: {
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
   * Where to write each draft's `T001` finding as JSON, for
   * `okf review-comments`, which posts them instead of the annotations.
   *
   * @example "/tmp/okf-drafts.json"
   */
  reviewFile: string | undefined;
}): ExitCode {
  const {
    context,
    drafts,
    format,
    houseRules,
    isChanged,
    isFix,
    isGitHubActions,
    isStrict,
    reviewFile,
  } = params;
  const { output } = context;
  const read = readBundles(context);

  if (!read.isOk) {
    output.error(read.reason);

    return EXIT_CODES.failure;
  }

  const { bundles, hasBase, historyFailures } = read.value;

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

  const rules = [
    ...SPEC_RULES,
    ...buildTrustRules(drafts),
    ...SOURCE_RULES,
    ...buildHouseRules(houseRules),
  ];
  const buildReport = (checked: typeof read.value): CheckReport =>
    buildCheckReport({
      bundles: checked.bundles,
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
     * - A fix never edits `generated` or `verified`, so its commit never
     *   counts to `T007` as the record having seen its sources.
     *
     * - Nor does it before it's committed, since `T007` falls back to the clock
     *   only while a record has an uncommitted re-stamp or sign-off.
     */
    const fixed = applyFixes({
      bundles,
      context,
      findings: report.findings,
      houseRules,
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

    for (const { filePath } of fixed.value.written) {
      say(toTerminalLine(`Fixed ${filePath}.`));
    }

    // The report that follows reads each fixed file as written, so it says
    // what the fixes left, with nothing read twice.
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

    const drafts = report.findings.filter(isReviewDraft);

    // Written before anything prints, so a write that fails leaves the
    // drafts as annotations rather than nowhere.
    const isWritten =
      reviewFile !== undefined &&
      writeReviewFile({ drafts, output, reviewFile });

    isReviewFailed = reviewFile !== undefined && !isWritten;

    // GitHub shows only so many annotations, and hides an annotation's
    // path in the log, so each finding prints as a line too.
    for (const finding of report.findings) {
      if (isGitHubActions && !(isWritten && isReviewDraft(finding))) {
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
 * Whether a file a path names lies inside its bundle once symlinks are
 * followed, since OKF never follows one out of the bundle (§3.2).
 */
function isInsideOnDisk(params: {
  /** The bundle's folder from the repo root. @example "docs/decisions" */
  bundleDir: string;
  /** The file's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): boolean {
  const { bundleDir, filePath, repoRoot } = params;
  const root = realpathSync(path.join(repoRoot, bundleDir));
  const target = realpathSync(path.join(repoRoot, filePath));
  const relative = path.relative(root, target);

  return relative !== ".." && !relative.startsWith(`..${path.sep}`);
}

/** Whether a finding is a draft's, which `okf review-comments` posts. */
function isReviewDraft(finding: CheckFinding): boolean {
  return finding.code === "T001";
}

/**
 * List the records whose `sources` cite a path changed on the branch, by a
 * commit the base doesn't have or by uncommitted changes, each as its
 * `toPathKey`.
 */
function listCitingKeys(cited: readonly CitingFile[]): Set<string> {
  return new Set(
    cited
      .filter(({ file, paths }) =>
        paths.some((sourcePath) =>
          file.readChanges(sourcePath).some(file.isOnBranch)
        )
      )
      .map(({ file }) => toPathKey(file.filePath))
  );
}

/**
 * Read every Markdown file in the bundles git would track, grouped by the
 * deepest bundle that holds each, the files that couldn't be read, the files
 * changed since the base branch, and the records citing a file the branch
 * changed.
 *
 * - A changed file is also read as the branch's merge base holds it, or
 *   `HEAD` when there's no base to diff against.
 */
function readBundles(context: BundleContext): Outcome<{
  /**
   * Every bundle, with the Markdown files it holds.
   *
   * @example `[{ bundleDir: "docs", files: [] }]`
   */
  bundles: CheckedBundle[];

  /**
   * The files changed since the base, each as its `toPathKey`.
   *
   * @example `new Set(["docs/a.md"])`
   */
  changedKeys: ReadonlySet<string>;

  /**
   * The records citing a changed file, each as its `toPathKey`.
   *
   * @example `new Set(["docs/b.md"])`
   */
  citingKeys: ReadonlySet<string>;

  /** Whether there is a base branch to diff against. @example true */
  hasBase: boolean;

  /**
   * The reasons a path's history couldn't be read.
   *
   * @example `["Couldn't read the history of docs/a.md: …"]`
   */
  historyFailures: string[];

  /** The files that couldn't be read, with why. @example `[]` */
  skipped: CheckSkipped[];
}> {
  const { bundleDirs, excludeGlobs, repoRoot } = context;
  const isExcluded = matchExcluded(excludeGlobs);
  const doesExist = (filePath: string): boolean =>
    existsSync(path.join(repoRoot, filePath));
  const files: CheckedFile[] = [];
  const history = new Map<string, readonly FileChange[]>();
  const readChanges = (filePath: string): readonly FileChange[] =>
    history.get(filePath) ?? [];
  const unseen = new Map<string, UnseenCommits>();
  const readUnseenCommits = (filePath: string): undefined | UnseenCommits =>
    unseen.get(filePath);
  const skipped: CheckSkipped[] = [];

  const listed = readWorkingPaths(repoRoot);

  if (!listed.isOk) {
    return listed;
  }

  const changes = listBundleChanges({ bundleDirs, repoRoot });

  if (!changes.isOk) {
    return changes;
  }

  const base = readMergeBase(repoRoot);
  const baseCommit = base?.commit;
  const changedKeys = new Set([...changes.value.paths].map(toPathKey));

  // Read on every run, not only under `--changed`, since the draft rule
  // names the cited sources the branch changed.
  const branchCommits = new Set(
    base?.isBranchBase === true
      ? listBranchCommits({ base: base.commit, repoRoot })
      : []
  );
  const isOnBranch = ({ commit }: FileChange): boolean =>
    commit === undefined || branchCommits.has(commit.hash);

  for (const filePath of [...listed.value].sort()) {
    const bundleDir = findOwningBundle({ bundleDirs, filePath });

    if (
      bundleDir === undefined ||
      !filePath.endsWith(".md") ||
      path.posix
        .relative(bundleDir, filePath)
        .split("/")
        .some((part) => part.startsWith(".")) ||
      isExcluded(filePath) ||
      !doesExist(filePath) ||
      !isInsideOnDisk({ bundleDir, filePath, repoRoot })
    ) {
      continue;
    }

    const baseText: Outcome<string | undefined> =
      baseCommit === undefined || !changedKeys.has(toPathKey(filePath))
        ? { isOk: true, value: undefined }
        : readTextAt({ filePath, ref: baseCommit, repoRoot });

    if (!baseText.isOk) {
      skipped.push({ path: filePath, reason: baseText.reason });

      continue;
    }

    try {
      files.push(
        readCheckedFile({
          baseText: baseText.value,
          bundleDir,
          doesExist,
          filePath,
          isOnBranch,
          readChanges,
          readUnseenCommits,
          text: readRecordText({ filePath, repoRoot }),
        })
      );
    } catch (error) {
      skipped.push({
        path: filePath,
        reason: `${filePath} can't be read: ${describeError(error)}`,
      });
    }
  }

  const cited = files.map((file) => ({
    file,
    paths: readSourcePaths(file),
  }));
  const historyFailures = readSourceHistory({
    cited,
    hasHead: base !== undefined,
    history,
    repoRoot,
    unseen,
  });

  return {
    isOk: true,
    value: {
      bundles: bundleDirs.map((bundleDir) => ({
        bundleDir,
        files: files.filter((file) => file.bundleDir === bundleDir),
      })),
      changedKeys,
      citingKeys: listCitingKeys(cited),
      hasBase: base?.isBranchBase === true,
      historyFailures,
      skipped,
    },
  };
}

/**
 * Write the drafts' findings as a JSON list, for `okf review-comments`, and
 * say why when the write fails.
 */
function writeReviewFile(params: {
  /** The drafts' findings. @example `[{ code: "T001", … }]` */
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
