import {
  type CommandFlags,
  findNoPathsProblem,
  type ParsedArgs,
  readCommandLine,
} from "./shared.ts";

/** The flags an `okf migrate-names` run was given. */
export type MigrateNamesOptions = {
  /** Whether to apply the changes, from `--write`. @example false */
  shouldWrite: boolean;
};

/**
 * How to call `okf migrate-names`, printed for `--help` and after a usage
 * error.
 */
export const MIGRATE_NAMES_USAGE = `usage: okf migrate-names [options]

Moves each signer's name out of their actor, in every bundle the okf config
lists:

- each \`verified\` event's \`by: "human:<id> (<name>)"\` becomes
  \`by: "human:<id>"\` with \`x-okf-display-name: "<name>"\`, its \`at\` kept,
  so no sign-off is renewed

- each name goes into \`displayNames\` in the okf config, and \`verifiedBy\`
  and \`signers\` lose theirs

- an actor written with two names, or an event whose name disagrees, is
  reported and left for the signer

Without --write it prints each change as a diff and writes nothing. It
commits nothing. Run it when no open pull request changes a record.

options:
  --write     apply the changes
  --help, -h  print this help`;

/** `okf migrate-names`'s flags, which `readCommandLine` reads. */
const MIGRATE_NAMES_FLAGS = {
  help: { short: "h", type: "boolean" },
  write: { type: "boolean" },
} as const satisfies CommandFlags;

/**
 * Read `okf migrate-names`'s command line into options, or say why it can't
 * run.
 */
export function parseMigrateNamesArgs(
  args: readonly string[]
): ParsedArgs<MigrateNamesOptions> {
  const read = readCommandLine({ args, flags: MIGRATE_NAMES_FLAGS });

  if (read.kind !== "line") {
    return read;
  }

  const { positionals, values } = read.line;
  const problem = findNoPathsProblem({
    command: "okf migrate-names",
    positionals,
  });

  return problem === undefined
    ? { kind: "options", options: { shouldWrite: values.write === true } }
    : { kind: "invalid", message: problem };
}
