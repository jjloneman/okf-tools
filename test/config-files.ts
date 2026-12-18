/** The okf config files the config tests read, built from text. */

import type { ConfigFiles } from "../src/okf-block.ts";

/** A repo with neither `okf.config.json` nor `package.json`. */
export const NO_CONFIG_FILES: ConfigFiles = {
  configFile: { kind: "absent" },
  packageJson: { kind: "absent" },
};

/** A repo whose okf config is `okf.config.json` with this text. */
export function inConfigFile(text: string): ConfigFiles {
  return {
    configFile: { kind: "text", text },
    packageJson: { kind: "absent" },
  };
}

/** A repo with only a `package.json`, with this text, if any. */
export function inPackageJson(text: string | undefined): ConfigFiles {
  return {
    configFile: { kind: "absent" },
    packageJson:
      text === undefined ? { kind: "absent" } : { kind: "text", text },
  };
}
