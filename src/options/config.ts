import { OKF_SETTINGS, type OkfSetting } from "../okf-settings.ts";
import {
  type CommandFlags,
  type ParsedArgs,
  readCommandLine,
} from "./shared.ts";

/** What an `okf config` run was asked to do. */
export type ConfigOptions =
  | {
      /**
       * `okf config list`: print every setting and the file it came from.
       *
       * @example "list"
       */
      kind: "list";
    }
  | {
      /**
       * The actor whose entry changes, from `--actor`, or `undefined` for
       * the one `okf verify` signs as.
       *
       * @example "human:TrazomGnagflow1756"
       */
      actor: string | undefined;

      /**
       * `okf config displayNames remove`: delete the actor's entry.
       *
       * @example "remove-display-name"
       */
      kind: "remove-display-name";
    }
  | {
      /**
       * The actor whose entry changes, from `--actor`, or `undefined` for
       * the one `okf verify` signs as.
       *
       * @example "human:TrazomGnagflow1756"
       */
      actor: string | undefined;

      /**
       * `okf config displayNames set`: give the actor a name, or none.
       *
       * @example "set-display-name"
       */
      kind: "set-display-name";

      /**
       * The name, or `null` from `--none`, for an actor shown by username
       * only.
       *
       * @example "Wolfgang Amadeus Mozart"
       */
      name: null | string;
    };

/** How to call `okf config`, printed for `--help` and after a usage error. */
export const CONFIG_USAGE = `usage: okf config list
       okf config displayNames set <name> [--actor <actor>]
       okf config displayNames set --none [--actor <actor>]
       okf config displayNames remove [--actor <actor>]

Lists the okf config, or edits one setting in the file that holds it,
okf.config.json or the \`okf\` key of package.json. It commits nothing.

subcommands:
  list            print every setting, its value and the file it came
                  from, writing nothing
  displayNames set <name>
                  give the actor the display name a sign-off writes beside
                  it; quote a name with spaces, and pass -- before a name
                  that starts with -
  displayNames set --none
                  record that the actor has no display name, so it's shown
                  by username only
  displayNames remove
                  delete the actor's entry, so a sign-off writes no
                  display name beside it

options:
  --actor <actor> the actor whose entry changes (default: \`verifiedBy\`,
                  who okf verify signs as)
  --help, -h      print this help

An edit refuses a value okf verify would refuse, and changes nothing when
the config can't be read. It writes the whole \`displayNames\` value in
okf.config.json, and the whole \`okf\` value in package.json, in the file's
own layout, so a comment inside that value is lost.

An agent runs it only when the person asks, since it writes a name into
the repo for them; \`okf guide\` prints the rules.`;

/** `okf config`'s flags, which `readCommandLine` reads. */
const CONFIG_FLAGS = {
  actor: { type: "string" },
  help: { short: "h", type: "boolean" },
  none: { type: "boolean" },
} as const satisfies CommandFlags;

/** The setting `okf config` edits so far, as its exact config key. */
const DISPLAY_NAMES: OkfSetting = "displayNames";

/** The settings, for looking one up. */
const SETTING_NAMES: ReadonlySet<string> = new Set(OKF_SETTINGS);

/** Read `okf config`'s command line into options, or say why it can't run. */
export function parseConfigArgs(
  args: readonly string[]
): ParsedArgs<ConfigOptions> {
  const read = readCommandLine({ args, flags: CONFIG_FLAGS });

  if (read.kind !== "line") {
    return read;
  }

  const { positionals, values } = read.line;
  const [setting, verb, ...rest] = positionals;
  const { actor } = values;
  const isNone = values.none === true;

  if (setting === undefined) {
    return {
      kind: "invalid",
      message: "Name a subcommand: list, or a setting such as displayNames.",
    };
  }

  if (setting === "list") {
    return verb === undefined && actor === undefined && !isNone
      ? { kind: "options", options: { kind: "list" } }
      : { kind: "invalid", message: "okf config list takes nothing more." };
  }

  if (setting !== DISPLAY_NAMES) {
    return { kind: "invalid", message: describeUnknownSetting(setting) };
  }

  if (verb === "remove") {
    return rest.length === 0 && !isNone
      ? { kind: "options", options: { actor, kind: "remove-display-name" } }
      : {
          kind: "invalid",
          message:
            "okf config displayNames remove takes no name and no --none; pass --actor to name another actor.",
        };
  }

  if (verb !== "set") {
    return {
      kind: "invalid",
      message:
        verb === undefined
          ? "Name what to do with displayNames: set or remove."
          : `Unknown subcommand: displayNames ${verb}. Use set or remove.`,
    };
  }

  return readSet({ actor, isNone, names: rest });
}

/** Say why a setting can't be edited, pointing a near miss at its key. */
function describeUnknownSetting(setting: string): string {
  if (setting.replaceAll("-", "").toLowerCase() === "displaynames") {
    return `Unknown subcommand: ${setting}. Use displayNames, the setting's key as the config spells it.`;
  }

  return SETTING_NAMES.has(setting)
    ? `okf config can't edit ${setting} yet; edit it in the okf config by hand, and run okf config list to check it.`
    : `Unknown subcommand: ${setting}. Use list or displayNames.`;
}

/** Read `displayNames set`'s name, or `--none`, which takes its place. */
function readSet(params: {
  /** `--actor`, if passed. @example "human:a" */
  actor: string | undefined;

  /** Whether `--none` was passed. @example false */
  isNone: boolean;

  /** The words after `set`. @example ["Wolfgang Amadeus Mozart"] */
  names: readonly string[];
}): ParsedArgs<ConfigOptions> {
  const { actor, isNone, names } = params;
  const [name, ...extra] = names;

  if (isNone) {
    return name === undefined
      ? {
          kind: "options",
          options: { actor, kind: "set-display-name", name: null },
        }
      : {
          kind: "invalid",
          message: "Pass a name or --none, not both.",
        };
  }

  if (name === undefined) {
    return {
      kind: "invalid",
      message:
        "Name the display name, or pass --none for an actor shown by username only.",
    };
  }

  return extra.length === 0
    ? { kind: "options", options: { actor, kind: "set-display-name", name } }
    : {
        kind: "invalid",
        message: `Pass the name as one argument, in quotes, such as "${names.join(" ")}".`,
      };
}
