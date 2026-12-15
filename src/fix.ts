/*
 * `okf check --fix`, also run as `okf format`: works out the edits that
 * clear the house-rule findings with one obvious fix, and writes them.
 *
 * - It fixes only what `okf check` reported, so `okf.exclude` and the rules
 *   `okf.rules` turns on decide what it touches, and under `--changed` so
 *   does the scope `check.ts` reports on.
 *
 * - A record's frontmatter fixes, sorted tags, a block `tags` list, sorted
 *   sources and the key order, go through `formatRecord`, which moves text
 *   by position and never edits `generated` or `verified`.
 *
 * - Quoting `title` and `description`, or `by` and `at` in `generated` and
 *   `verified`, goes through `quoteRecord` after them, value by value, so a
 *   value it refuses never holds back another fix; it changes how a value is
 *   written, never what it means, so a sign-off holds (§5.2).
 *
 * - The link definitions ending a body are sorted by `sortLinkDefinitions`
 *   after `linkIssues`, so the lines it appends land in order in one run.
 *
 * - An unlinked issue in a record's body is linked reference-style by
 *   `linkIssues`, before the frontmatter fixes, which read its result.
 *
 * - A `sources` path gone since git renamed it with no change, which `T008`
 *   reports, is pointed at the new path by `citeRenamedSources`, in its
 *   `resource` and wherever its `title` names the old path whole, and by
 *   `citeRenamedFootnotes` in its footnote's definition, before the house
 *   rules' frontmatter fixes; neither edits `generated` or `status`, as the
 *   re-stamp exceptions allow.
 *
 * - An index's fix writes the index the finding judged whole, as `okf index`
 *   would, so its other stale lines and its tag index are synced too.
 *
 * - The writes are all or nothing, never through a symlink, and only over a
 *   file still holding the text the check read.
 */

import type { CheckedBundle } from "./check-engine.ts";
import type { CheckFinding } from "./check-report.ts";
import type { HouseRules } from "./house-rules-config.ts";
import type { IndexLister } from "./index-nearest.ts";
import type { IndexDrift } from "./index-sync.ts";
import type { Outcome } from "./outcome.ts";
import type { RecordEdit } from "./records.ts";
import type { BundleContext } from "./run-context.ts";

import { citeRenamedFootnotes } from "./footnote-follow.ts";
import { quoteRecord } from "./frontmatter/format-quotes.ts";
import { formatRecord } from "./frontmatter/format.ts";
import { citeRenamedSources } from "./frontmatter/sources.ts";
import { judgeIndexes } from "./house-rules-index.ts";
import { planIndexSyncs } from "./index-command.ts";
import { linkIssues } from "./issue-links.ts";
import { sortLinkDefinitions } from "./link-definitions.ts";
import { describeError } from "./output.ts";
import { findLinkedPath } from "./repo-paths.ts";
import { writeRecords } from "./repo-write.ts";
import { isRecordUnchanged } from "./repo.ts";
import { listRenamedSources } from "./source-rules.ts";
import { readParsed } from "./spec-readers.ts";

/** What the fixes did: the files written, and the ones that couldn't be. */
export type FixResult = {
  /**
   * Why each file that needed a fix couldn't get one, naming it.
   *
   * @example
   * ```ts
   * ["docs/a.md: `tags` has an anchor or a tag; fix the record by hand"]
   * ```
   */
  refusals: string[];

  /**
   * The files written, records first, then indexes, each by its path from
   * the repo root, with the text written.
   *
   * @example
   * ```ts
   * [{ filePath: "docs/decisions/a.md", originalText: "…", text: "…" }]
   * ```
   */
  written: RecordEdit[];
};

/** The house rule each kind of index drift is reported under. */
const INDEX_RULES: Readonly<Record<IndexDrift["kind"], keyof HouseRules>> = {
  missing: "index-entry-missing",
  order: "index-entry-order",
  stale: "index-entry-stale",
};

/**
 * The rules whose findings a record's own fixes clear: the house rules with
 * a fix, and `T008` for a source renamed with no change, or a module moved
 * with none but its layout and where its imports come from.
 */
const RECORD_RULES: ReadonlySet<string> = new Set<
  "source-gone" | keyof HouseRules
>([
  "issue-links",
  "key-order",
  "link-definitions-sorted",
  "source-gone",
  "sources-sorted",
  "tags-layout",
  "tags-sorted",
  "text-quoted",
  "trust-quoted",
]);

/**
 * Fix what `okf check` found that has one obvious fix, and write it, or
 * under `--dry-run` only plan it.
 *
 * - A file that can't be fixed is named with why, and the rest are still
 *   written; its findings stay in the report that follows.
 *
 * - A failed write restores the files already written, and fails the run.
 *
 * - A dry run makes every check a real run makes before writing, so it
 *   refuses the same files.
 */
