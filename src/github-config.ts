/*
 * Reads the two files a repo's okf config can come from at a ref, through
 * GitHub's API, for `readOkfBlock`, as `config-files.ts` reads them in a
 * checkout.
 *
 * - Both are read at once, since every check that reads the config now
 *   reads two files.
 *
 * - A 404 means the file is absent; any other failure on either means the
 *   config is unread, never absent, so a passing outage can't hide a file.
 */

import type { GitHubClient } from "./github-client.ts";
import type { Outcome } from "./outcome.ts";

import { readRepoText, type RepoFile } from "./github-contents.ts";
import {
  CONFIG_FILE,
  type ConfigFile,
  type ConfigFiles,
  PACKAGE_JSON,
} from "./okf-block.ts";

/** Read both config files at a commit or full ref. */
export async function readConfigFilesAt(params: {
  /** The client. @example `createGitHubClient(target)` */
  client: Pick<GitHubClient, "readFile">;

  /** Whose files they are, for a failure. @example "the pull request" */
  owner: string;

  /** The commit or full ref to read at. @example "refs/heads/main" */
  ref: string;
}): Promise<Outcome<ConfigFiles>> {
  const { client, owner, ref } = params;

  const [configRead, packageRead] = await Promise.all([
    client.readFile({ path: CONFIG_FILE, ref }),
    client.readFile({ path: PACKAGE_JSON, ref }),
  ]);

  if (!configRead.isOk) {
    return {
      isOk: false,
      reason: `Couldn't read ${owner}'s ${CONFIG_FILE}: ${configRead.reason}`,
    };
  }

  if (!packageRead.isOk) {
    return {
      isOk: false,
      reason: `Couldn't read ${owner}'s ${PACKAGE_JSON}: ${packageRead.reason}`,
    };
  }

  return {
    isOk: true,
    value: {
      configFile: toConfigFile(configRead.value),
      packageJson: toConfigFile(packageRead.value),
    },
  };
}

/** Turn a file GitHub sent, or none, into a `ConfigFile`. */
function toConfigFile(file: RepoFile | undefined): ConfigFile {
  if (file === undefined) {
    return { kind: "absent" };
  }

  const text = readRepoText(file);

  return text.isOk
    ? { kind: "text", text: text.value }
    : { kind: "unreadable", reason: text.reason };
}
