import {
  INIT_PART_NAMES,
  type InitPartName,
  readInitParts,
} from "../init-parts.ts";
import {
  findBundlesProblem,
  type ParsedArgs,
  readCommandLine,
} from "./shared.ts";
import { readStatusFormat, type StatusFormat } from "./status.ts";

/** How much of `okf init`'s work touches the clone's git config. */
export type GitConfigScope = "include" | "only" | "skip";

/** The flags `okf init` was given. */
export type InitOptions = {
  /**
   * Bundle directories passed with `--bundle`, relative to where the command
   * was run; empty means "keep `okf.bundles`".
   *
   * @example `["docs/decisions"]`
   */
  bundles: readonly string[];

  /**
   * The actor passed with `--by`; `undefined` keeps `okf.verifiedBy`.
   *
   * @example "human:jjloneman"
   */
  by: string | undefined;

  /**
   * Which of the clone's git config to set or check: `include` with the
   * files, `only` it under `--git-config-only`, `skip` it under
   * `--no-git-config`.
   *
   * @example "include"
   */
  gitConfig: GitConfigScope;

  /**
   * Whether `--check` asked only to check the block, writing nothing.
   *
   * @example true
   */
  isCheck: boolean;

  /**
   * The format `--list` prints its report in, or `undefined` without
   * `--list`.
   *
   * @example "text"
   */
  listFormat: StatusFormat | undefined;

  /**
   * Whether `--claude-hook` asked for `okf hook` in
   * `.claude/settings.json`.
   *
   * @example true
   */
  shouldWriteClaudeHook: boolean;

  /**
   * Whether `--copilot` asked for the block in
   * `.github/copilot-instructions.md` too.
   *
   * @example true
   */
  shouldWriteCopilot: boolean;

  /**
   * Whether `--dashboard` asked for the `okf-dashboard.yml` caller.
   *
   * @example true
   */
  shouldWriteDashboard: boolean;

  /**
   * Whether `--workflows`, or `--sign-off-environment`, asked for the
   * `okf-check.yml` caller.
   *
   * @example true
   */
  shouldWriteWorkflows: boolean;

  /**
   * The environment `--sign-off-environment` named, which asks for the
   * `okf-sign-off.yml` caller too.
   *
   * @example "okf-sign-off"
   */
  signOffEnvironment: string | undefined;

  /**
   * The parts passed with `--skip`; empty means "keep `okf.skip`".
   *
   * @example `["skills"]`
   */
  skippedParts: readonly InitPartName[];
};

