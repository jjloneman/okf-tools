/*
 * The JSON Schema for `okf.config.json`, which `schema.json` ships, built
 * from the constants `config.ts` reads the settings with, so an editor offers
 * and checks the same names and values the parser takes.
 *
 * - `schema.json` is this module's output, committed and published; a test
 *   fails when the two differ, and `pnpm run schema` writes it again.
 *
 * - A key it doesn't list is refused, apart from `$schema`, as `okf check`
 *   warns about one (`unknown-settings.ts`), so a misspelled setting shows
 *   as it's typed; a house rule or an option it doesn't list is refused
 *   too, as the parser refuses one.
 *
 * - The value checks a schema can't say, such as a login's shape or a
 *   display name's characters, are left to `okf check` and the commands.
 */

import { DRAFT_POLICIES } from "./config.ts";
import { ENTRY_STYLES } from "./frontmatter/types.ts";
import {
  HOUSE_LEVELS,
  HOUSE_RULE_NAMES,
  RULE_OPTIONS,
} from "./house-rules-config.ts";
import { HOUSE_PRESETS } from "./house-rules-preset.ts";
import { INIT_PARTS } from "./init-parts.ts";
import { SCHEMA_KEY } from "./okf-block.ts";

/** The draft of JSON Schema the file follows, the one editors read best. */
const SCHEMA_DRAFT = "http://json-schema.org/draft-07/schema#";

/** A list of strings, each one at least one character long. */
const STRING_LIST = {
  items: { minLength: 1, type: "string" },
  type: "array",
} as const;

/** Build the JSON Schema for `okf.config.json`. */
export function buildConfigSchema(): Record<string, unknown> {
  const levels = ["off", ...HOUSE_LEVELS];
  const presets = Object.keys(HOUSE_PRESETS);

  const rules = Object.fromEntries(
    HOUSE_RULE_NAMES.map((name) => [
      name,
      {
        oneOf: [
          { enum: levels },
          {
            additionalItems: false,
            items: [
              { enum: levels },
              {
                additionalProperties: false,
                properties: Object.fromEntries(
                  (RULE_OPTIONS[name] ?? []).map((option) => [option, {}])
                ),
                type: "object",
              },
            ],
            minItems: 1,
            type: "array",
          },
        ],
      },
    ])
  );

  return {
    $schema: SCHEMA_DRAFT,
    additionalProperties: false,
    allowComments: true,
    allowTrailingCommas: true,
    description:
      "The settings okf-tools reads, in okf.config.json at the repo root, or under the okf key of package.json.",
    properties: {
      bundles: {
        ...STRING_LIST,
        description: "The bundles' folders, from the repo root.",
      },
      displayNames: {
        additionalProperties: { type: ["string", "null"] },
        description:
          "The display name a sign-off writes beside each actor, or null for none.",
        type: "object",
      },
      drafts: {
        description: "How okf check reports a draft record.",
        enum: [...DRAFT_POLICIES],
      },
      exclude: {
        ...STRING_LIST,
        description:
          "Globs, from the repo root, of files in the bundles that hold no records.",
      },
      rules: {
        description:
          "The house rules okf check runs: a preset's name, or each rule's level.",
        oneOf: [
          { enum: presets },
          {
            additionalProperties: false,
            properties: { extends: { enum: presets }, ...rules },
            type: "object",
          },
        ],
      },
      [SCHEMA_KEY]: { type: "string" },
      signers: {
        additionalProperties: { type: "string" },
        description:
          "Each GitHub login whose sign-off from a pull request counts, to the actor it signs as.",
        type: "object",
      },
      skip: {
        description: "The parts okf init leaves out.",
        items: { enum: INIT_PARTS.map(({ name }) => name) },
        type: "array",
      },
      style: {
        description: "How a new verified entry is laid out.",
        enum: Object.values(ENTRY_STYLES),
      },
      verifiedBy: {
        description: "The OKF actor a sign-off is recorded as.",
        type: "string",
      },
    },
    title: "okf-tools config",
    type: "object",
  };
}

/**
 * Format the schema as `schema.json` holds it, each object's keys sorted, so
 * the file doesn't change when the linter reorders the source.
 */
export function formatConfigSchema(): string {
  return `${JSON.stringify(sortKeys(buildConfigSchema()), undefined, 2)}\n`;
}

/** A JSON value with each object's keys sorted, at every depth. */
export function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sortKeys(item));
  }

  if (typeof value !== "object" || value === null) {
    return value;
  }

  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sortKeys((value as Record<string, unknown>)[key])])
  );
}
