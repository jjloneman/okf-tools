/*
 * The one table of everything okf-tools offers a repo, which `okf init
 * --list` reports on: each part's name, what it covers, and how it's read.
 *
 * - A test fails when an `okf init` flag, an `okf` setting or a reusable
 *   workflow is covered by no part here, so a new one can't go unlisted.
 *
 * - A part `okf init --check` checks is judged by the same functions, so the
 *   two never disagree.
 */

import type { PartReading } from "./init-list-types.ts";
import type { OkfSetting } from "./okf-settings.ts";

import { HOUSE_RULE_NAMES } from "./house-rules-config.ts";
import { HOUSE_PRESETS } from "./house-rules-preset.ts";
import { INDEX_FILE } from "./index-links.ts";
import {
  describeBundleFlags,
  describeInit,
  FIRST_BUNDLE,
  hasSigner,
  nameSetting,
  type RepoFacts,
  SIGNER_PLACEHOLDER,
} from "./init-list-facts.ts";
import {
  COPILOT_PATH,
  readBlock,
  readClaudeHook,
  readConfigSchema,
  readMergeDriver,
  readSkills,
} from "./init-list-files.ts";
import { describeInstall } from "./init-list-install.ts";
import {
  readCheckInCi,
  readDashboard,
  readSignOffComment,
  readSignOffFromGitHub,
} from "./init-list-workflows.ts";
import { AGENTS_PATH, type InitPartName } from "./init-parts.ts";
import { compareVersions, readDeclaredVersion } from "./migrate-index.ts";
import { UNDECLARED_VERSION } from "./migrate-plan.ts";
import { CONFIG_FILE } from "./okf-block.ts";
import { readRepoFile } from "./repo-file.ts";
import { SUPPORTED_SPEC_VERSION } from "./version.ts";

/** A part okf-tools offers a repo, and how to read its state. */
export type PartRow = {
  /**
   * What the part covers: the `okf init` flags that write it, the `okf`
   * settings that hold it, and the reusable workflows it runs.
   *
   * @example `{ flags: ["claude-hook"] }`
   */
  covers: {
    /**
     * The `okf init` flags, without their dashes.
     *
     * @example `["claude-hook"]`
     */
    flags?: readonly string[];

    /** The settings in the okf config. @example `["signers"]` */
    settings?: readonly OkfSetting[];

    /** The reusable workflows' file names. @example `["okf-sign-off.yml"]` */
    workflows?: readonly string[];
  };

  /**
   * Whether a plain `okf init` leaves the part out, so its closing line
   * counts it when it's missing.
   *
   * @example true
   */
  isOptional: boolean;

  /** The part's name in the JSON report. @example "claude-hook" */
  name: string;

  /**
   * Whether the part can't be read while the okf config can't.
   *
   * @example false
   */
  needsConfig: boolean;

  /**
   * Judge the part in a repo.
   *
   * @example `() => ({ detail: "", next: [], state: "in-use" })`
   */
  read: (facts: RepoFacts) => PartReading;

  /**
   * The name `okf.skip` leaves the part out by, if it can.
   *
   * @example "skills"
   */
  skippedAs?: InitPartName;

  /** The part's title in the text report. @example "Claude Code hook" */
  title: string;
};

