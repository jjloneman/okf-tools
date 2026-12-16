/*
 * How the tests of `okf init --list` read one part of a scratch repo's
 * report, imported as `#test/list`.
 */

import type { PartReading } from "../src/init-list-types.ts";
import type { Outcome } from "../src/outcome.ts";
import type { ReleaseStamp } from "../src/release-stamp.ts";
import type { TestRepo } from "./repo.ts";

import { buildPartsReport } from "../src/init-list.ts";
import { PACKAGE_ENTRY } from "./init.ts";
import { fakeStamp } from "./workflows.ts";

/** The `package.json` of a repo with one bundle, its signer, and npm. */
export const LISTED_CONFIG: string = JSON.stringify({
  okf: { bundles: ["docs/decisions"], verifiedBy: "human:jjloneman" },
});

/** The version of okf-tools the tests' reports come from, fabricated. */
export const RUNNING = "9.8.7";

/** Read one part of the report on a repo, without its name and title. */
export function readPart(params: {
  /** The `okf` entry that's running. @example "/repo/src/okf-bin.ts" */
  binPath?: string;

  /** The part's name. @example "claude-hook" */
  name: string;

  /** Read the running release's stamp. @example failingStamp */
  readStamp?: () => Outcome<ReleaseStamp>;

  /** The scratch repo. @example `useTestRepo().repo` */
  repo: TestRepo;
}): PartReading {
  const { binPath = PACKAGE_ENTRY, name, readStamp = fakeStamp, repo } = params;
  const part = buildPartsReport({
    binPath,
    readStamp,
    repoRoot: repo.root,
    running: RUNNING,
  }).parts.find((listed) => listed.name === name);

  if (part === undefined) {
    throw new Error(`No part named ${name}.`);
  }

  const { detail, next, state } = part;

  return { detail, next, state };
}
