/*
 * `okf hook`: the Claude Code `PostToolUse` hook that
 * `okf init --claude-hook` adds to `.claude/settings.json`. After an agent's
 * `Edit` or `Write`, it runs `okf check`'s rules on the file the tool wrote,
 * when `okf check` reads that file, and shows the agent what they found.
 *
 * - It reports and never blocks: the findings go to the agent as
 *   `hookSpecificOutput.additionalContext` on stdout, with exit code `0`, as
 *   Claude Code's hooks reference says
 *   (https://code.claude.com/docs/en/hooks#posttooluse-decision-control).
 *
 * - A file outside the bundles, or outside any repo with an `okf` config,
 *   prints nothing, so an edit to code costs only node's start.
 *
 * - Only the edited file's cited paths have their history read, since the
 *   histories are a check's slow part.
 */
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";

import type { HouseRuleName } from "./house-rules-config.ts";
import type { Outcome } from "./outcome.ts";
import type { Output } from "./output.ts";

import { buildCheckReport } from "./check-engine.ts";
import { readBundles } from "./check-read.ts";
import { formatFinding, listCheckRules } from "./check.ts";
import { readRepoConfig, resolveBundleContext } from "./cli/context.ts";
import { findRepoRoot, toPathKey, tryGit } from "./git.ts";
import { INDEX_FILE } from "./index-command.ts";
import { HOOK_EVENT } from "./init-hook.ts";
import { readPath } from "./json.ts";
import { describeError, toTerminalLine } from "./output.ts";
import { findOwningBundle, spellTypedPath, toRepoPath } from "./repo-paths.ts";
import { readGitIndex, toFoldKey, toPosixPath } from "./repo-spelling.ts";

/** What the hook found in a file, as lines for the agent. */
type CheckedLines = {
  /**
   * Each error and warning, as `okf check` prints it, after why the file
   * can't be read, when it can't.
   *
   * @example `["kb/a.md:4: error H002 tags-sorted: …"]`
   */
  findings: string[];

  /**
   * Each cited path whose history couldn't be read, which the agent may not
   * be able to fix.
   *
   * @example `["Couldn't read the history of src/a.ts: …"]`
   */
  notes: string[];
};

/**
 * The index rules, whose findings an edit to an index shows on the records
 * it's the nearest index of.
 */
const INDEX_RULES: ReadonlySet<string> = new Set<HouseRuleName>([
  "index-entry-missing",
  "index-entry-order",
  "index-entry-stale",
]);

/**
 * Read the path the tool wrote from the JSON Claude Code sends a hook on
 * stdin, as its `tool_input.file_path`, which it always gives as an
 * absolute path for `Edit` and `Write`.
 *
 * @returns the path, or `undefined` when the tool named none, or why the
 *   input isn't a hook's.
 */
export function readEditedPath(input: string): Outcome<string | undefined> {
  let value: unknown;

  try {
    value = JSON.parse(input);
  } catch (error) {
    return {
      isOk: false,
      reason: `okf hook reads the JSON Claude Code sends a hook on stdin, and couldn't parse it: ${describeError(error)}`,
    };
  }

  const filePath = readPath({ keys: ["tool_input", "file_path"], value });

  return {
    isOk: true,
    value:
      typeof filePath === "string" && path.isAbsolute(filePath)
        ? filePath
        : undefined,
  };
}

/**
 * Run `okf hook` on the JSON Claude Code sent it: check the file the tool
 * wrote, and word what the rules found for the agent.
 *
 * @returns the JSON answer to print, `undefined` when the file isn't one
 *   `okf check` reads or the rules find nothing the agent can act on, or
 *   why the input, the config, or the bundles can't be read.
 */
export function runHook(params: {
  /**
   * The JSON Claude Code sent on stdin.
   *
   * @example `'{"tool_input":{"file_path":"/repo/docs/a.md"}}'`
   */
  input: string;

  /**
   * Where the run prints, carried on the bundles' context; the hook itself
   * prints nothing.
   *
   * @example `createOutput("okf")`
   */
  output: Output;

  /**
   * The project Claude Code runs the hook for, from `$CLAUDE_PROJECT_DIR`,
   * or `undefined` to check a file in any repo.
   *
   * @example "/repo"
   */
  projectDir: string | undefined;
}): Outcome<string | undefined> {
  const { input, output, projectDir } = params;
  const edited = readEditedPath(input);

  if (!edited.isOk) {
    return edited;
  }

  const absolutePath = edited.value;

  if (absolutePath?.endsWith(".md") !== true) {
    return { isOk: true, value: undefined };
  }

  const lines = checkFile({ absolutePath, output, projectDir });

  if (!lines.isOk) {
    return lines;
  }

  if (lines.value.findings.length === 0 && lines.value.notes.length === 0) {
    return { isOk: true, value: undefined };
  }

  return {
    isOk: true,
    value: JSON.stringify({
      hookSpecificOutput: {
        additionalContext: describeFindings(lines.value),
        hookEventName: HOOK_EVENT,
      },
    }),
  };
}

