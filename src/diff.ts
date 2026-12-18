import type { RunContext } from "./run-context.ts";

import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import { describeError } from "./output.ts";
import { checkRecordText } from "./record-text.ts";
import { resolveRecordPaths } from "./repo-paths.ts";
import { readRecordText } from "./repo.ts";
import { describeSignOffDiff, readSignOffDiff } from "./sign-off-diff.ts";

/**
 * Print what changed in each named record since the signer's last sign-off,
 * or the whole record when no commit shows that, changing nothing.
 *
 * - A record that can't be read or diffed, or a file that isn't a concept
 *   (§3.2), is reported, and the rest are still printed.
 *
 * @returns the exit code: `1` when a record can't be found, read, or diffed,
 * or a named file isn't a concept, else `0`.
 */
export function runDiff(params: {
  /**
   * The resolved run: repo, config, bundles, signer, and output.
   *
   * @example `{ bundleDirs: ["docs/decisions"], … }`
   */
  context: RunContext;

  /**
   * The record paths to diff, as the person typed them.
   *
   * @example ["docs/a.md"]
   */
  recordPaths: readonly string[];
}): ExitCode {
  const { context, recordPaths } = params;
  const { bundleDirs, cwd, excludeGlobs, output, repoRoot, verifiedBy } =
    context;

  const resolved = resolveRecordPaths({
    bundleDirs,
    cwd,
    excludeGlobs,
    recordPaths,
    repoRoot,
  });

  if (!resolved.isOk) {
    output.error(resolved.reason);

    return EXIT_CODES.failure;
  }

  let code: ExitCode = EXIT_CODES.ok;

  for (const filePath of resolved.value) {
    let text: string;

    try {
      text = readRecordText({ filePath, repoRoot });
    } catch (error) {
      output.error(`${filePath} can't be read: ${describeError(error)}`);
      code = EXIT_CODES.failure;

      continue;
    }

    const checked = checkRecordText({
      displayName: undefined,
      isReadOnly: true,
      text,
      verifiedBy,
    });

    if (checked.kind === "notRecord") {
      output.error(
        `${filePath} ${checked.problem}, so it isn't a record (§3.2).`
      );

      code = EXIT_CODES.failure;

      continue;
    }

    const diff = readSignOffDiff({ filePath, repoRoot, text, verifiedBy });

    if (!diff.isOk) {
      output.error(diff.reason);
      code = EXIT_CODES.failure;

      continue;
    }

    const { body, heading } = describeSignOffDiff({
      diff: diff.value,
      filePath,
      verifiedBy,
    });

    output.info(body === "" ? heading : `${heading}\n\n${body}`);
  }

  return code;
}
