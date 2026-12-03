import type { CommandFlags, ParsedArgs } from "./shared.ts";

import { findBundlesProblem, readCommandLine } from "./shared.ts";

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
};

/** How to call `okf init`, printed for `--help` and after a usage error. */
export const INIT_USAGE = `usage: okf init [options]
       okf init --check [--claude-hook] [--copilot] [--no-git-config]
       okf init [--check] --git-config-only

Sets a repo up for okf-tools, writing only what's out of date.

- It writes the \`okf\` block of package.json.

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

- Run it again to refresh any of them; it never commits.

options:
  --bundle <dir>     a bundle directory to configure; repeat for more
                     (default: keep \`okf.bundles\`)
  --by <actor>       who signs off (default: keep \`okf.verifiedBy\`)
  --claude-hook      add okf hook to .claude/settings.json; settings that
                     already hold it are always refreshed
  --copilot          write the block to .github/copilot-instructions.md too;
                     a file that already holds it is always refreshed
  --no-git-config    leave this clone's git config alone, as in CI or a
                     read-only clone
  --git-config-only  only set this clone's git config, as on install
  --check            write nothing; fail when anything above is missing or
                     out of date
  --help, -h         print this help`;

/** `okf init`'s flags, which `readCommandLine` reads. */
const INIT_FLAGS = {
  bundle: { multiple: true, type: "string" },
  by: { type: "string" },
  check: { type: "boolean" },
  "claude-hook": { type: "boolean" },
  copilot: { type: "boolean" },
  "git-config-only": { type: "boolean" },
  help: { short: "h", type: "boolean" },
  "no-git-config": { type: "boolean" },
} as const satisfies CommandFlags;

/** Read `okf init`'s command line into options, or say why it can't run. */
export function parseInitArgs(
  args: readonly string[]
): ParsedArgs<InitOptions> {
  const read = readCommandLine({ args, flags: INIT_FLAGS });

  if (read.kind !== "line") {
    return read;
  }

  const { positionals, values } = read.line;
  const options: InitOptions = {
    bundles: values.bundle ?? [],
    by: values.by,
    gitConfig: readGitConfigScope({
      isOnly: values["git-config-only"] === true,
      isSkipped: values["no-git-config"] === true,
    }),
    isCheck: values.check === true,
    shouldWriteClaudeHook: values["claude-hook"] === true,
    shouldWriteCopilot: values.copilot === true,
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
    (options.bundles.length > 0 || options.by !== undefined)
  ) {
    return {
      kind: "invalid",
      message: "--check writes nothing, so it takes no --bundle or --by.",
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
      options.shouldWriteCopilot)
  ) {
    return {
      kind: "invalid",
      message:
        "--git-config-only sets only this clone's git config, so it takes no --bundle, --by, --claude-hook, or --copilot.",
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
