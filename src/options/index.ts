/** A command `okf` runs, named by its first argument. */
export type OkfCommand = (typeof OKF_COMMANDS)[number];

/** What `okf`'s first argument asked for: help, a command, or nothing valid. */
export type ParsedCommand =
  | {
      /**
       * `--help` was passed before any command.
       *
       * @example "help"
       */
      kind: "help";
    }
  | {
      /**
       * `--version` was passed before any command.
       *
       * @example "version"
       */
      kind: "version";
    }
  | {
      /**
       * The arguments after the command's name.
       *
       * @example `["--yes", "--changed"]`
       */
      args: readonly string[];

      /**
       * A command was named: the one to run.
       *
       * @example "verify"
       */
      kind: OkfCommand;
    }
  | {
      /**
       * The arguments name no command.
       *
       * @example "invalid"
       */
      kind: "invalid";

      /**
       * Why, without the usage text.
       *
       * @example "Unknown command: sign."
       */
      message: string;
    };

/** The commands `okf` runs, by the name its first argument gives. */
export const OKF_COMMANDS = [
  "check",
  "config",
  "dashboard",
  "deprecate",
  "diff",
  "format",
  "guide",
  "hook",
  "index",
  "init",
  "leave-draft",
  "merge-driver",
  "migrate",
  "migrate-names",
  "mv",
  "new",
  "review-comments",
  "sign-off",
  "spec",
  "status",
  "tags",
  "touch",
  "verify",
] as const;

/** The same names, for looking one up. */
const OKF_COMMAND_NAMES: ReadonlySet<string> = new Set(OKF_COMMANDS);

/** How to call `okf`, printed for `okf --help` and after a usage error. */
export const OKF_USAGE = `usage: okf <command> [options]

commands:
  check   report problems in the bundles against OKF's spec rules,
          and whether each sign-off still holds, writing nothing
          unless --fix
  config  list the okf config, or set or remove an actor's display
          name in it
  dashboard
          keep one GitHub issue listing every record that needs
          verifying, in GitHub Actions
  deprecate
          mark records \`status: deprecated\`, naming what replaces them
  diff    print what changed in records since their last sign-off
  format  fix what okf check finds that has one obvious fix, such as
          unsorted tags; the same as okf check --fix
  guide   print when an agent may run each command, and the rules for
          writing records
  hook    the Claude Code hook that checks a record after an agent edits
          it; okf init --claude-hook adds it
  index   sync each index.md's record lines and tag index from the
          records' frontmatter, or check they're current
  init    write the okf config, the agent-instructions block, and the
          okf skills, or check the block and the skills are current;
          --claude-hook adds okf hook to .claude/settings.json, and
          --skip leaves a part out
  leave-draft
          leave a pull request's drafts as drafts, by posting the
          /okf leave-draft comment as you with gh
  merge-driver
          a git merge driver that merges a record whose only conflict
          is its sign-off stamps, setting it back to draft
  migrate move bundles from OKF v0.1 or v0.2 to v0.3, rewriting the paths
          whose meaning changes; a dry run unless --write
  migrate-names
          move each signer's name out of their actor, \`human:<id> (<name>)\`,
          into \`x-okf-display-name\` and \`displayNames\`; a dry run unless
          --write
  mv      move a record, rewriting every link to it and its index line
  new     write a new draft record's frontmatter, stamped from the clock,
          and its index line
  review-comments
          post okf check --review-file's drafts as pull request review
          comments, in GitHub Actions
  sign-off
          sign records off on behalf of the person who asked, in a
          GitHub Actions run
  spec    print the OKF spec okf-tools follows, or one section of it
  status  list every record's trust state, writing nothing
  tags    list every tag in the bundles with its record count
  touch   re-stamp records' \`generated\` from the clock after an edit
  verify  mark records \`status: stable\` with a \`verified\` entry, then
          commit just those files

The okf config is okf.config.json at the repo root, or the \`okf\` key of
package.json, never both.

Run \`okf <command> --help\` for a command's options, and \`okf --version\`
for the installed version and the OKF version it supports. \`okf-verify\` is
the same as \`okf verify\`.`;

/**
 * Read `okf`'s first argument as the command to run.
 *
 * - Options come after the command, so a flag in its place names none.
 */
export function parseCommand(args: readonly string[]): ParsedCommand {
  const [name, ...rest] = args;

  if (name === "--help" || name === "-h") {
    return { kind: "help" };
  }

  if (name === "--version") {
    return { kind: "version" };
  }

  if (name !== undefined && isOkfCommand(name)) {
    return { args: rest, kind: name };
  }

  if (name === undefined) {
    return { kind: "invalid", message: "Name a command." };
  }

  return {
    kind: "invalid",
    message: name.startsWith("-")
      ? `${name} isn't a command; options follow the command, as in okf <command> ${name}.`
      : `Unknown command: ${name}.`,
  };
}

/** Whether a name is one of `okf`'s commands. */
function isOkfCommand(name: string): name is OkfCommand {
  return OKF_COMMAND_NAMES.has(name);
}