/** Every part okf-tools offers, in the order the report lists them. */
export const LISTED_PARTS: readonly PartRow[] = [
  {
    covers: {},
    isOptional: false,
    name: "okf-tools",
    needsConfig: false,
    read: readOkfTools,
    title: "okf-tools",
  },
  {
    covers: {
      flags: ["bundle", "by"],
      settings: ["bundles", "displayNames", "verifiedBy"],
    },
    isOptional: false,
    name: "bundles",
    needsConfig: true,
    read: readBundles,
    title: "Bundles and signer",
  },
  {
    covers: {},
    isOptional: false,
    name: "config-schema",
    needsConfig: false,
    read: readConfigSchema,
    title: "Config schema",
  },
  {
    covers: {},
    isOptional: false,
    name: "okf-version",
    needsConfig: true,
    read: readOkfVersion,
    title: "OKF version",
  },
  {
    covers: { settings: ["rules"] },
    isOptional: true,
    name: "house-rules",
    needsConfig: true,
    read: readHouseRules,
    title: "House rules",
  },
  {
    covers: {},
    isOptional: false,
    name: "agent-block",
    needsConfig: false,
    read: (facts) => readBlock({ facts, filePath: AGENTS_PATH }),
    skippedAs: "agent-block",
    title: "Agent rules",
  },
  {
    covers: {},
    isOptional: false,
    name: "skills",
    needsConfig: false,
    read: readSkills,
    skippedAs: "skills",
    title: "Skills",
  },
  {
    covers: { flags: ["git-config-only", "no-git-config"] },
    isOptional: false,
    name: "merge-driver",
    needsConfig: true,
    read: readMergeDriver,
    skippedAs: "merge-driver",
    title: "Merge driver",
  },
  {
    covers: { flags: ["claude-hook"] },
    isOptional: true,
    name: "claude-hook",
    needsConfig: false,
    read: readClaudeHook,
    title: "Claude Code hook",
  },
  {
    covers: { flags: ["copilot"] },
    isOptional: true,
    name: "copilot",
    needsConfig: false,
    read: (facts) =>
      readBlock({ facts, filePath: COPILOT_PATH, flag: "--copilot" }),
    title: "Copilot rules",
  },
  {
    covers: { flags: ["workflows"], workflows: ["okf-check.yml"] },
    isOptional: true,
    name: "ci-check",
    needsConfig: false,
    read: readCheckInCi,
    title: "Check in CI",
  },
  {
    covers: { flags: ["workflows"], workflows: ["okf-check.yml"] },
    isOptional: true,
    name: "sign-off-comment",
    needsConfig: false,
    read: readSignOffComment,
    title: "Sign-off comment",
  },
  {
    covers: {
      flags: ["sign-off-environment"],
      settings: ["signers"],
      workflows: ["okf-sign-off.yml"],
    },
    isOptional: true,
    name: "github-sign-off",
    needsConfig: true,
    read: readSignOffFromGitHub,
    title: "Sign-off from GitHub",
  },
  {
    covers: { flags: ["dashboard"], workflows: ["okf-dashboard.yml"] },
    isOptional: true,
    name: "dashboard",
    needsConfig: true,
    read: readDashboard,
    title: "Dashboard issue",
  },
];

/** The step that starts a bundle's root `index.md`. */
function describeNewIndex(dir: string): string {
  return `create ${dir}/${INDEX_FILE} with okf_version: "${SUPPORTED_SPEC_VERSION}" in its frontmatter`;
}

/** Name how a declared version compares, from `compareVersions`' answer. */
function describeOrder(order: number): "current" | "newer" | "older" {
  if (order === 0) {
    return "current";
  }

  return order < 0 ? "older" : "newer";
}

/** Judge which bundles the config names, and who signs them off. */
function readBundles(facts: RepoFacts): PartReading {
  const { bundles, foundBundles } = facts;

  if (!bundles.isOk) {
    return {
      detail: bundles.reason,
      next:
        describeBundleFlags(facts).length > 0
          ? []
          : [
              `fix ${nameSetting({ facts, key: "bundles" })} in ${facts.configTarget}`,
            ],
      state: "outdated",
    };
  }

  if (bundles.value.length > 0) {
    const list = bundles.value.join(", ");

    return hasSigner(facts)
      ? { detail: list, next: [], state: "in-use" }
      : {
          detail: `${list}; ${nameSetting({ facts, key: "verifiedBy" })} names no one`,
          next: [describeInit({ facts, flags: ["--by", SIGNER_PLACEHOLDER] })],
          state: "outdated",
        };
  }

  return foundBundles.length > 0
    ? {
        detail: `${nameSetting({ facts, key: "bundles" })} names none; found ${foundBundles.join(", ")}`,
        next: [describeInit({ facts })],
        state: "missing",
      }
    : {
        detail: "no bundle found",
        next: [describeNewIndex(FIRST_BUNDLE), describeInit({ facts })],
        state: "missing",
      };
}