/**
 * Run `okf check`'s rules on one file, when it's in a bundle of its repo's
 * `okf` config.
 *
 * - A file outside any repo, or in a repo whose config names no bundle, is
 *   none of okf check's, so the hook stays quiet there.
 *
 * - So is a file in another repository than the project's, whose records
 *   the project's okf, a version that repo may not use, has no say over; a
 *   linked worktree of the project's repository is the project's.
 *
 * - A config okf can't read is left to `okf check`, since the hook can't
 *   tell which files it names, and would otherwise fail after every edit to
 *   any Markdown file. A bundle that isn't a folder is said for a file in a
 *   bundle, since every record in it would go unchecked until it's fixed.
 *
 * @returns a line for each error and warning found in the file, other
 *   than the draft rule's, the index rules' included, since they report on
 *   the record an index gets wrong; for the file when it can't be read; and
 *   for each cited path whose history can't be read; none when it's in no
 *   bundle; or why the bundles can't be read.
 */
function checkFile(params: {
  /** The file the tool wrote. @example "/repo/docs/decisions/a.md" */
  absolutePath: string;

  /** Where the run prints, for the context. @example `createOutput("okf")` */
  output: Output;

  /** The project the hook runs for, if known. @example "/repo" */
  projectDir: string | undefined;
}): Outcome<CheckedLines> {
  const { absolutePath, output, projectDir } = params;
  const none: Outcome<CheckedLines> = {
    isOk: true,
    value: { findings: [], notes: [] },
  };
  const root = existsSync(absolutePath)
    ? findRepoRoot(path.dirname(absolutePath))
    : undefined;

  // A file the tool wrote and something then removed, or one outside any
  // repo, is none of okf check's.
  if (
    root?.isOk !== true ||
    !isInProject({ projectDir, repoRoot: root.value })
  ) {
    return none;
  }

  const repoRoot = root.value;
  const repo = readRepoConfig({
    repoRoot,
    runFrom: path.dirname(absolutePath),
  });

  if (!repo.isOk) {
    return none;
  }

  // The folder is spelled as git spells the root, so the path is the one
  // git would print, but for case.
  const typedPath = path.join(repo.value.cwd, path.basename(absolutePath));
  const repoPath = toRepoPath({ absolutePath: typedPath, repoRoot });
  const context = resolveBundleContext({
    bundles: [],
    output,
    repo: repo.value,
  });

  // A bundle that isn't a folder is said only for a file in a bundle the
  // config names, so an edit to a README stays quiet.
  if (!context.isOk) {
    const configured = (repo.value.config.bundles ?? []).map((bundleDir) =>
      toPosixPath(path.relative(repoRoot, path.resolve(repoRoot, bundleDir)))
    );

    return mayBeInBundle({ bundleDirs: configured, filePath: repoPath })
      ? context
      : none;
  }

  const { bundleDirs, rules } = context.value;

  // Every name as git will match it, so a path sent in another case is the
  // record git knows; a path in no bundle by any case skips the index read.
  const filePath = mayBeInBundle({ bundleDirs, filePath: repoPath })
    ? spellTypedPath({
        absolutePath: typedPath,
        index: readGitIndex(repoRoot),
        repoRoot,
      })
    : undefined;
  const owner =
    filePath === undefined
      ? undefined
      : findOwningBundle({ bundleDirs, filePath });

  if (filePath === undefined || owner === undefined) {
    return none;
  }

  // Only the bundle that owns the file, and those inside it, which own their
  // own files, can hold a finding the hook shows.
  const read = readBundles({
    context: {
      ...context.value,
      bundleDirs: bundleDirs.filter((bundleDir) =>
        isAtOrInside({ filePath: bundleDir, folder: owner })
      ),
    },
    onlyPath: filePath,
    shouldReadBranch: false,
  });

  if (!read.isOk) {
    return read;
  }

  // The draft rule is left out, since an agent writes every record as a
  // draft and only the person can sign one off.
  const key = toPathKey(filePath);
  const checkRules = listCheckRules({ drafts: "allow", houseRules: rules });
  const report = buildCheckReport({
    bundles: read.value.bundles,
    isInScope: (checkedPath) => toPathKey(checkedPath) === key,
    rules: checkRules,
    skipped: read.value.skipped.filter(
      (skipped) => toPathKey(skipped.path) === key
    ),
  });

  // An index's drift is reported on the record it gets wrong, so an edit to
  // an index shows the index rules' findings on the records it's the
  // nearest index of, running those rules alone.
  const indexKeys = new Set(
    read.value.bundles.flatMap(({ files }) =>
      files
        .map((file) => file.filePath)
        .filter(
          (checkedPath) => path.posix.basename(checkedPath) === INDEX_FILE
        )
        .map(toPathKey)
    )
  );
  const indexReport =
    path.posix.basename(filePath) === INDEX_FILE
      ? buildCheckReport({
          bundles: read.value.bundles,
          isInScope: (checkedPath) =>
            findNearestIndex({
              bundleDirs: read.value.bundles.map(({ bundleDir }) => bundleDir),
              filePath: checkedPath,
              indexKeys,
            }) === key,
          rules: checkRules.filter(({ name }) => INDEX_RULES.has(name)),
          skipped: [],
        })
      : undefined;

  return {
    isOk: true,
    value: {
      findings: [
        ...report.skipped.map(({ reason }) => toTerminalLine(reason)),
        ...[...report.findings, ...(indexReport?.findings ?? [])]
          .filter((finding) => finding.severity !== "info")
          .map((finding) => formatFinding(finding)),
      ],
      notes: read.value.historyFailures.map(toTerminalLine),
    },
  };
}

