import {
  type CommandFlags,
  findBundleFlagProblem,
  findTextProblem,
  type ParsedArgs,
  readCommandLine,
} from "./shared.ts";

/** The flags and path an `okf new` run was given. */
export type NewOptions = {
  /**
   * Bundle directories passed with `--bundle`, relative to where the command
   * was run; empty means "use the config".
   *
   * @example `["docs/decisions"]`
   */
  bundles: readonly string[];

  /**
   * The producer passed with `--by`, written as `generated.by`.
   *
   * @example "claude-code/claude-opus-5-5"
   */
  by: string;

  /**
   * The `description` passed with `--description`, if any.
   *
   * @example "Every export returns a fallback instead of throwing."
   */
  description: string | undefined;

  /**
   * Whether `--dry-run` asked to print the record and its index's edit as
   * diffs and write nothing.
   *
   * @example true
   */
  isDryRun: boolean;

  /**
   * The record's path, relative to where the command was run.
   *
   * @example "docs/decisions/package-promise.md"
   */
  recordPath: string;

  /**
   * The tags passed with `--tag`, sorted, each once.
   *
   * @example `["api", "cli"]`
   */
  tags: readonly string[];

  /**
   * The `title` passed with `--title`, if any.
   *
   * @example "What every export promises"
   */
  title: string | undefined;

  /**
   * The record's `type`, passed with `--type`.
   *
   * @example "Decision"
   */
  type: string;
};

/** How to call `okf new`, printed for `--help` and after a usage error. */
export const NEW_USAGE = `usage: okf new <record> --type <type> --by <producer> [options]

Writes a new record with only its frontmatter: its \`type\`, any title,
description, and tags given, \`status: draft\`, and \`generated\` stamped
with --by and the time from the clock. Then it syncs the index.md that
lists it, as \`okf index\` does. It never overwrites a file, never adds
\`verified\`, and writes nothing when either step can't be done.

options:
  --type <type>         the record's \`type\`, such as Decision
  --by <producer>       who wrote it: \`<producer>/<version>\` for a tool or
                        an agent, or \`human:<id>\` for a person
  --title <title>       its \`title\`
  --description <text>  its \`description\`, one sentence
  --tag <tag>           a tag; repeat for more
  --dry-run             print the record and its index's edit as diffs,
                        and write nothing
  --bundle <dir>        a bundle directory it goes in; repeat for more
                        (default: \`okf.bundles\` in package.json)
  --help, -h            print this help`;

/** `okf new`'s flags, which `readCommandLine` reads. */
const NEW_FLAGS = {
  bundle: { multiple: true, type: "string" },
  by: { type: "string" },
  description: { type: "string" },
  "dry-run": { type: "boolean" },
  help: { short: "h", type: "boolean" },
  tag: { multiple: true, type: "string" },
  title: { type: "string" },
  type: { type: "string" },
} as const satisfies CommandFlags;

/** Read `okf new`'s command line into options, or say why it can't run. */
export function parseNewArgs(args: readonly string[]): ParsedArgs<NewOptions> {
  const read = readCommandLine({ args, flags: NEW_FLAGS });

  if (read.kind !== "line") {
    return read;
  }

  const { positionals, values } = read.line;
  const [recordPath, extra] = positionals;
  const bundles = values.bundle ?? [];
  const tags = [...new Set(values.tag ?? [])].sort();
  const { by, description, title, type } = values;

  if (recordPath === undefined || extra !== undefined) {
    return { kind: "invalid", message: "Name exactly one record to write." };
  }

  if (type === undefined || by === undefined) {
    return { kind: "invalid", message: "okf new needs --type and --by." };
  }

  const problem =
    findBundleFlagProblem(bundles) ??
    findTagProblem(tags) ??
    findTextProblem({
      "--by": [by],
      "--description": description === undefined ? [] : [description],
      "--tag": tags,
      "--title": title === undefined ? [] : [title],
      "--type": [type],
    });

  return problem === undefined
    ? {
        kind: "options",
        options: {
          bundles,
          by,
          description,
          isDryRun: values["dry-run"] === true,
          recordPath,
          tags,
          title,
          type,
        },
      }
    : { kind: "invalid", message: problem };
}

/**
 * Check the `--tag` values: a tag holds no whitespace or backtick, since the
 * tag index writes each one in backticks and reads it back by them.
 *
 * @returns the problem with the first tag that has one, or `undefined`.
 */
function findTagProblem(tags: readonly string[]): string | undefined {
  const bad = tags.find((tag) => /[\s`]/u.test(tag));

  return bad === undefined
    ? undefined
    : `--tag ${JSON.stringify(bad)} can't hold whitespace or a backtick.`;
}