/** How to call `okf init`, printed for `--help` and after a usage error. */
export const INIT_USAGE = `usage: okf init [options]
       okf init --check [--claude-hook] [--copilot] [--dashboard]
                        [--workflows] [--no-git-config]
       okf init [--check] --git-config-only
       okf init --list [--format <format>]

Sets a repo up for okf-tools, writing only what's out of date.

- It writes the okf config: okf.config.json when the repo has one or no
  package.json, and otherwise the \`okf\` key of package.json.
  - Edits keep every other byte, comments included.

  - A new okf.config.json names the release's JSON schema in \`$schema\`.

  - After an upgrade, it moves that \`$schema\` to the release that's running.
    One you chose, or one for a later release, is kept.

  - Until it's moved, okf init --check fails, and okf init --list shows it as
    outdated.

- It writes a block of agent instructions between \`<!-- okf:start -->\` and
  \`<!-- okf:end -->\` in AGENTS.md, and the okf-architecture, okf-record,
  and okf-review skills in .claude/skills.
  - Nothing outside the markers is changed, and a skill folder it didn't
    write is refused.

- It turns okf merge-driver on for each bundle's records:
  - it writes \`merge=okf\` lines between \`# okf:start\` and \`# okf:end\` in
    .gitattributes, refusing a line outside them that sets merge for the
    same records;

  - it sets merge.okf.name and merge.okf.driver in this clone's git config,
    which git never reads from the repo, so each clone runs it once.

- With --claude-hook, it adds okf hook to .claude/settings.json, a Claude
  Code hook that checks a record after an agent edits it, and shows the
  agent what okf check finds; it never blocks the edit.
  - Every other setting and hook is kept, and a hook it wrote earlier is
    refreshed in place.

- With --workflows, it writes .github/workflows/okf-check-caller.yml, which
  runs okf-tools' okf-check.yml on each pull request.
  - It pins the workflow to this release's commit, so okf init --check fails
    once the installed okf-tools moves on.

  - Its \`review-comments: true\` keeps a comment on each pull request with
    drafts, listing them, and posts the \`⏳ OKF drafts\` status.

  - It keeps the workflow's and the job's names, the triggers, and the
    job's \`with:\` inputs, and rewrites the rest, comments included.

- With --sign-off-environment <name>, it also writes
  .github/workflows/okf-sign-off-caller.yml, which runs okf-sign-off.yml, so
  a signer verifies from the pull request.
  - First create the GitHub App and the <name> environment that holds its
    secrets, as the README's "Signing off from GitHub" says.

  - It turns on the sign-off comment's checkbox, \`/okf verify\` comments, and
    runs from the Actions tab.

- With --dashboard, it writes .github/workflows/okf-dashboard-caller.yml,
  which runs okf-tools' okf-dashboard.yml on each push to the default
  branch, to keep one issue listing the records there to verify.
  - It's pinned and refreshed as the callers above are, and keeps the
    branches it runs on.

  - Its job can write the repo's issues, so it's written only when asked for.

  - To verify records from the issue, set \`checkbox: true\` and
    \`environment\` under the job's \`with:\`, then run okf init again, which
    adds the trigger and the secrets it needs.

- With --skip <part>, it leaves a part out, and saves the choice as
  \`skip\` in the okf config, so every later run and --check leave it out
  too. The parts are:
  - agent-block, the block in AGENTS.md;

  - merge-driver, the .gitattributes lines and the clone's git config;

  - skills, the skills in .claude/skills.

- With --list, it writes nothing, and lists every part okf-tools offers, how
  each stands in this repo, and the next step for each one missing or out of
  date.
  - It exits 0 whatever it finds, since a missing part may be a choice.

- Run it again to refresh any of them; it never commits.

options:
  --bundle <dir>     a bundle directory to configure; repeat for more
                     (default: keep \`bundles\`)
  --by <actor>       who signs off (default: keep \`verifiedBy\`)
  --claude-hook      add okf hook to .claude/settings.json; settings that
                     already hold it are always refreshed
  --copilot          write the block to .github/copilot-instructions.md too;
                     a file that already holds it is always refreshed
  --dashboard        write the okf-dashboard.yml caller
  --workflows        write the okf-check.yml caller; callers okf init wrote
                     are always refreshed
  --sign-off-environment <name>
                     write the okf-sign-off.yml caller too, with the
                     environment that holds the app's secrets
  --skip <part>      leave out agent-block, merge-driver or skills; repeat for
                     more (default: keep \`skip\`). It replaces the
                     list, so a part you don't name comes back; to bring
                     them all back, delete \`skip\`. Nothing is deleted
  --no-git-config    leave this clone's git config alone, as in CI or a
                     read-only clone
  --git-config-only  only set this clone's git config, as on install
  --check            write nothing; fail when anything above that isn't
                     skipped is missing or out of date
  --list             write nothing; list every part and its next step
  --format <format>  with --list: text (the default) or json
  --help, -h         print this help`;

/**
 * `okf init`'s flags, which `readCommandLine` reads, and which a test checks
 * `okf init --list` covers.
 */
export const INIT_FLAGS = {
  bundle: { multiple: true, type: "string" },
  by: { type: "string" },
  check: { type: "boolean" },
  "claude-hook": { type: "boolean" },
  copilot: { type: "boolean" },
  dashboard: { type: "boolean" },
  format: { type: "string" },
  "git-config-only": { type: "boolean" },
  help: { short: "h", type: "boolean" },
  list: { type: "boolean" },
  "no-git-config": { type: "boolean" },
  "sign-off-environment": { type: "string" },
  skip: { multiple: true, type: "string" },
  workflows: { type: "boolean" },
} as const;