/**
 * Word what the hook found for the agent, one line each: the problems, with
 * what to do next, then what it couldn't read, which the agent may not be
 * able to fix.
 */
function describeFindings(checked: CheckedLines): string {
  const { findings, notes } = checked;
  const count =
    findings.length === 1 ? "1 problem" : `${findings.length} problems`;

  return [
    ...(findings.length === 0
      ? []
      : [
          `okf check found ${count} in the file you just wrote:`,
          ...findings.map((line) => `- ${line}`),
          "Fix each one before you go on, or tell the person why you can't. `okf format` fixes the house-rule findings that have one obvious fix, and `okf touch` re-stamps a record whose body you changed.",
        ]),
    ...(notes.length === 0
      ? []
      : [
          "okf check couldn't read everything it checks this file against:",
          ...notes.map((line) => `- ${line}`),
          "Tell the person if it matters to your change; you don't need to fix it.",
        ]),
    "This hook reports and never blocks.",
  ].join("\n");
}

/**
 * Find the index `okf index` lists a record in: the nearest `index.md` above
 * it in the bundle that owns it.
 *
 * @returns the index's `toPathKey`, or `undefined` when there's none.
 */
function findNearestIndex(params: {
  /** The bundles' folders, from the repo root. @example ["docs"] */
  bundleDirs: readonly string[];

  /** The record, from the repo root. @example "docs/sub/a.md" */
  filePath: string;

  /**
   * Every index read, as its `toPathKey`.
   *
   * @example `new Set(["docs/index.md"])`
   */
  indexKeys: ReadonlySet<string>;
}): string | undefined {
  const { bundleDirs, filePath, indexKeys } = params;
  const owner = findOwningBundle({ bundleDirs, filePath });

  for (
    let folder = path.posix.dirname(filePath);
    owner !== undefined && isAtOrInside({ filePath: folder, folder: owner });
    folder = path.posix.dirname(folder)
  ) {
    const indexKey = toPathKey(path.posix.join(folder, INDEX_FILE));

    if (indexKeys.has(indexKey)) {
      return indexKey;
    }
  }

  return undefined;
}

/** Whether a path from the repo root is a folder, or inside it. */
function isAtOrInside(params: {
  /** The path, from the repo root. @example "docs/decisions" */
  filePath: string;

  /** The folder, from the repo root. @example "docs" */
  folder: string;
}): boolean {
  const { filePath, folder } = params;

  return (
    toPathKey(filePath) === toPathKey(folder) ||
    findOwningBundle({ bundleDirs: [folder], filePath }) !== undefined
  );
}

/**
 * Whether a project is the file's repository, or isn't known: the same
 * repository, by git's common folder, so a linked worktree of the project's
 * repository counts; a project outside any repo has none.
 */
function isInProject(params: {
  /** The project the hook runs for, if known. @example "/repo" */
  projectDir: string | undefined;

  /** The file's repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): boolean {
  const { projectDir, repoRoot } = params;

  if (projectDir === undefined || projectDir === repoRoot) {
    return true;
  }

  const projectCommon = readCommonDir(projectDir);

  return (
    projectCommon !== undefined && projectCommon === readCommonDir(repoRoot)
  );
}

/**
 * Whether a path may be in one of the bundles, comparing names in any case,
 * before it's spelled as git spells it, which costs a read of git's index.
 */
function mayBeInBundle(params: {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /**
   * The path from the repo root, or `undefined` outside it.
   *
   * @example "Docs/Decisions/a.md"
   */
  filePath: string | undefined;
}): boolean {
  const { bundleDirs, filePath } = params;

  return (
    filePath !== undefined &&
    findOwningBundle({
      bundleDirs: bundleDirs.map((bundleDir) => toFoldKey(bundleDir)),
      filePath: toFoldKey(filePath),
    }) !== undefined
  );
}

/** Read the git folder a repo's worktrees share, or `undefined` outside one. */
function readCommonDir(folder: string): string | undefined {
  // git prints it relative to the folder, or absolute for a linked worktree;
  // resolved through the disk, two spellings of one folder match.
  const commonDir = tryGit({
    args: ["rev-parse", "--git-common-dir"],
    repoRoot: folder,
  });

  return commonDir === undefined
    ? undefined
    : realpathSync.native(path.resolve(folder, commonDir));
}