export function applyFixes(params: {
  /**
   * The bundles as `okf check` read them.
   *
   * @example `[{ bundleDir: "docs/decisions", files: […] }]`
   */
  bundles: readonly CheckedBundle[];

  /**
   * The repo and bundles checked.
   *
   * @example `buildBundleContext(…)`
   */
  context: BundleContext;

  /**
   * Find the index that lists a path, as `okf check` read the bundles.
   *
   * @example `readBundles(…).value.findIndex`
   */
  findIndex: IndexLister;

  /**
   * What `okf check` found, in its scope.
   *
   * @example `report.findings`
   */
  findings: readonly CheckFinding[];

  /**
   * The house rules the repo turned on, for their options.
   *
   * @example `{ "tags-layout": { layout: "block", level: "warn" } }`
   */
  houseRules: HouseRules;

  /**
   * Whether `--dry-run` asked to plan the fixes but write none.
   *
   * @example true
   */
  isDryRun: boolean;
}): Outcome<FixResult> {
  const { bundles, context, findIndex, findings, houseRules, isDryRun } =
    params;
  const { repoRoot } = context;
  const refusals: string[] = [];
  const records = planRecordFixes({ bundles, findings, houseRules });

  refusals.push(...records.refusals);

  const indexPaths = findJudgedIndexes({ bundles, findIndex, findings });
  const indexes =
    indexPaths.length === 0
      ? { isOk: true as const, value: { edits: [], refusals: [] } }
      : planIndexSyncs({ context, indexPaths });

  if (!indexes.isOk) {
    return indexes;
  }

  refusals.push(...indexes.value.refusals);

  const edits: RecordEdit[] = [];

  for (const edit of [...records.edits, ...indexes.value.edits]) {
    const problem = findWriteProblem({ edit, repoRoot });

    if (problem === undefined) {
      edits.push(edit);
    } else {
      refusals.push(`${edit.filePath} ${problem}`);
    }
  }

  const written = isDryRun
    ? { isOk: true as const }
    : writeRecords({ edits, repoRoot });

  // The run ends on the failure, so the files it never got to are named in
  // it too.
  if (!written.isOk) {
    return {
      isOk: false,
      reason: [
        ...refusals.map((refusal) => `Not fixed: ${refusal}`),
        written.reason,
      ].join("\n"),
    };
  }

  return { isOk: true, value: { refusals, written: edits } };
}

/**
 * Find the indexes the index rules judged, for the findings given: each
 * whose drift a finding reports on its record, and each a finding says
 * `okf index` can't read.
 *
 * - It reads the judgment the rules made, so it fixes the very index a
 *   finding names, never one `okf.exclude` leaves out.
 */
function findJudgedIndexes(params: {
  /** The checked bundles, whose indexes the rules judged. @example [] */
  bundles: readonly CheckedBundle[];

  /**
   * Find the index that lists a path, as the rules did.
   *
   * @example `(filePath) => "docs/decisions/index.md"`
   */
  findIndex: IndexLister;

  /** The findings to fix, as `okf check` reported them. @example [] */
  findings: readonly CheckFinding[];
}): string[] {
  const { bundles, findIndex, findings } = params;
  const reported = new Set(
    findings.map(({ path: filePath, rule }) => `${rule}\0${filePath}`)
  );
  const isReported = (rule: string, filePath: string): boolean =>
    reported.has(`${rule}\0${filePath}`);
  const indexRules: readonly string[] = Object.values(INDEX_RULES);

  if (!findings.some(({ rule }) => indexRules.includes(rule))) {
    return [];
  }

  return bundles.flatMap((bundle) =>
    judgeIndexes({ bundle, findIndex })
      .filter(({ found, indexPath }) =>
        found.isOk
          ? found.drift.some(({ kind, recordPath }) =>
              isReported(INDEX_RULES[kind], recordPath)
            )
          : indexRules.some((rule) => isReported(rule, indexPath))
      )
      .map(({ indexPath }) => indexPath)
  );
}

/**
 * Say why a file can't be written now: it's reached through a symlink, or it
 * changed on disk since the check read it.
 *
 * @returns the problem, worded to follow the file's path, or `undefined`.
 */
