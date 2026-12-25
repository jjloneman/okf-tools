/*
 * The setup the tests of `okf merge-driver` share, imported as
 * `#test/merge-driver`.
 *
 * - `useMergeDriver` gives a file a scratch repo with one bundle, and runs
 *   the driver on three versions in this process, so its coverage counts.
 *
 * - `turnOnDriver` has git run it in a scratch repo, for the tests of a real
 *   merge.
 */

import path from "node:path";

import { useCli } from "./cli.ts";
import { MOVE_FROM } from "./records.ts";
import { OKF_BIN, type TestRepo } from "./repo.ts";

/** One bundle, whose records the driver merges. */
const CONFIG = JSON.stringify({ okf: { bundles: ["docs/decisions"] } });

/** Three versions of a record, as git passes them. */
type Versions = {
  /** The common ancestor's text. @example `"---\ntype: Decision\n---\n"` */
  base: string;

  /** The current side's text. @example `"---\ntype: Decision\n---\n"` */
  ours: string;

  /** The other side's text. @example `"---\ntype: Decision\n---\n"` */
  theirs: string;
};

/**
 * Have git run the driver on `docs/decisions` in a scratch repo; the caller
 * commits the `.gitattributes` it writes.
 */
export function turnOnDriver(repo: TestRepo): void {
  repo.git(
    "config",
    "merge.okf.driver",
    `node ${JSON.stringify(OKF_BIN)} merge-driver --marker-size=%L --base-label=%S --ours-label=%X --theirs-label=%Y -- %O %A %B %P`
  );

  repo.write(".gitattributes", "docs/decisions/*.md merge=okf\n");
}

/**
 * Give the calling file a scratch repo per test, `okf`, the lines each run
 * prints, and `merge`, the driver run on three versions, which writes the
 * merge to `ours` at the repo's root and returns the exit code.
 */
export function useMergeDriver(): {
  /** Run the driver. @example `merge({ base, ours, theirs })` */
  merge: (versions: Versions) => Promise<number>;
} & ReturnType<typeof useCli> {
  const cli = useCli(CONFIG);
  const { repo, runOkf } = cli;

  const merge = ({ base, ours, theirs }: Versions): Promise<number> => {
    repo.write("base", base);
    repo.write("ours", ours);
    repo.write("theirs", theirs);

    return runOkf({
      args: [
        "merge-driver",
        "--",
        ...["base", "ours", "theirs"].map((name) => path.join(repo.root, name)),
        MOVE_FROM,
      ],
    });
  };

  return { ...cli, merge };
}
