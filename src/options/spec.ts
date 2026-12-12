import {
  type CommandFlags,
  findNoPathsProblem,
  findTextProblem,
  type ParsedArgsRefusal,
  readCommandLine,
} from "./shared.ts";

/** What `okf spec`'s arguments asked for: the spec, its path, or a refusal. */
export type ParsedSpecArgs =
  | {
      /**
       * The arguments ask for the spec's text.
       *
       * @example "spec"
       */
      kind: "spec";

      /**
       * The section to print, from `--section`, normalized to its number or
       * appendix letter; `undefined` prints the whole spec.
       *
       * @example "5.2"
       */
      section: string | undefined;
    }
  | {
      /**
       * The arguments ask for the spec file's path, from `--path`.
       *
       * @example "path"
       */
      kind: "path";
    }
  | ParsedArgsRefusal;

/** How to call `okf spec`, printed for its `--help` and after a usage error. */
export const SPEC_USAGE = `usage: okf spec [options]

Prints the OKF spec okf-tools follows, the v0.3 text at the commit it pins,
from the installed package, as Markdown. It reads nothing else and writes
nothing.

options:
  --section <id>  print one section and its subsections: a number, such as
                  7 or 5.2, or an appendix letter, such as A; §7 and
                  "Appendix A" work too
  --path          print where the spec's file is on disk instead
  --help, -h      print this help`;

/** `okf spec`'s flags, which `readCommandLine` reads. */
const SPEC_FLAGS = {
  help: { short: "h", type: "boolean" },
  path: { type: "boolean" },
  section: { multiple: true, type: "string" },
} as const satisfies CommandFlags;

/** A section id once normalized: `7`, `5.2`, `A` or `B.1`. */
const SECTION_ID_PATTERN = /^(?:\d+|[A-Z])(?:\.\d+)*$/u;

/**
 * Normalize a `--section` value to the id a heading carries.
 *
 * - Drops a leading `§` and `Appendix `, and a trailing dot, and uppercases
 *   an appendix letter, so `§5.2`, `Appendix a` and `7.` all match.
 *
 * @param value - The value `--section` was given.
 * @returns the id, or `undefined` when it names no section.
 */
export function normalizeSectionId(value: string): string | undefined {
  const id = value
    .trim()
    .replace(/^§\s*/u, "")
    .replace(/^appendix\s+/iu, "")
    .replace(/\.$/u, "")
    .toUpperCase();

  return SECTION_ID_PATTERN.test(id) ? id : undefined;
}

/** Read `okf spec`'s arguments, or say why they can't run. */
export function parseSpecArgs(args: readonly string[]): ParsedSpecArgs {
  const read = readCommandLine({ args, flags: SPEC_FLAGS });

  if (read.kind !== "line") {
    return read;
  }

  const { positionals, values } = read.line;
  const sections = values.section ?? [];
  const problem =
    findNoPathsProblem({ command: "okf spec", positionals }) ??
    findTextProblem({ "--section": sections });

  if (problem !== undefined) {
    return { kind: "invalid", message: problem };
  }

  if (sections.length > 1) {
    return { kind: "invalid", message: "Pass --section once." };
  }

  const [section] = sections;

  if (values.path === true) {
    return section === undefined
      ? { kind: "path" }
      : {
          kind: "invalid",
          message: "--path prints the file's path, so it takes no --section.",
        };
  }

  if (section === undefined) {
    return { kind: "spec", section: undefined };
  }

  const id = normalizeSectionId(section);

  return id === undefined
    ? {
        kind: "invalid",
        message: `--section takes a section number, such as 7 or 5.2, or an appendix letter, such as A, but was given ${section}.`,
      }
    : { kind: "spec", section: id };
}
