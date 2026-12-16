/*
 * The git call that reads objects' IDs by revision expression, such as
 * `<commit>:<path>`, from the clone, as `github-objects.ts` reads them
 * through GitHub's API, so `compareCitedObjects` can run over either.
 */

import { runGit, tryGit } from "./git.ts";

/**
 * A line of `git cat-file --batch-check` for an object the clone has; one it
 * lacks ends in "missing" instead.
 */
const FOUND_OBJECT = /^(?<id>[0-9a-f]+) \w+ \d+$/u;

/**
 * Read the ID of the object each expression names, or `undefined` for one
 * the clone doesn't have, in one `git cat-file --batch-check`.
 *
 * - The expressions go in on stdin, one a line, so one whose path holds a
 *   line break would shift every answer after it; `git rev-parse` reads each
 *   of those on its own.
 *
 * - It throws when git can't run at all, as `runGit` does.
 *
 * @returns each expression's object ID, by the expression.
 */
export function readLocalObjectIds(params: {
  /**
   * Revision expressions, such as a commit or `<commit>:<path>`.
   *
   * @example ["e8da3644c0b1…", "e8da3644c0b1…:src/a.ts"]
   */
  expressions: readonly string[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Map<string, string | undefined> {
  const { expressions, repoRoot } = params;

  const asked = expressions.filter((expression) => !expression.includes("\n"));

  // One line for each expression asked, in order.
  const answers = runGit({
    args: ["cat-file", "--batch-check"],
    input: asked.map((expression) => `${expression}\n`).join(""),
    repoRoot,
  })
    .split("\n")
    .map((line) => FOUND_OBJECT.exec(line)?.groups?.id);
  const ids = new Map(
    asked.map((expression, index) => [expression, answers[index]])
  );

  for (const expression of expressions) {
    if (!ids.has(expression)) {
      const args = ["rev-parse", "--verify", "--quiet", expression];

      ids.set(expression, tryGit({ args, repoRoot }));
    }
  }

  return ids;
}