function findWriteProblem(params: {
  /**
   * The planned edit, with the text the check read.
   *
   * @example `{ filePath: "docs/decisions/a.md", … }`
   */
  edit: RecordEdit;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string | undefined {
  const { edit, repoRoot } = params;
  const { filePath, originalText } = edit;

  try {
    // Git commits a symlink, not the file it points to, so a fix written
    // through one would never show in the repo.
    if (findLinkedPath({ filePath, repoRoot }) !== undefined) {
      return "is reached through a symlink, and is fixed only at its own path";
    }

    return isRecordUnchanged({ filePath, repoRoot, text: originalText })
      ? undefined
      : "changed on disk while it was checked; run okf check --fix again";
  } catch (error) {
    return `can't be read again: ${describeError(error)}`;
  }
}

/**
 * Plan each record's fixes from its findings: link its issues, sort the
 * link definitions ending its body, cite its renamed sources where they are
 * now, sort its tags, write them as a block list, sort its sources, order
 * its keys, and quote its values, each as its rule's options say.
 *
 * - `tags-layout` has a fix only for `block`; a flow list stays a finding.
 *
 * - A fix that's refused leaves the record's other fixes to be made.
 */
function planRecordFixes(params: {
  /** The checked bundles, whose records the fixes plan for. @example [] */
  bundles: readonly CheckedBundle[];

  /** The findings to fix, as `okf check` reported them. @example [] */
  findings: readonly CheckFinding[];

  /**
   * The house rules `okf.rules` turned on, with their options.
   *
   * @example `{}`
   */
  houseRules: HouseRules;
}): {
  /** The records' planned edits. @example [] */
  edits: RecordEdit[];

  /**
   * Each record left alone, by its path and why it wasn't fixed.
   *
   * @example ["docs/decisions/a.md: `tags` is an alias"]
   */
  refusals: string[];
} {
  const { bundles, findings, houseRules } = params;
  const isBlockLayout = houseRules["tags-layout"]?.layout === "block";
  const issuesUrl = houseRules["issue-links"]?.url;
  const keyOrder = houseRules["key-order"]?.order;
  const isSortingDefinitions =
    houseRules["link-definitions-sorted"] !== undefined;
  const rulesByPath = new Map<string, Set<string>>();

  for (const { path: filePath, rule } of findings) {
    if (RECORD_RULES.has(rule)) {
      const rules = rulesByPath.get(filePath) ?? new Set<string>();

      rules.add(rule);
      rulesByPath.set(filePath, rules);
    }
  }

  const edits: RecordEdit[] = [];
  const refusals: string[] = [];
  for (const file of bundles.flatMap((bundle) => bundle.files)) {
    const { filePath } = file;
    const rules = rulesByPath.get(filePath) ?? new Set<string>();
    const shouldBlockTags = isBlockLayout && rules.has("tags-layout");
    const shouldSortSources = rules.has("sources-sorted");
    const shouldSortTags = rules.has("tags-sorted");
    const shouldOrderKeys = rules.has("key-order");
    let { text } = file;

    // The rule reports only while it's on, so a finding means a `url`.
    if (rules.has("issue-links") && issuesUrl !== undefined) {
      const linked = linkIssues({ file, url: issuesUrl });

      if (linked.isOk) {
        text = linked.value;
      } else {
        refusals.push(`${filePath}: ${linked.reason}`);
      }
    }

    /*
     * The lines `linkIssues` appends are sorted too, though the check saw
     * none out of order, so one run leaves the record as the rule asks.
     *
     * - A sort it refuses is named even so: the lines appended leave the
     *   run out of order, which the report after the fix shows as `H017`.
     */
    if (
      rules.has("link-definitions-sorted") ||
      (isSortingDefinitions && text !== file.text)
    ) {
      const sorted = sortLinkDefinitions(text);

      if (sorted.isOk) {
        text = sorted.value;
      } else {
        refusals.push(`${filePath}: ${sorted.reason}`);
      }
    }

    const parsed = rules.has("source-gone") ? readParsed(file) : undefined;

    if (parsed !== undefined) {
      const renames = listRenamedSources(parsed);
      const cited =
        renames.size === 0 ? undefined : citeRenamedSources({ renames, text });

      if (cited?.isOk === true) {
        text = citeRenamedFootnotes({ parsed, renames, text: cited.text });
      } else if (cited !== undefined) {
        refusals.push(`${filePath}: ${cited.reason}`);
      }
    }

    if (
      shouldBlockTags ||
      shouldSortSources ||
      shouldSortTags ||
      shouldOrderKeys
    ) {
      const formatted = formatRecord({
        keyOrder: shouldOrderKeys ? keyOrder : undefined,
        shouldBlockTags,
        shouldSortSources,
        shouldSortTags,
        text,
      });

      if (formatted.isOk) {
        text = formatted.text;
      } else {
        refusals.push(`${filePath}: ${formatted.reason}`);
      }
    }

    if (rules.has("text-quoted") || rules.has("trust-quoted")) {
      const quoted = quoteRecord({
        shouldQuoteText: rules.has("text-quoted"),
        shouldQuoteTrust: rules.has("trust-quoted"),
        text,
      });

      text = quoted.text;

      refusals.push(
        ...quoted.refusals.map((refusal) => `${filePath}: ${refusal}`)
      );
    }

    // Each finding names a change its fix makes, so a record whose fixes
    // were all refused is the only one left as it was.
    if (text !== file.text) {
      edits.push({ filePath, originalText: file.text, text });
    }
  }

  return { edits, refusals };
}