/** Read `okf init`'s command line into options, or say why it can't run. */
export function parseInitArgs(
  args: readonly string[]
): ParsedArgs<InitOptions> {
  const read = readCommandLine({ args, flags: INIT_FLAGS });

  if (read.kind !== "line") {
    return read;
  }

  const { positionals, values } = read.line;
  const isList = values.list === true;

  if (
    isList &&
    Object.keys(values).some((flag) => flag !== "format" && flag !== "list")
  ) {
    return {
      kind: "invalid",
      message: "--list only reports, so it takes no other flag but --format.",
    };
  }

  if (!isList && values.format !== undefined) {
    return {
      kind: "invalid",
      message: "--format sets how --list prints, so pass it with --list.",
    };
  }

  const format = readStatusFormat(values.format);

  if (!format.isOk) {
    return { kind: "invalid", message: format.reason };
  }

  const skippedParts = readInitParts(values.skip ?? []);

  if (skippedParts === undefined) {
    return {
      kind: "invalid",
      message: `--skip takes one part at a time, each one of ${INIT_PART_NAMES}.`,
    };
  }

  const options: InitOptions = {
    bundles: values.bundle ?? [],
    by: values.by,
    gitConfig: readGitConfigScope({
      isOnly: values["git-config-only"] === true,
      isSkipped: values["no-git-config"] === true,
    }),
    isCheck: values.check === true,
    listFormat: isList ? format.value : undefined,
    shouldWriteClaudeHook: values["claude-hook"] === true,
    shouldWriteCopilot: values.copilot === true,
    shouldWriteDashboard: values.dashboard === true,
    shouldWriteWorkflows:
      values.workflows === true || values["sign-off-environment"] !== undefined,
    signOffEnvironment: values["sign-off-environment"],
    skippedParts,
  };

  const problem = findBundlesProblem({
    bundles: options.bundles,
    command: "okf init",
    positionals,
  });

  if (problem !== undefined) {
    return { kind: "invalid", message: problem };
  }

  if (
    options.isCheck &&
    (options.bundles.length > 0 ||
      options.by !== undefined ||
      options.signOffEnvironment !== undefined ||
      options.skippedParts.length > 0)
  ) {
    return {
      kind: "invalid",
      message:
        "--check writes nothing, so it takes no --bundle, --by, --sign-off-environment, or --skip; pass --workflows or --dashboard to check the callers.",
    };
  }

  if (options.signOffEnvironment?.trim() === "") {
    return {
      kind: "invalid",
      message:
        "--sign-off-environment needs the name of the environment that holds the app's secrets, such as okf-sign-off.",
    };
  }

  if (values["git-config-only"] === true && values["no-git-config"] === true) {
    return {
      kind: "invalid",
      message: "--git-config-only and --no-git-config can't be used together.",
    };
  }

  if (
    options.gitConfig === "only" &&
    (options.bundles.length > 0 ||
      options.by !== undefined ||
      options.shouldWriteClaudeHook ||
      options.shouldWriteCopilot ||
      options.shouldWriteDashboard ||
      options.shouldWriteWorkflows ||
      options.skippedParts.length > 0)
  ) {
    return {
      kind: "invalid",
      message:
        "--git-config-only sets only this clone's git config, so it takes no --bundle, --by, --claude-hook, --copilot, --dashboard, --workflows, --sign-off-environment, or --skip.",
    };
  }

  return { kind: "options", options };
}

/** Read which part of the clone's git config `okf init`'s flags ask for. */
function readGitConfigScope(params: {
  /** Whether `--git-config-only` was passed. @example true */
  isOnly: boolean;

  /** Whether `--no-git-config` was passed. @example false */
  isSkipped: boolean;
}): GitConfigScope {
  if (params.isOnly) {
    return "only";
  }

  return params.isSkipped ? "skip" : "include";
}
