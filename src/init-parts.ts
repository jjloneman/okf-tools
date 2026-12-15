/*
 * The parts `okf init` writes by default that a repo can leave out, in one
 * table, and the reader of the names `okf.skip` and `--skip` take.
 *
 * - What's written only when asked for, such as the Claude Code hook, the
 *   Copilot file and the workflow callers, has no row: not asking skips it.
 *
 * - It imports nothing, since every command that reads the config loads it.
 */

/** The name of a part `okf.skip` can list. */
export type InitPartName = (typeof INIT_PARTS)[number]["name"];

/** The instruction file every run writes the block to, unless it's skipped. */
export const AGENTS_PATH = "AGENTS.md";

/**
 * Every part a repo can leave out, sorted by name: the name `okf.skip` and
 * `--skip` take, and where the part is written, for messages.
 */
export const INIT_PARTS = [
  { name: "agent-block", where: "AGENTS.md" },
  { name: "merge-driver", where: ".gitattributes and git config" },
  { name: "skills", where: ".claude/skills" },
] as const;

/** The parts' names as a message lists them. */
export const INIT_PART_NAMES: string = INIT_PARTS.map(({ name }) => name).join(
  ", "
);

/**
 * Read a list of part names, as `okf.skip` holds it or `--skip` gives it.
 *
 * @param value - the list, as parsed from JSON or from the flags.
 * @returns the parts, each once, in the table's order, or `undefined` when
 *   the value isn't a list or names something else.
 */
export function readInitParts(value: unknown): InitPartName[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const names = new Set<unknown>(value);
  const parts = INIT_PARTS.map(({ name }) => name).filter((name) =>
    names.has(name)
  );

  return parts.length === names.size ? parts : undefined;
}
