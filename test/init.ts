/*
 * What `okf init` writes and says, for the tests of its merge driver and
 * its Claude Code hook.
 *
 * - An exported text built from other names is joined with `+`, so it keeps
 *   the `string` annotation `isolatedDeclarations` needs, which lint drops
 *   from a template.
 */

import { HOOK_MARKER } from "../src/init-hook.ts";
import { MERGE_DRIVER_ARGUMENTS } from "../src/merge-config.ts";

/** The command `okf init` writes for the package's bin. */
export const COMMAND: string =
  'if [ -x "$CLAUDE_PROJECT_DIR"/node_modules/.bin/okf ]; then "$CLAUDE_PROJECT_DIR"/node_modules/.bin/okf hook; fi ' +
  HOOK_MARKER;

/** The driver `okf init` sets in a repo that doesn't hold okf's source. */
export const DRIVER: string =
  "if node_modules/.bin/okf --version >/dev/null 2>&1; then node_modules/.bin/okf " +
  MERGE_DRIVER_ARGUMENTS +
  "; else git merge-file --marker-size=%L -L %X -L %S -L %Y %A %O %B; fi";

/** The `.gitattributes` `okf init` writes for `docs/decisions` alone. */
export const LINES: string = [
  "# okf:start",
  "# Written by `okf init` from @jjloneman/okf-tools, so git merges the records with `okf merge-driver`. Run it again to refresh these lines.",
  "docs/decisions/**/*.md merge=okf",
  "# okf:end",
  "",
].join("\n");

/** What `okf init` says when it sets the clone's git config. */
export const MERGE_SET: readonly string[] = [
  "[okf] Set merge.okf.driver in this clone's git config.",
  "[okf] Set merge.okf.name in this clone's git config.",
];

/** What a run that writes no optional part ends by saying. */
export const OPTIONAL_OFF =
  "[okf] 6 optional parts are off; run okf init --list to see them.";

/** An `okf` entry outside the repo, so the hook runs the package's bin. */
export const PACKAGE_ENTRY = "/elsewhere/node_modules/okf/dist/okf-bin.js";