/** Judge one bundle's declared OKF version against the one supported. */
function readBundleVersion(params: {
  /** The bundle's folder, from the repo root. @example "docs/decisions" */
  dir: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): {
  /** What the bundle declares. @example "docs/decisions is v0.2" */
  detail: string;

  /** The edit by hand it needs first, if any. @example undefined */
  fix: string | undefined;

  /** How its version stands. @example "older" */
  kind: "current" | "newer" | "older" | "unreadable";
} {
  const { dir, repoRoot } = params;
  const filePath = `${dir}/${INDEX_FILE}`;
  const read = readRepoFile({ filePath, repoRoot });

  if (!read.isOk) {
    return { detail: read.reason, fix: undefined, kind: "unreadable" };
  }

  if (read.value === undefined) {
    return {
      detail: `${dir} has no ${INDEX_FILE}`,
      fix: describeNewIndex(dir),
      kind: "unreadable",
    };
  }

  const declared = readDeclaredVersion(read.value);

  if (!declared.isOk) {
    return {
      detail: `${filePath} ${declared.reason}`,
      fix: `fix ${filePath} by hand`,
      kind: "unreadable",
    };
  }

  const order = compareVersions({
    left: declared.value ?? UNDECLARED_VERSION,
    right: SUPPORTED_SPEC_VERSION,
  });

  if (order === undefined) {
    return {
      detail: `${dir} declares "${declared.value}", which isn't an OKF version`,
      fix: `fix okf_version in ${filePath} by hand`,
      kind: "unreadable",
    };
  }

  return {
    detail:
      declared.value === undefined
        ? `${dir} declares no version`
        : `${dir} is v${declared.value}`,
    fix: undefined,
    kind: describeOrder(order),
  };
}

/**
 * Judge the house rules: how many are on, and which recommended ones the
 * repo never set.
 *
 * - A rule set to `"off"` is a choice, so it's never counted as a gap, and a
 *   repo that set every recommended one off is told nothing more.
 */
function readHouseRules(facts: RepoFacts): PartReading {
  const { isSet, names, onCount } = facts.houseRules;
  const recommended = Object.keys({ ...HOUSE_PRESETS.recommended });
  const unset = recommended.filter((name) => !names.includes(name));
  const target = facts.configTarget;
  const next = isSet
    ? `add "extends": "recommended" to ${nameSetting({ facts, key: "rules" })} in ${target}`
    : `add "rules": "recommended" to ${target === CONFIG_FILE ? target : `okf in ${target}`}`;

  if (names.length === 0) {
    return { detail: "none on", next: [next], state: "missing" };
  }

  const detail = `${onCount} of ${HOUSE_RULE_NAMES.length} on`;

  return unset.length === 0
    ? { detail, next: [], state: "in-use" }
    : {
        detail: `${detail}; ${unset.length} of the ${recommended.length} recommended not set`,
        next: [next],
        state: onCount === 0 ? "missing" : "in-use",
      };
}

/** Judge the repo's okf-tools against the version running. */
function readOkfTools(facts: RepoFacts): PartReading {
  const { install, manager, manifestState, running } = facts;
  const { comparison, version } = install;
  const step = describeInstall({ manager, version: running });

  if (manifestState === "unreadable") {
    return {
      detail: "package.json can't be read",
      next: [],
      state: "outdated",
    };
  }

  if (manifestState === "missing") {
    return {
      detail: `no package.json, so okf-tools isn't pinned; okf init keeps the config in ${CONFIG_FILE}`,
      next: ["create a package.json, such as with npm init --yes", step],
      state: "missing",
    };
  }

  switch (comparison) {
    case "absent": {
      return {
        detail: "not in the root package.json",
        next: [step],
        state: "missing",
      };
    }

    case "newer": {
      return {
        detail: `${version}, newer than the ${running} reporting`,
        next: [],
        state: "in-use",
      };
    }

    case "older": {
      return {
        detail: `${version}, older than ${running}`,
        next: [step],
        state: "outdated",
      };
    }

    case "same": {
      return { detail: running, next: [], state: "in-use" };
    }

    case "source": {
      return {
        detail: "this repo is okf-tools' own source",
        next: [],
        state: "in-use",
      };
    }

    case "unknown": {
      return {
        detail: `${version}, which can't be compared with ${running}`,
        next: [],
        state: "in-use",
      };
    }
  }
}

/** Judge the OKF version each bundle declares. */
function readOkfVersion(facts: RepoFacts): PartReading {
  const { bundles, foundBundles, manager, repoRoot } = facts;

  if (!bundles.isOk) {
    return { detail: bundles.reason, next: [], state: "outdated" };
  }

  const dirs = bundles.value.length > 0 ? bundles.value : foundBundles;

  if (dirs.length === 0) {
    return { detail: "no bundle yet", next: [], state: "not-applicable" };
  }

  const found = dirs.map((dir) => readBundleVersion({ dir, repoRoot }));
  const kinds = new Set(found.map(({ kind }) => kind));
  const migrate = [facts.okf, "migrate", ...describeBundleFlags(facts)].join(
    " "
  );

  return {
    detail: found.map(({ detail }) => detail).join(", "),
    next: [
      ...found.flatMap(({ fix }) => (fix === undefined ? [] : [fix])),
      ...(kinds.has("older") ? [migrate, `${migrate} --write`] : []),
      ...(kinds.has("newer")
        ? [describeInstall({ manager, version: "latest" })]
        : []),
    ],
    state: kinds.size === 1 && kinds.has("current") ? "in-use" : "outdated",
  };
}
