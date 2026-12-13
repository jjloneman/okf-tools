import type { GitHubClient } from "../src/github-client.ts";
import type { Outcome } from "../src/outcome.ts";

import { type RepoFile, toGitBlobId } from "../src/github-contents.ts";

/** A fabricated commit a draft comment was written for. */
export const COMMIT: string = "c".repeat(40);

/** A fabricated head the records were read at. */
export const HEAD: string = "d".repeat(40);

/** A record's text citing the given resources, one `sources` entry each. */
export function citing(...resources: string[]): string {
  const entries = resources.map(
    (resource, index) => `  - id: s${String(index)}\n    resource: ${resource}`
  );

  return [
    "---",
    "type: Decision",
    "sources:",
    ...entries,
    "---",
    "",
    "# A",
    "",
  ].join("\n");
}

/**
 * A client whose object reads answer from a map, or fail, and that counts
 * how many reads it made.
 */
export function fakeObjects(ids: Outcome<Map<string, string | undefined>>): {
  /** The client under test. @example `fakeObjects(…).client` */
  client: Pick<GitHubClient, "readObjectIds">;

  /** The expressions each read asked for. @example [["c1:a.ts"]] */
  reads: (readonly string[])[];
} {
  const reads: (readonly string[])[] = [];

  return {
    client: {
      readObjectIds: (expressions) => {
        reads.push(expressions);

        return Promise.resolve(ids);
      },
    },
    reads,
  };
}

/** A record as the contents API answers for it, under its own blob. */
export function file(text: string): RepoFile {
  const bytes = Buffer.from(text);

  return { bytes, sha: toGitBlobId(bytes), type: "file" };
}

/** Object IDs answering every path the same at the commit and the head. */
export function sameAtBoth(
  paths: readonly string[]
): Map<string, string | undefined> {
  return new Map([
    [COMMIT, COMMIT],
    ...paths.flatMap((path): [string, string][] => [
      [`${COMMIT}:${path}`, `blob-${path}`],
      [`${HEAD}:${path}`, `blob-${path}`],
    ]),
  ]);
}
